import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase';
import { recordAppError } from './errorMonitor';

export interface CompressedImageResult {
  dataUrl: string;
  blob: Blob;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  savedPercent: number;
  format: string;
}

export interface UploadedImageResult {
  url: string;
  storageMode: 'firebase-storage' | 'inline-fallback';
  compressedBytes: number;
  savedPercent: number;
  format: string;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => resolve(img);
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL(mime, quality);
          const parts = dataUrl.split(',');
          const byteString = atob(parts[1] || '');
          const ab = new ArrayBuffer(byteString.length);
          const ia = new Uint8Array(ab);
          for (let i = 0; i < byteString.length; i += 1) {
            ia[i] = byteString.charCodeAt(i);
          }
          resolve(new Blob([ab], { type: mime }));
        } catch (err) {
          reject(err);
        }
      },
      mime,
      quality
    );
  });
}

async function renderImageResized(
  img: HTMLImageElement,
  originalBytes: number,
  maxWidth: number,
  quality: number
): Promise<CompressedImageResult> {
  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة معالج الصور');
  }

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let dataUrl = canvas.toDataURL('image/webp', quality);
  let format = 'webp';
  let mime = 'image/webp';

  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    format = 'jpeg';
    mime = 'image/jpeg';
  }

  const blob = await canvasToBlob(canvas, mime, quality);
  const base64Length = dataUrl.split(',')[1]?.length ?? 0;
  const compressedBytes = Math.round((base64Length * 3) / 4);
  const savedPercent =
    originalBytes > 0
      ? Math.max(0, Math.round(((originalBytes - compressedBytes) / originalBytes) * 100))
      : 0;

  return {
    dataUrl,
    blob,
    originalBytes,
    compressedBytes,
    width: targetWidth,
    height: targetHeight,
    savedPercent,
    format,
  };
}

export async function compressImageToWebP(
  file: File,
  maxWidth = 1000,
  quality = 0.82
): Promise<CompressedImageResult> {
  const img = await loadImageFromFile(file);
  return renderImageResized(img, file.size, maxWidth, quality);
}

/**
 * Guarantees a DataURL well under Firestore's field ceiling so cross-device saves never drop images
 * if Firebase Storage is temporarily unavailable or unconfigured on the test project.
 */
export async function compressImageAdaptive(
  file: File,
  maxInlineChars = 280000,
  initialMaxWidth = 960,
  customAttempts?: Array<{ maxWidth: number; quality: number }>
): Promise<CompressedImageResult> {
  const img = await loadImageFromFile(file);
  const attempts: Array<{ maxWidth: number; quality: number }> = customAttempts ?? [
    { maxWidth: initialMaxWidth, quality: 0.82 },
    { maxWidth: 820, quality: 0.74 },
    { maxWidth: 680, quality: 0.66 },
    { maxWidth: 540, quality: 0.58 },
    { maxWidth: 420, quality: 0.5 },
  ];

  let latest = await renderImageResized(img, file.size, attempts[0].maxWidth, attempts[0].quality);
  for (let i = 1; i < attempts.length && latest.dataUrl.length > maxInlineChars; i += 1) {
    latest = await renderImageResized(img, file.size, attempts[i].maxWidth, attempts[i].quality);
  }
  return latest;
}

const STORAGE_CIRCUIT_BREAKER_MS = 10 * 60 * 1000;
let storageUnavailableUntil = 0;

export function shouldTripStorageCircuitBreaker(err: unknown): boolean {
  const code = String((err as { code?: string })?.code ?? '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    code === 'storage/bucket-not-found' ||
    code === 'storage/object-not-found' ||
    code === 'storage/retry-limit-exceeded' ||
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    msg.includes('storage upload timeout') ||
    msg.includes('bucket') ||
    msg.includes('404')
  );
}

export interface BannerUploadOptions {
  variant?: 'desktop' | 'mobile';
}

export async function uploadImageWithFallback(
  file: File,
  folder: 'products' | 'banners' | 'branding' | 'missing_requests',
  options?: BannerUploadOptions
): Promise<UploadedImageResult> {
  const isBannerMobile = folder === 'banners' && options?.variant === 'mobile';
  const isBannerDesktop = folder === 'banners' && !isBannerMobile;
  const maxWidth = isBannerDesktop
    ? 1672
    : isBannerMobile
      ? 1080
      : folder === 'branding'
        ? 720
        : 960;
  const primary = await compressImageToWebP(file, maxWidth, 0.84);

  const buildCompactFallback = async (): Promise<UploadedImageResult> => {
    const inlineLimit = isBannerDesktop ? 420_000 : isBannerMobile ? 300_000 : 280_000;
    const bannerAttempts = isBannerDesktop
      ? [
          { maxWidth: 1672, quality: 0.8 },
          { maxWidth: 1672, quality: 0.72 },
          { maxWidth: 1440, quality: 0.72 },
          { maxWidth: 1280, quality: 0.68 },
          { maxWidth: 1080, quality: 0.64 },
          { maxWidth: 820, quality: 0.6 },
        ]
      : isBannerMobile
        ? [
            { maxWidth: 1080, quality: 0.8 },
            { maxWidth: 1080, quality: 0.7 },
            { maxWidth: 960, quality: 0.68 },
            { maxWidth: 820, quality: 0.64 },
            { maxWidth: 680, quality: 0.58 },
          ]
        : undefined;

    const adaptive =
      primary.dataUrl.length <= inlineLimit
        ? primary
        : await compressImageAdaptive(file, inlineLimit, isBannerDesktop ? 1672 : isBannerMobile ? 1080 : 820, bannerAttempts);

    return {
      url: adaptive.dataUrl,
      storageMode: 'inline-fallback',
      compressedBytes: adaptive.compressedBytes,
      savedPercent: adaptive.savedPercent,
      format: adaptive.format,
    };
  };

  // Avoid repeatedly waiting for a timeout when Storage bucket is unprovisioned (e.g. Spark 404).
  if (Date.now() < storageUnavailableUntil) {
    return buildCompactFallback();
  }

  const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ext = primary.format === 'webp' ? 'webp' : 'jpg';
  const objectRef = ref(storage, `${folder}/${uniqueId}.${ext}`);

  let timeoutId: number | undefined;
  try {
    const uploadTask = uploadBytes(objectRef, primary.blob, {
      contentType: primary.blob.type || `image/${ext}`,
      cacheControl: 'public,max-age=31536000',
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => reject(new Error('Storage upload timeout')), 12000);
    });

    await Promise.race([uploadTask, timeoutPromise]);

    const downloadUrl = await getDownloadURL(objectRef);
    storageUnavailableUntil = 0;
    return {
      url: downloadUrl,
      storageMode: 'firebase-storage',
      compressedBytes: primary.compressedBytes,
      savedPercent: primary.savedPercent,
      format: primary.format,
    };
  } catch (err) {
    if (shouldTripStorageCircuitBreaker(err)) {
      storageUnavailableUntil = Date.now() + STORAGE_CIRCUIT_BREAKER_MS;
    }
    console.warn(`Firebase Storage upload unavailable for ${folder}, using compact Firestore fallback:`, err);
    recordAppError({
      source: 'storage',
      code: (err as { code?: string })?.code || 'storage_fallback',
      messageAr: `تعذر الرفع إلى Firebase Storage للمجلد (${folder}) — تم الحفظ البديل المضغوط`,
      details: err instanceof Error ? err.message : String(err),
    });
    return buildCompactFallback();
  } finally {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId);
    }
  }
}

export function estimateUtf8Bytes(text: string): number {
  if (!text) return 0;
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).length;
  }
  return text.length * 2;
}

export function validateProductMediaSize(
  imageUrl?: string,
  galleryImages?: string[],
  maxCombinedBytes = 750_000
): { ok: boolean; totalBytes: number; error?: string } {
  const urls = [imageUrl, ...(galleryImages ?? [])].filter(
    (u): u is string => typeof u === 'string' && u.trim().length > 0
  );
  const totalBytes = urls.reduce((sum, u) => sum + estimateUtf8Bytes(u), 0);
  if (totalBytes > maxCombinedBytes) {
    return {
      ok: false,
      totalBytes,
      error: `حجم صور المنتج (${formatBytes(totalBytes)}) يتجاوز الحد الأقصى المسموح (${formatBytes(maxCombinedBytes)}). يرجى تقليل عدد صور المعرض أو اختيار صور أصغر حجمًا.`,
    };
  }
  return { ok: true, totalBytes };
}

export function isSafeBannerImageUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('data:image/')
  );
}

export function validateBannerMediaSize(
  imageUrl?: string,
  mobileImageUrl?: string,
  maxSingleChars = 600_000,
  maxCombinedChars = 850_000
): { ok: boolean; totalChars: number; error?: string } {
  const desktopLen = typeof imageUrl === 'string' ? imageUrl.length : 0;
  const mobileLen = typeof mobileImageUrl === 'string' ? mobileImageUrl.length : 0;
  if (desktopLen > maxSingleChars) {
    return {
      ok: false,
      totalChars: desktopLen + mobileLen,
      error: `حجم صورة الكمبيوتر (${formatBytes(desktopLen)}) يتجاوز الحد الآمن للحفظ (${formatBytes(maxSingleChars)}).`,
    };
  }
  if (mobileLen > maxSingleChars) {
    return {
      ok: false,
      totalChars: desktopLen + mobileLen,
      error: `حجم صورة الموبايل (${formatBytes(mobileLen)}) يتجاوز الحد الآمن للحفظ (${formatBytes(maxSingleChars)}).`,
    };
  }
  if (desktopLen + mobileLen > maxCombinedChars) {
    return {
      ok: false,
      totalChars: desktopLen + mobileLen,
      error: `الحجم الإجمالي لصورتي الكمبيوتر والموبايل (${formatBytes(desktopLen + mobileLen)}) يتجاوز الحد الآمن للمستند (${formatBytes(maxCombinedChars)}). قلّل حجم إحدى الصورتين أو استخدم ملفات ثابتة داخل public/assets/banners/.`,
    };
  }
  return { ok: true, totalChars: desktopLen + mobileLen };
}

export function sanitizeImageForFirestore(url?: string): string | undefined {
  if (!url) return undefined;
  return url.length <= 590000 ? url : undefined;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function exportCsvForExcel(filename: string, headers: string[], rows: string[][]): void {
  const escapeCell = (cell: string) => `"${String(cell ?? '').replaceAll('"', '""')}"`;
  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];
  // UTF-8 BOM ensures Microsoft Excel opens Arabic characters cleanly
  const bom = '\uFEFF';
  const blob = new Blob([bom + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
