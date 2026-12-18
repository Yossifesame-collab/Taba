import { Category, Product } from '../types/taba';

export const MIN_BANNER_DURATION_SEC = 1;
export const MAX_BANNER_DURATION_SEC = 60;
export const DEFAULT_BANNER_DURATION_SEC = 5;

/**
 * Checks whether a product categoryId actually exists in the live categories list.
 * Prevents saving orphaned/stale category IDs (such as seed IDs before Firestore sync
 * or deleted category IDs) that would otherwise render as "قسم عام" on the storefront.
 */
export function isValidCategoryId(
  categoryId: string | undefined | null,
  categories: ReadonlyArray<Pick<Category, 'id'>>
): boolean {
  const clean = (categoryId ?? '').trim();
  if (!clean) return false;
  return categories.some((c) => c.id === clean);
}

/**
 * Returns `currentId` if it exists in `categories`, otherwise returns empty string
 * so the admin explicitly chooses a real live section instead of saving a stale ID.
 */
export function resolveSafeCategoryId(
  currentId: string | undefined | null,
  categories: ReadonlyArray<Pick<Category, 'id'>>
): string {
  const clean = (currentId ?? '').trim();
  return isValidCategoryId(clean, categories) ? clean : '';
}

export function countProductsInCategory(
  categoryId: string,
  products: ReadonlyArray<Pick<Product, 'categoryId'>>
): number {
  return products.filter((p) => p.categoryId === categoryId).length;
}

/**
 * Clamps banner slide display duration to a valid integer within firestore.rules bounds (1..60s).
 */
export function clampBannerDurationSec(
  raw: unknown,
  fallback = DEFAULT_BANNER_DURATION_SEC
): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(MIN_BANNER_DURATION_SEC, Math.min(MAX_BANNER_DURATION_SEC, Math.round(num)));
}
