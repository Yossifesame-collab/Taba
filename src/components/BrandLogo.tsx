import React, { useEffect, useState } from 'react';

export const DEFAULT_BRAND_LOGO_PATH = '/assets/aistudio/IMG_0035_58f5bab1.jpeg';
const LOGO_WARM_CACHE_KEY = 'taba_logo_data_cache_v1';

let memoryCachedDefaultLogo: string | null = null;
let warmPromise: Promise<void> | null = null;

function readCachedDefaultLogo(): string | null {
  if (memoryCachedDefaultLogo) return memoryCachedDefaultLogo;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LOGO_WARM_CACHE_KEY);
    if (raw && raw.startsWith('data:image/') && raw.length <= 200_000) {
      memoryCachedDefaultLogo = raw;
      return raw;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function scheduleWarmLogoCache() {
  if (typeof window === 'undefined' || warmPromise || readCachedDefaultLogo()) return;
  warmPromise = (async () => {
    try {
      const res = await fetch(DEFAULT_BRAND_LOGO_PATH, { cache: 'force-cache' });
      if (!res.ok) return;
      const blob = await res.blob();
      if (!blob || blob.size === 0 || blob.size > 150_000) return;
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : resolve(null));
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
      if (dataUrl && dataUrl.startsWith('data:image/') && dataUrl.length <= 200_000) {
        memoryCachedDefaultLogo = dataUrl;
        try {
          localStorage.setItem(LOGO_WARM_CACHE_KEY, dataUrl);
        } catch {
          // Ignore quota limits cleanly
        }
      }
    } catch {
      // Non-blocking background warm cache
    }
  })();
}

export interface BrandLogoProps {
  src?: string | null;
  alt?: string;
  className?: string;
  priority?: 'high' | 'normal';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  src,
  alt = 'شعار معرض طابا',
  className = 'h-12 w-auto object-contain',
  priority = 'normal',
}) => {
  const trimmedSrc = (src || '').trim();
  const isDefaultLogo = !trimmedSrc || trimmedSrc === DEFAULT_BRAND_LOGO_PATH;
  const cachedDefault = isDefaultLogo ? readCachedDefaultLogo() : null;

  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(Boolean(cachedDefault));

  useEffect(() => {
    scheduleWarmLogoCache();
  }, []);

  useEffect(() => {
    setAttempt(0);
    setLoaded(Boolean(isDefaultLogo && readCachedDefaultLogo()));
  }, [trimmedSrc, isDefaultLogo]);

  const resolvedSrc = (() => {
    if (!isDefaultLogo) {
      if (attempt === 0) return trimmedSrc;
      if (attempt === 1) return readCachedDefaultLogo() || DEFAULT_BRAND_LOGO_PATH;
      if (attempt === 2) return `${DEFAULT_BRAND_LOGO_PATH}?r=1`;
      return '';
    }
    if (attempt === 0) return cachedDefault || DEFAULT_BRAND_LOGO_PATH;
    if (attempt === 1) return DEFAULT_BRAND_LOGO_PATH;
    if (attempt === 2) return `${DEFAULT_BRAND_LOGO_PATH}?r=1`;
    return '';
  })();

  if (!resolvedSrc || attempt >= 3) {
    return (
      <span
        role="img"
        aria-label={alt}
        className={`inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-xl bg-[#0b347e] text-white font-extrabold tracking-tight select-none ${className}`}
      >
        <span className="text-sm sm:text-base">طابا</span>
        <span className="text-[10px] sm:text-xs font-bold text-amber-300">TABA</span>
      </span>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="eager"
      decoding={priority === 'high' ? 'sync' : 'async'}
      fetchPriority={priority === 'high' ? 'high' : 'auto'}
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => {
        setLoaded(false);
        setAttempt((prev) => prev + 1);
      }}
      className={`${className} transition-opacity duration-150 ${loaded ? 'opacity-100' : 'opacity-90'}`}
    />
  );
};
