import { Banner, StoreSettings } from '../types/taba';

/**
 * Increment whenever storefront cache shape or freshness semantics change.
 * Returning devices with an older schema version automatically revalidate
 * settings/banners/catalog from Firestore WITHOUT clearing cart, favorites,
 * customer profile, or saved orders.
 */
export const CACHE_SCHEMA_VERSION = 3;

export const STOREFRONT_LIVE_META_THROTTLE_MS = 15 * 1000;

export const PROTECTED_USER_STORAGE_KEYS = [
  'taba_cart_v1',
  'taba_favorites_v1',
  'taba_my_orders_v1',
  'taba_order_status_snapshots_v1',
  'taba_submitted_idem_v1',
  'taba_order_submit_lock_v1',
  'taba_active_checkout_idem_v1',
  'taba_saved_customer_address_v1',
  'taba_store_theme_v1',
] as const;

export const STOREFRONT_CACHE_KEYS = [
  'taba_banners_cache_v1',
  'taba_settings_cache_v1',
  'taba_catalog_cache_v2',
] as const;

export type CatalogSyncReason = 'init' | 'visibility' | 'online' | 'pageshow' | 'manual';

export interface CatalogRefreshDecisionInput {
  force: boolean;
  hasWarmCatalog: boolean;
  cachedSchemaVersion?: number;
  cachedSyncedAt: number;
  catalogTtlMs: number;
  remoteCatalogUpdatedAt?: string;
  cachedCatalogUpdatedAt?: string;
  nowMs: number;
}

export interface LiveMetaDecisionInput {
  force: boolean;
  reason: CatalogSyncReason;
  hasCheckedOnce: boolean;
  cachedSchemaVersion?: number;
  lastMetaCheckAt: number;
  nowMs: number;
  throttleMs?: number;
}

export function isLegacyOrStaleCacheVersion(version?: number): boolean {
  return typeof version !== 'number' || version !== CACHE_SCHEMA_VERSION;
}

export function shouldRevalidateLiveMeta(input: LiveMetaDecisionInput): boolean {
  if (input.force || !input.hasCheckedOnce) return true;
  if (input.reason === 'init' || input.reason === 'online' || input.reason === 'pageshow' || input.reason === 'manual') {
    return true;
  }
  if (isLegacyOrStaleCacheVersion(input.cachedSchemaVersion)) return true;
  const throttle = input.throttleMs ?? STOREFRONT_LIVE_META_THROTTLE_MS;
  return input.nowMs - input.lastMetaCheckAt >= throttle;
}

export function shouldRefreshFullCatalog(input: CatalogRefreshDecisionInput): boolean {
  if (input.force || !input.hasWarmCatalog) return true;
  if (isLegacyOrStaleCacheVersion(input.cachedSchemaVersion)) return true;
  if (input.remoteCatalogUpdatedAt && input.cachedCatalogUpdatedAt !== input.remoteCatalogUpdatedAt) {
    return true;
  }
  if (input.nowMs - input.cachedSyncedAt >= input.catalogTtlMs) {
    return true;
  }
  return false;
}

/**
 * Always replace cached banners strictly with the remote list (including []).
 * Never merge old cached banners back in so deleted banners never resurrect.
 */
export function resolveInitialBanners(
  cachedCatalog: { banners: Banner[]; cacheVersion?: number; hasExplicitBanners?: boolean } | null,
  cachedBanners: Banner[] | null,
  fallbackBanners: Banner[]
): Banner[] {
  if (cachedCatalog) {
    if (
      cachedCatalog.hasExplicitBanners ||
      cachedCatalog.cacheVersion === CACHE_SCHEMA_VERSION ||
      cachedCatalog.banners.length > 0
    ) {
      return cachedCatalog.banners;
    }
  }
  if (cachedBanners !== null) {
    return cachedBanners;
  }
  return fallbackBanners;
}

export interface StorefrontSyncState {
  settings: StoreSettings;
  banners: Banner[];
  catalogUpdatedAt?: string;
  cacheVersion: number;
  syncedAt: number;
}

export function buildFreshMetaUpdate(params: {
  remoteSettings: StoreSettings;
  remoteBanners: Banner[];
  remoteCatalogUpdatedAt?: string;
  nowMs: number;
}): StorefrontSyncState {
  return {
    settings: params.remoteSettings,
    banners: [...params.remoteBanners],
    catalogUpdatedAt: params.remoteCatalogUpdatedAt ?? params.remoteSettings.catalogUpdatedAt,
    cacheVersion: CACHE_SCHEMA_VERSION,
    syncedAt: params.nowMs,
  };
}

export function isNavigatorOffline(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  } catch {
    return false;
  }
}

/**
 * Best-effort cleanup of any legacy Service Workers or CacheStorage entries
 * registered by older builds. Never touches localStorage user data.
 */
export async function unregisterLegacyServiceWorkers(): Promise<number> {
  let removed = 0;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        try {
          const ok = await reg.unregister();
          if (ok) removed += 1;
        } catch {
          // Ignore individual unregister failures
        }
      }
    }
    if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
      const keys = await window.caches.keys();
      for (const key of keys) {
        try {
          await window.caches.delete(key);
        } catch {
          // Ignore individual cache deletion failures
        }
      }
    }
  } catch {
    // Never block app boot
  }
  return removed;
}
