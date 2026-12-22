import { MissingProductMode, MissingProductRequest, Product, ProductVisualKind } from '../types/taba';
import { normalizePhoneDigits } from './phone';
import { isValidCategoryId } from './productCategory';
import { resolveLiveCategoryId } from './productVariants';

export const MISSING_PRODUCT_LIMITS = {
  nameMin: 2,
  nameMax: 160,
  unitMax: 80,
  customerNameMax: 120,
  notesMax: 600,
  maxBatchItems: 10,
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

/**
 * Persisted prefix inside `adminReply` marking a suggestion as explicitly confirmed
 * by admin as ready for product preparation, while reusing the existing Firestore
 * status `'قيد المراجعة'` (zero `firestore.rules` changes required).
 */
export const CONFIRMED_FOR_PREP_MARKER = '[مؤكد — جاهز للتجهيز]';

export function isConfirmedForPrep(
  req: Pick<MissingProductRequest, 'status' | 'adminReply'>
): boolean {
  return (
    req.status === 'قيد المراجعة' &&
    Boolean(req.adminReply && req.adminReply.includes(CONFIRMED_FOR_PREP_MARKER))
  );
}

export function stripConfirmedForPrepMarker(reply?: string): string {
  if (!reply) return '';
  return reply.replace(CONFIRMED_FOR_PREP_MARKER, '').replace(/^\s*[-—:·|]\s*/, '').trim();
}

export function buildConfirmedForPrepReply(existingReply?: string): string {
  const cleanNote = stripConfirmedForPrepMarker(existingReply);
  const combined = cleanNote
    ? `${CONFIRMED_FOR_PREP_MARKER} ${cleanNote}`
    : CONFIRMED_FOR_PREP_MARKER;
  return combined.slice(0, MISSING_PRODUCT_LIMITS.notesMax);
}

export interface ParsedMissingProductDetails {
  description: string;
  customerNotes: string;
  sizeOrWeight: string;
  brandHint: string;
  specsHint: string;
  rawNotes: string;
}

export interface SuggestionBatchInfo {
  batchId: string;
  index: number;
  total: number;
}

const SUGGESTION_BATCH_MARKER_RE = /\n?\[دفعة اقتراح:\s*([a-zA-Z0-9_-]{3,40})\s*\|\s*(\d+)\s*\/\s*(\d+)\]\s*$/;

export function appendSuggestionBatchMarker(
  notes: string,
  info: SuggestionBatchInfo
): string {
  const marker = `[دفعة اقتراح: ${info.batchId} | ${info.index}/${info.total}]`;
  const clean = notes.replace(SUGGESTION_BATCH_MARKER_RE, '').trim();
  const maxBodyLen = Math.max(0, MISSING_PRODUCT_LIMITS.notesMax - marker.length - (clean ? 1 : 0));
  const body = clean.slice(0, maxBodyLen);
  return body ? `${body}\n${marker}` : marker;
}

export function extractSuggestionBatchInfo(notes?: string): {
  info: SuggestionBatchInfo | null;
  cleanNotes: string;
} {
  const raw = (notes ?? '').trim();
  const match = SUGGESTION_BATCH_MARKER_RE.exec(raw);
  if (!match) {
    return { info: null, cleanNotes: raw };
  }
  const index = Number(match[2]);
  const total = Number(match[3]);
  const cleanNotes = raw.replace(SUGGESTION_BATCH_MARKER_RE, '').trim();
  if (!Number.isFinite(index) || !Number.isFinite(total) || total < 2 || index < 1 || index > total) {
    return { info: null, cleanNotes };
  }
  return {
    info: { batchId: match[1], index, total },
    cleanNotes,
  };
}

export interface MissingProductBatchItemInput {
  productName: string;
  unitOrSize?: string;
  description?: string;
  notes?: string;
  imageUrl?: string;
}

export type MissingProductBatchValidationResult =
  | {
      ok: true;
      validatedItems: Array<{
        cleanName: string;
        normalizedName: string;
        combinedNotes: string;
        unitOrSize?: string;
        imageUrl?: string;
      }>;
      phoneClean: string;
      customerName?: string;
    }
  | { ok: false; error: string; itemIndex?: number };

export function validateMissingProductBatch(
  items: MissingProductBatchItemInput[],
  common: {
    mode: MissingProductMode;
    customerName?: string;
    customerPhone?: string;
  }
): MissingProductBatchValidationResult {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: 'يرجى إضافة منتج واحد على الأقل قبل الإرسال.' };
  }
  if (items.length > MISSING_PRODUCT_LIMITS.maxBatchItems) {
    return {
      ok: false,
      error: `يمكن إرسال حتى ${MISSING_PRODUCT_LIMITS.maxBatchItems} منتجات في الرسالة الواحدة. أرسل هذه القائمة ثم أضف باقي المنتجات.`,
    };
  }

  const validatedItems: Array<{
    cleanName: string;
    normalizedName: string;
    combinedNotes: string;
    unitOrSize?: string;
    imageUrl?: string;
  }> = [];
  let phoneClean = '';
  let customerName: string | undefined;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const combined = buildMissingProductNotes(item.description, item.notes);
    const unitCandidate =
      (item.unitOrSize ?? '').trim() || (item.description ?? '').trim().slice(0, MISSING_PRODUCT_LIMITS.unitMax);
    const res = validateMissingProductPayload({
      productName: item.productName,
      mode: common.mode,
      unitOrSize: unitCandidate || undefined,
      customerName: common.customerName,
      customerPhone: common.customerPhone,
      notes: combined,
    });
    if (!res.ok) {
      return {
        ok: false,
        itemIndex: i,
        error:
          items.length > 1 ? `المنتج رقم ${i + 1}: ${'error' in res ? res.error : 'بيانات غير مكتملة'}` : 'error' in res ? res.error : 'بيانات غير مكتملة',
      };
    }
    phoneClean = res.phoneClean;
    customerName = res.customerName;
    validatedItems.push({
      cleanName: res.cleanName,
      normalizedName: res.normalizedName,
      combinedNotes: res.combinedNotes,
      unitOrSize: res.unitOrSize,
      imageUrl: item.imageUrl,
    });
  }

  return {
    ok: true,
    validatedItems,
    phoneClean,
    customerName,
  };
}

/**
 * Lossless parser for customer-submitted `MissingProductRequest` fields.
 * Separates `الوصف:` and `ملاحظات:` when combined by the storefront modal,
 * strips internal batch markers from display text, preserves the full raw text,
 * and extracts explicit brand/specs hints if mentioned with recognizable labels.
 */
export function parseMissingProductDetails(
  req: Pick<MissingProductRequest, 'unitOrSize' | 'notes'>
): ParsedMissingProductDetails {
  const { cleanNotes: rawNotes } = extractSuggestionBatchInfo(req.notes);
  const unitOrSize = (req.unitOrSize ?? '').trim();

  let description = '';
  let customerNotes = '';

  const structuredMatch = /^الوصف:\s*([\s\S]*?)\nملاحظات:\s*([\s\S]*)$/.exec(rawNotes);
  if (structuredMatch) {
    description = structuredMatch[1].trim();
    customerNotes = structuredMatch[2].trim();
  } else if (rawNotes.startsWith('الوصف:')) {
    description = rawNotes.replace(/^الوصف:\s*/, '').trim();
  } else if (rawNotes.startsWith('ملاحظات:')) {
    customerNotes = rawNotes.replace(/^ملاحظات:\s*/, '').trim();
  } else if (unitOrSize && rawNotes && rawNotes !== unitOrSize) {
    description = unitOrSize;
    customerNotes = rawNotes;
  } else if (rawNotes) {
    description = rawNotes;
  } else if (unitOrSize) {
    description = unitOrSize;
  }

  const combinedForHints = `${description}\n${customerNotes}\n${unitOrSize}`;
  const brandMatch = /(?:مارك(?:ة|ه)|شرك(?:ة|ه)|brand)\s*[:：\-]?\s*([^\n،,.]+)/i.exec(
    combinedForHints
  );
  const typeMatch = /(?:النوع|نوع|مواصفات|المواصفات|رائح(?:ة|ه)|لون)\s*[:：\-]?\s*([^\n،,.]+)/i.exec(
    combinedForHints
  );

  return {
    description,
    customerNotes,
    sizeOrWeight: unitOrSize,
    brandHint: brandMatch ? brandMatch[1].trim() : '',
    specsHint: typeMatch ? typeMatch[1].trim() : '',
    rawNotes,
  };
}

export interface PossibleCatalogMatch {
  id: string;
  name: string;
  brand?: string;
  isVisible: boolean;
  matchType: 'exact' | 'similar';
}

const GENERIC_MATCH_TOKENS = new Set([
  'كيلو',
  'كجم',
  'جرام',
  'لتر',
  'مل',
  'مللي',
  'جم',
  'عبوه',
  'علبه',
  'قطعه',
  'حجم',
  'صغير',
  'وسط',
  'كبير',
  'عادي',
  'اتوماتيك',
  'اوتوماتيك',
  'سائل',
  'بودر',
  'مسحوق',
  'منديل',
  'مناديل',
  'لون',
  'جديد',
  'اصلي',
]);

/**
 * Finds exact or similar products already in the catalog to warn admin before publishing a suggestion.
 */
export function findPossibleCatalogMatches(
  productName: string,
  catalog: Array<{ id: string; name: string; brand?: string; isVisible: boolean }>,
  maxResults = 5
): PossibleCatalogMatch[] {
  const normQuery = normalizeMissingProductName(productName).replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
  if (normQuery.length < 2) return [];
  const queryTokens = normQuery.split(/\s+/).filter((t) => t.length >= 2);
  const distinctiveQueryTokens = queryTokens.filter(
    (t) => t.length >= 3 && !GENERIC_MATCH_TOKENS.has(t)
  );

  const exact: PossibleCatalogMatch[] = [];
  const similar: PossibleCatalogMatch[] = [];

  for (const prod of catalog) {
    const normProd = normalizeMissingProductName(prod.name)
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .trim();
    if (!normProd) continue;
    if (normProd === normQuery) {
      exact.push({
        id: prod.id,
        name: prod.name,
        brand: prod.brand,
        isVisible: prod.isVisible,
        matchType: 'exact',
      });
      continue;
    }
    const isSubstring =
      (normQuery.length >= 3 && normProd.includes(normQuery)) ||
      (normProd.length >= 3 && normQuery.includes(normProd));
    const prodTokens = new Set(normProd.split(/\s+/).filter((t) => t.length >= 2));
    let sharedTokens = 0;
    for (const tok of queryTokens) {
      if (prodTokens.has(tok)) sharedTokens += 1;
    }
    const hasDistinctiveMatch = distinctiveQueryTokens.some((tok) => prodTokens.has(tok));
    if (
      isSubstring ||
      sharedTokens >= 2 ||
      hasDistinctiveMatch ||
      (queryTokens.length === 1 && sharedTokens === 1)
    ) {
      similar.push({
        id: prod.id,
        name: prod.name,
        brand: prod.brand,
        isVisible: prod.isVisible,
        matchType: 'similar',
      });
    }
  }

  return [...exact, ...similar].slice(0, maxResults);
}

const VISUAL_KIND_BY_LOGICAL_CATEGORY: Record<string, ProductVisualKind> = {
  'cat-detergents': 'detergent',
  'cat-care': 'personalcare',
  'cat-paper': 'tissue',
  'cat-plastic': 'plastic',
  'cat-homeware': 'kitchenware',
};

const SUGGESTION_CATEGORY_KEYWORDS: Array<{ logicalId: string; pattern: RegExp }> = [
  {
    logicalId: 'cat-paper',
    pattern: /(مناديل|منديل|ورقيات|تواليت|مطبخ رول|وايبس|زينة|فاين|بابيا|فوط مطبخ|حفاض|فوط صحي|اولويز|برايفت)/i,
  },
  {
    logicalId: 'cat-care',
    pattern: /(شامبو|بلسم|شاور|صابون وجه|صابون استحمام|غسول|كريم|لوشن|مزيل عرق|سبراي|معجون|فرشاة|بانتين|هيد|دوف|صانسيلك|لايف بوي|لوكس صابون|ريكسونا|نيفيا|فازلين|كاماي|سنسوداين|سيجنال|كلوس اب|جل شعر|كولونيا|برفان|شفرات|حلاقة)/i,
  },
  {
    logicalId: 'cat-plastic',
    pattern: /(شنط|شنطة|اكياس|أكياس|كيس|بلاستيك|استرتش|فويل|ورق زبدة|علب|طبق بلاستيك|اكواب بلاستيك|أكواب بلاستيك|شوك|معالق بلاستيك|جرادل|جردل|سلة|سبت|مشبك|قش|شفاط|مفرش سفرة|حافظات)/i,
  },
  {
    logicalId: 'cat-homeware',
    pattern: /(ادوات منزلية|أدوات منزلية|مقشة|مكنسة|مساحة|جروف|موب|شرشوبة|سلك|ليف|اسفنج|فوطة|خرقة|مريلة|قشارة|سكين|مقص|مبشرة|مصفاة|حلة|طاسة|صينية|طبق زجاج|كوب|مج|شماعة|منشر|ترمس|ثلاجة|ادوات مطبخ)/i,
  },
  {
    logicalId: 'cat-detergents',
    pattern: /(منظف|مسحوق|غسيل|اوتوماتيك|أوتوماتيك|اتوماتيك|اطباق|أطباق|ارضيات|أرضيات|معطر|كلور|كلوركس|فلاش|هاربيك|ديتول|تايد|بونكس|برسيل|اريال|أريال|اوكسي|أوكسي|فيبا|الباهي|فيري|بريل|جليد|بليدج|فريش|داوني|كومفورت|صابون سائل|مزيل دهون|مبيض|فانيش|ملمع|سافو|جنرال)/i,
  },
];

export interface InstantPublishProductPayload {
  payload: Omit<Product, 'id' | 'createdAt' | 'requestCount'> & { id?: string };
  resolvedCategoryName: string;
}

/**
 * Builds an immediately publishable product payload for the one-click «تأكيد» action
 * on a customer suggestion. Never opens a form, never asks for a second confirmation,
 * and never invents fake prices or stock quantities.
 *
 * - If a linked draft product already exists, preserves all its edited fields and publishes it.
 * - Otherwise infers the best matching live category ID (falling back to the first sorted
 *   live category) and publishes immediately with `isVisible: true` and `catalogReviewStatus: 'approved'`.
 */
export function buildInstantPublishProductPayload(
  req: MissingProductRequest,
  liveCategories: Array<{ id: string; name: string; sortOrder: number }>,
  existingProduct?: Product
): { ok: true; value: InstantPublishProductPayload } | { ok: false; error: string } {
  if (liveCategories.length === 0) {
    return {
      ok: false,
      error: 'لا توجد أقسام في المتجر حاليًا. يرجى إضافة قسم واحد على الأقل قبل النشر الفوري.',
    };
  }

  const sorted = [...liveCategories].sort((a, b) => a.sortOrder - b.sortOrder);

  if (existingProduct) {
    const validCatId = isValidCategoryId(existingProduct.categoryId, liveCategories)
      ? existingProduct.categoryId
      : sorted[0].id;
    const catName = liveCategories.find((c) => c.id === validCatId)?.name ?? '';
    return {
      ok: true,
      value: {
        resolvedCategoryName: catName,
        payload: {
          id: existingProduct.id,
          name: existingProduct.name.trim().slice(0, 160),
          shortDescription: existingProduct.shortDescription.trim().slice(0, 400),
          categoryId: validCatId,
          subCategory: existingProduct.subCategory,
          brand: existingProduct.brand,
          unitOrSize: existingProduct.unitOrSize,
          details: existingProduct.details,
          availability: existingProduct.availability,
          stockQty: Math.max(0, Math.floor(existingProduct.stockQty || 0)),
          lowStockThreshold: Math.max(0, Math.floor(existingProduct.lowStockThreshold || 5)),
          internalPrice: Math.max(0, Number(existingProduct.internalPrice) || 0),
          isNew: existingProduct.isNew,
          isOffer: existingProduct.isOffer,
          offerStartsAt: existingProduct.offerStartsAt,
          offerExpiresAt: existingProduct.offerExpiresAt,
          isFeaturedPick: existingProduct.isFeaturedPick,
          isVisible: true,
          visualKind: existingProduct.visualKind,
          requireSizeSelection: existingProduct.requireSizeSelection,
          sizeOptions: existingProduct.sizeOptions,
          colorOptions: existingProduct.colorOptions,
          galleryImages: existingProduct.galleryImages,
          catalogReviewStatus: 'approved',
          missingInfoNotes: undefined,
          seoTitle: existingProduct.seoTitle,
          seoDescription: existingProduct.seoDescription,
          imageAlt: existingProduct.imageAlt,
          imageUrl: existingProduct.imageUrl,
        },
      },
    };
  }

  const parsed = parseMissingProductDetails(req);
  const haystack = `${req.productName} ${parsed.sizeOrWeight} ${parsed.brandHint} ${parsed.description} ${parsed.customerNotes}`;

  let chosenLogicalId = 'cat-detergents';
  let resolvedCatId: string | null = null;
  for (const entry of SUGGESTION_CATEGORY_KEYWORDS) {
    if (entry.pattern.test(haystack)) {
      chosenLogicalId = entry.logicalId;
      resolvedCatId = resolveLiveCategoryId(entry.logicalId, liveCategories);
      if (resolvedCatId) break;
    }
  }

  const finalCatId = resolvedCatId ?? sorted[0].id;
  const finalCatName = liveCategories.find((c) => c.id === finalCatId)?.name ?? '';
  const visualKind: ProductVisualKind = resolvedCatId
    ? VISUAL_KIND_BY_LOGICAL_CATEGORY[chosenLogicalId] ?? 'tissue'
    : 'tissue';

  const cleanName = req.productName.trim().slice(0, 160);
  const cleanDetails = [
    parsed.description ? `الوصف: ${parsed.description}` : '',
    parsed.customerNotes ? `ملاحظات: ${parsed.customerNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1200);

  return {
    ok: true,
    value: {
      resolvedCategoryName: finalCatName,
      payload: {
        name: cleanName,
        shortDescription: parsed.description.trim().slice(0, 400),
        categoryId: finalCatId,
        brand: parsed.brandHint.trim().slice(0, 100) || undefined,
        unitOrSize: parsed.sizeOrWeight.trim().slice(0, 80) || undefined,
        details: cleanDetails || undefined,
        availability: 'متوفر',
        stockQty: 0,
        lowStockThreshold: 5,
        internalPrice: 0,
        isNew: true,
        isOffer: false,
        isFeaturedPick: false,
        isVisible: true,
        visualKind,
        catalogReviewStatus: 'approved',
        missingInfoNotes: undefined,
        seoTitle: `${cleanName} | معرض طابا`.slice(0, 160),
        seoDescription: parsed.description.trim().slice(0, 320) || undefined,
        imageAlt: `صورة ${cleanName}`.slice(0, 180),
        imageUrl: req.imageUrl || undefined,
      },
    },
  };
}
