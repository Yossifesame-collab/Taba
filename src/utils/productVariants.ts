import { OrderItem, Product, ProductSizeOption } from '../types/taba';

/** Standard required size options for bags and sacks products in TABA_STORE. */
export const STANDARD_BAG_SIZE_OPTIONS: ProductSizeOption[] = [
  { label: 'صغير' },
  { label: 'وسط' },
  { label: 'كبير' },
];

const BAG_KEYWORD_RE = /(شنط|شنطة|أكياس|اكياس|كيس|أكياس قمامة|أكياس زبالة)/i;

/**
 * Returns true when a product requires an explicit customer size choice before add-to-cart.
 * Triggers whenever requireSizeSelection is enabled OR the product defines multiple size options.
 */
export function requiresExplicitSizeSelection(
  product: Pick<Product, 'requireSizeSelection' | 'sizeOptions'>
): boolean {
  const sizes = product.sizeOptions ?? [];
  if (sizes.length === 0) return false;
  return Boolean(product.requireSizeSelection) || sizes.length > 1;
}

/**
 * Returns true if a product looks like a bag/sack item that is a good candidate for
 * applying the standard (صغير / وسط / كبير) size template inside AdminProducts.
 */
export function isBagOrSackCandidate(
  product: Pick<Product, 'name' | 'subCategory' | 'shortDescription'>
): boolean {
  return BAG_KEYWORD_RE.test(
    `${product.name} ${product.subCategory ?? ''} ${product.shortDescription}`
  );
}

/**
 * Builds a stable unique key for an order item combining productId, selectedSize, and optional fallback index
 * so two lines of the same bag product with different sizes (e.g., صغير vs كبير) never collide.
 */
export function getOrderItemKey(
  item: Pick<OrderItem, 'productId' | 'selectedSize' | 'productName'>,
  index?: number
): string {
  const sizePart = (item.selectedSize ?? '').trim();
  const base = sizePart ? `${item.productId}::${sizePart}` : `${item.productId}::${item.productName}`;
  return index !== undefined ? `${base}#${index}` : base;
}

/**
 * Matches an order item against a target key (supports both legacy productId-only keys and composite size keys).
 */
export function matchesOrderItemTarget(
  item: Pick<OrderItem, 'productId' | 'selectedSize' | 'productName'>,
  targetKeyOrProductId: string,
  targetSize?: string
): boolean {
  if (targetSize !== undefined) {
    return item.productId === targetKeyOrProductId && (item.selectedSize ?? '') === targetSize;
  }
  if (targetKeyOrProductId.includes('::')) {
    const baseKey = getOrderItemKey(item);
    return baseKey === targetKeyOrProductId || targetKeyOrProductId.startsWith(`${baseKey}#`);
  }
  return item.productId === targetKeyOrProductId;
}

/**
 * Returns true when a product is approved and visible for storefront customers.
 */
export function isProductPublishedToStorefront(
  product: Pick<Product, 'isVisible' | 'catalogReviewStatus'>
): boolean {
  return product.isVisible && product.catalogReviewStatus !== 'needs_review';
}

/**
 * Returns the primary display image URL for a product, falling back to the first valid
 * entry in galleryImages when imageUrl is empty so uploaded photos always show on cards.
 */
export function getProductPrimaryImage(
  product: Pick<Product, 'imageUrl' | 'galleryImages'>
): string | undefined {
  const main = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  if (main) return main;
  const fallback = product.galleryImages?.find(
    (img) => typeof img === 'string' && img.trim().length > 0
  );
  return fallback ? fallback.trim() : undefined;
}

/**
 * Normalizes a product name for duplicate detection across existing and staged catalog entries.
 */
export function normalizeCatalogProductName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Staged entries temporarily skipped during bulk review staging by owner decision.
 * `prod-stg-oxi-auto` is deferred until reviewed against the live `اوكسي 9 كيلو اتوماتيك` product.
 */
export const TEMPORARILY_SKIPPED_STAGED_IDS: ReadonlySet<string> = new Set([
  'prod-stg-oxi-auto',
]);

/**
 * Arabic category name aliases used to map logical staged category IDs
 * (e.g., `cat-detergents`) to live Firestore category IDs (e.g., `cat-1797597567063`).
 */
export const STAGED_CATEGORY_ALIASES: Record<string, string[]> = {
  'cat-detergents': [
    'منظفات',
    'المنظفات',
    'منظفات ومساحيق',
    'المنظفات والمساحيق',
    'مساحيق',
    'المساحيق',
  ],
  'cat-care': ['العناية الشخصية', 'عناية شخصية', 'العناية', 'عناية'],
  'cat-paper': ['ورقيات', 'الورقيات', 'ورقيات ومناديل', 'الورقيات والمناديل', 'مناديل'],
  'cat-plastic': ['بلاستيكات', 'البلاستيكات', 'بلاستيك', 'البلاستيك', 'بلاستيكات ومنزلي'],
  'cat-homeware': [
    'ادوات منزليه',
    'أدوات منزلية',
    'الأدوات المنزلية',
    'ادوات منزلية ومطبخ',
    'ادوات مطبخ',
    'أدوات المطبخ',
    'منزلية',
  ],
};

/**
 * Resolves a logical staged category ID to an actual live Firestore category ID.
 * Checks exact ID first (preserves test environment IDs), then matches normalized Arabic name aliases.
 * Returns null if no matching live category exists.
 */
export function resolveLiveCategoryId(
  logicalCategoryId: string,
  liveCategories: Array<{ id: string; name: string }>
): string | null {
  const cleanId = (logicalCategoryId ?? '').trim();
  if (!cleanId || liveCategories.length === 0) return null;

  const exactMatch = liveCategories.find((c) => c.id === cleanId);
  if (exactMatch) return exactMatch.id;

  const aliases = STAGED_CATEGORY_ALIASES[cleanId];
  if (!aliases || aliases.length === 0) return null;
  const normalizedAliases = new Set(aliases.map((a) => normalizeCatalogProductName(a)));

  const aliasMatch = liveCategories.find((c) =>
    normalizedAliases.has(normalizeCatalogProductName(c.name))
  );
  return aliasMatch ? aliasMatch.id : null;
}

/**
 * Filters staged catalog entries so existing products (by ID or normalized name)
 * and any temporarily deferred IDs are never duplicated or overwritten.
 */
export function getMissingStagedProducts<T extends { id: string; name: string }>(
  staged: T[],
  existingProducts: Array<Pick<Product, 'id' | 'name'>>,
  skipIds?: ReadonlySet<string>
): T[] {
  const existingIds = new Set(existingProducts.map((p) => p.id));
  const existingNames = new Set(existingProducts.map((p) => normalizeCatalogProductName(p.name)));
  return staged.filter(
    (item) =>
      !(skipIds && skipIds.has(item.id)) &&
      !existingIds.has(item.id) &&
      !existingNames.has(normalizeCatalogProductName(item.name))
  );
}

/**
 * Computes a collision-free fingerprint for order deduplication that distinguishes
 * identical productIds with different selected sizes/variants.
 */
export function computeOrderFingerprint(
  phoneClean: string,
  zoneId: string = '',
  items: Array<Pick<OrderItem, 'productId' | 'quantity' | 'selectedSize' | 'productName'>>
): string {
  const parts = items
    .map((it) => {
      const sizeKey = (it.selectedSize ?? '').trim().toLowerCase();
      const nameKey = it.productName.trim().toLowerCase();
      return `${it.productId}|${sizeKey}|${nameKey}:${it.quantity}`;
    })
    .sort()
    .join(',');
  return `${phoneClean}|${zoneId}|${parts}`;
}

/**
 * Formats confirmed size/weight/volume options for customer-facing cards and detail views.
 * Never invents unconfirmed sizes or assumes unavailable options.
 */
export function formatProductSizeSummary(
  product: Pick<Product, 'unitOrSize' | 'sizeOptions'>
): { primaryUnit: string; optionLabels: string[]; hasMultipleOptions: boolean } {
  const primaryUnit = (product.unitOrSize ?? '').trim();
  const optionLabels = (product.sizeOptions ?? [])
    .map((opt) => (opt.label ?? '').trim())
    .filter((label) => label.length > 0);
  return {
    primaryUnit,
    optionLabels,
    hasMultipleOptions: optionLabels.length > 1,
  };
}

/**
 * Picks a clear Arabic label for the size/weight/volume selector based on confirmed product data.
 */
export function getSizeSelectorLabel(
  product: Pick<Product, 'name' | 'unitOrSize' | 'sizeOptions' | 'subCategory'>
): string {
  const unitText = `${product.unitOrSize ?? ''} ${(product.sizeOptions ?? []).map((s) => s.label).join(' ')}`;
  const fullText = `${product.name} ${product.subCategory ?? ''} ${unitText}`;

  // Prioritize explicit units in unitOrSize / sizeOptions before brand name hints
  if (/(لتر|مللي|مل)/i.test(unitText)) {
    return 'الحجم / السعة';
  }
  if (/(كيلو|كجم|جرام|جم)/i.test(unitText)) {
    return 'الوزن / الحجم';
  }
  if (/(منديل|مناديل|لفة|لفات|طبقات|رول|قطعة)/i.test(unitText)) {
    return 'العدد / المقاس';
  }

  // Fallback to product name/subcategory hints
  if (/(لتر|مللي|مل|سائل|شامبو|شاور|جل|كلور|معطر)/i.test(fullText)) {
    return 'الحجم / السعة';
  }
  if (/(كيلو|كجم|جرام|جم|مسحوق|اوكسي|أوكسي|اريال|أريال|تايد|برسيل|بونكس)/i.test(fullText)) {
    return 'الوزن / الحجم';
  }
  if (/(منديل|مناديل|لفة|لفات|طبقات|ورق|رول|قطعة)/i.test(fullText)) {
    return 'العدد / المقاس';
  }
  return 'المقاس / الحجم';
}

export type AdminProductSortOption = 'newest' | 'oldest' | 'name_asc' | 'name_desc';

export interface AdminProductFilterOptions {
  query: string;
  reviewFilter: 'all' | 'published' | 'needs_review';
  categoryFilter: string; // 'all' | '__unlinked__' | categoryId
  sortOption: AdminProductSortOption;
}

/**
 * Filters and sorts products strictly for the Admin Products table without mutating
 * the input array or affecting storefront product ordering.
 */
export function filterAndSortAdminProducts(
  products: Product[],
  categories: Array<{ id: string; name: string }>,
  options: AdminProductFilterOptions
): Product[] {
  const q = options.query.trim().toLowerCase();
  const catNameById = new Map(categories.map((c) => [c.id, c.name]));

  const filtered = products.filter((p) => {
    if (options.reviewFilter === 'published' && !isProductPublishedToStorefront(p)) {
      return false;
    }
    if (options.reviewFilter === 'needs_review' && p.catalogReviewStatus !== 'needs_review') {
      return false;
    }
    if (options.categoryFilter && options.categoryFilter !== 'all') {
      if (options.categoryFilter === '__unlinked__') {
        if (catNameById.has(p.categoryId)) return false;
      } else if (p.categoryId !== options.categoryFilter) {
        return false;
      }
    }
    if (!q) return true;
    const catName = catNameById.get(p.categoryId) ?? '';
    return `${p.name} ${p.brand ?? ''} ${p.subCategory ?? ''} ${p.unitOrSize ?? ''} ${catName} ${p.availability}`
      .toLowerCase()
      .includes(q);
  });

  const sorted = [...filtered];
  const parseTs = (iso?: string) => {
    const t = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(t) ? t : 0;
  };

  switch (options.sortOption) {
    case 'name_asc':
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'ar', { sensitivity: 'base' }));
      break;
    case 'name_desc':
      sorted.sort((a, b) => b.name.localeCompare(a.name, 'ar', { sensitivity: 'base' }));
      break;
    case 'oldest':
      sorted.sort((a, b) => parseTs(a.createdAt) - parseTs(b.createdAt));
      break;
    case 'newest':
    default:
      sorted.sort((a, b) => parseTs(b.createdAt) - parseTs(a.createdAt));
      break;
  }

  return sorted;
}

