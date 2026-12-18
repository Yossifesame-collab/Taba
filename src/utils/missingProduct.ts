import { MissingProductMode, MissingProductRequest, ProductVisualKind } from '../types/taba';
import { normalizePhoneDigits } from './phone';

export const MISSING_PRODUCT_LIMITS = {
  nameMin: 2,
  nameMax: 160,
  unitMax: 80,
  customerNameMax: 120,
  notesMax: 600,
} as const;

export const MISSING_PRODUCT_MODE_LABELS: Record<MissingProductMode, string> = {
  order_only: 'طلب منتج من معرض طابا',
  suggest_only: 'اقتراح إضافة منتج للموقع',
  both: 'طلب من المعرض + اقتراح للموقع',
};

export function normalizeMissingProductName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

export function buildMissingProductNotes(description?: string, notes?: string): string {
  const cleanDesc = (description ?? '').trim();
  const cleanNotes = (notes ?? '').trim();
  if (cleanDesc && cleanNotes) {
    return `الوصف: ${cleanDesc}\nملاحظات: ${cleanNotes}`.slice(0, MISSING_PRODUCT_LIMITS.notesMax);
  }
  if (cleanDesc) {
    return cleanDesc.slice(0, MISSING_PRODUCT_LIMITS.notesMax);
  }
  return cleanNotes.slice(0, MISSING_PRODUCT_LIMITS.notesMax);
}

export function computeMissingProductFingerprint(
  normalizedName: string,
  mode: MissingProductMode,
  phoneClean: string
): string {
  return `${mode}|${normalizedName}|${phoneClean || 'anon'}`;
}

export interface MissingProductValidationInput {
  productName: string;
  mode: MissingProductMode;
  unitOrSize?: string;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
}

export type MissingProductValidationResult =
  | {
      ok: true;
      cleanName: string;
      normalizedName: string;
      phoneClean: string;
      combinedNotes: string;
      unitOrSize?: string;
      customerName?: string;
    }
  | { ok: false; error: string };

export function validateMissingProductPayload(
  payload: MissingProductValidationInput
): MissingProductValidationResult {
  const allowedModes: MissingProductMode[] = ['order_only', 'suggest_only', 'both'];
  if (!allowedModes.includes(payload.mode)) {
    return { ok: false, error: 'يرجى اختيار نوع الطلب بشكل صحيح.' };
  }

  const cleanName = (payload.productName ?? '').trim();
  if (cleanName.length < MISSING_PRODUCT_LIMITS.nameMin) {
    return { ok: false, error: 'يرجى كتابة اسم المنتج المطلوب بشكل واضح (حرفين على الأقل).' };
  }
  if (cleanName.length > MISSING_PRODUCT_LIMITS.nameMax) {
    return {
      ok: false,
      error: `اسم المنتج طويل جدًا (الحد الأقصى ${MISSING_PRODUCT_LIMITS.nameMax} حرفًا).`,
    };
  }

  const phoneClean = normalizePhoneDigits(payload.customerPhone ?? '');
  if (payload.mode !== 'suggest_only' && !/^01[0125][0-9]{8}$/.test(phoneClean)) {
    return {
      ok: false,
      error: 'يرجى إدخال رقم هاتف مصري صحيح (11 رقمًا يبدأ بـ 01) لنتواصل معك عند توفر الطلب.',
    };
  }
  if (phoneClean && !/^[0-9]{10,15}$/.test(phoneClean)) {
    return {
      ok: false,
      error: 'رقم الهاتف غير صالح، يرجى إدخال رقم صحيح من 10 إلى 15 رقمًا.',
    };
  }

  const rawNotes = (payload.notes ?? '').trim();
  if (rawNotes.length > MISSING_PRODUCT_LIMITS.notesMax) {
    return {
      ok: false,
      error: `الوصف والملاحظات يجب ألا تتجاوز ${MISSING_PRODUCT_LIMITS.notesMax} حرفًا.`,
    };
  }

  const cleanNormalized = normalizeMissingProductName(cleanName);
  const cleanUnit = (payload.unitOrSize ?? '').trim().slice(0, MISSING_PRODUCT_LIMITS.unitMax);
  const cleanCustomerName = (payload.customerName ?? '')
    .trim()
    .slice(0, MISSING_PRODUCT_LIMITS.customerNameMax);

  return {
    ok: true,
    cleanName: cleanName.slice(0, MISSING_PRODUCT_LIMITS.nameMax),
    normalizedName: (cleanNormalized || cleanName).slice(0, MISSING_PRODUCT_LIMITS.nameMax),
    phoneClean,
    combinedNotes: rawNotes.slice(0, MISSING_PRODUCT_LIMITS.notesMax),
    unitOrSize: cleanUnit || undefined,
    customerName: cleanCustomerName || undefined,
  };
}

export interface PrefilledProductFormState {
  editingId: null;
  name: string;
  shortDescription: string;
  unitOrSize: string;
  details: string;
  categoryId: string;
  availability: 'متوفر' | 'كمية محدودة' | 'غير متوفر';
  stockQty: number;
  lowStockThreshold: number;
  internalPrice: number;
  isNew: boolean;
  isOffer: boolean;
  isFeaturedPick: boolean;
  isVisible: boolean;
  visualKind: ProductVisualKind;
  imageUrl: string | undefined;
  originalImageUrl: undefined;
  keepOriginalImage: boolean;
  compressionInfo: string | null;
  linkedMissingId: string;
  colorOptions: never[];
  sizeOptions: never[];
  galleryImages: never[];
}

/**
 * Builds a completely clean product draft from a customer suggestion/request.
 * Explicitly resets every field so nothing leaks from a previously edited product,
 * keeps `categoryId` empty so the admin actively chooses the category, sets
 * `internalPrice` and `stockQty` to 0 for manual entry, and defaults `isVisible` to `false`
 * so the product never appears to customers until the admin completes and publishes it manually.
 */
export function buildPrefillProductFormState(
  req: MissingProductRequest,
  defaultCategoryId = ''
): PrefilledProductFormState {
  return {
    editingId: null,
    name: req.productName.trim(),
    shortDescription: '',
    unitOrSize: req.unitOrSize?.trim() ?? '',
    details: req.notes?.trim() ?? '',
    categoryId: defaultCategoryId,
    availability: 'متوفر',
    stockQty: 0,
    lowStockThreshold: 5,
    internalPrice: 0,
    isNew: true,
    isOffer: false,
    isFeaturedPick: false,
    isVisible: false,
    visualKind: 'tissue',
    imageUrl: req.imageUrl || undefined,
    originalImageUrl: undefined,
    keepOriginalImage: false,
    compressionInfo: req.imageUrl ? 'صورة مرفقة من طلب العميل — يمكنك استبدالها أو حذفها' : null,
    linkedMissingId: req.id,
    colorOptions: [],
    sizeOptions: [],
    galleryImages: [],
  };
}
