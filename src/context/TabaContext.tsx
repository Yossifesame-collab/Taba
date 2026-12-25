import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  WriteBatch,
  writeBatch,
} from 'firebase/firestore';
import {
  INITIAL_BANNERS,
  INITIAL_CATEGORIES,
  INITIAL_COUPONS,
  INITIAL_FAQS,
  INITIAL_PRODUCTS,
  INITIAL_REVIEWS,
  INITIAL_SETTINGS,
  INITIAL_ZONES,
} from '../data/tabaSeed';
import { STAGED_CATALOG_UPDATES } from '../data/catalogUpdateStaging';
import {
  computeOrderFingerprint,
  getMissingStagedProducts,
  matchesOrderItemTarget,
  resolveLiveCategoryId,
  TEMPORARILY_SKIPPED_STAGED_IDS,
} from '../utils/productVariants';
import { buildOrderValidationPlan } from '../utils/orderValidationChunks';
import {
  calculateOrderTotals,
  isOrderDeliveryFeeConfirmed,
  sanitizeOrderDiscount,
} from '../utils/orderDelivery';
import {
  CACHE_SCHEMA_VERSION,
  CatalogSyncReason,
  isNavigatorOffline,
  resolveInitialBanners,
  shouldRefreshFullCatalog,
  shouldRevalidateLiveMeta,
  unregisterLegacyServiceWorkers,
} from '../utils/cacheFreshness';
import {
  auth,
  classifyFirebaseError,
  createStaffAuthCredential,
  db,
  getDocWithRetry,
  getDocsWithRetry,
  handleFirestoreError,
  isTransientFirestoreOfflineError,
  OperationType,
  testConnection,
} from '../firebase';
import {
  AddressPlaceType,
  AdminNotification,
  AuditLogEntry,
  BackupSnapshot,
  BackupVerificationReport,
  Banner,
  Category,
  ComplaintSuggestion,
  Coupon,
  DeliveryZone,
  FaqItem,
  MissingProductMode,
  MissingProductRequest,
  MissingProductStatus,
  Order,
  OrderItem,
  OrderStatus,
  OrderStatusAlert,
  PriceStockLogEntry,
  Product,
  ProductPriceEntry,
  ProductReview,
  ProductVisualKind,
  ReturnedProductEntry,
  ReturnRequest,
  ReturnRequestStatus,
  SavedOrderAccess,
  SiteExperienceFeedback,
  SiteThemeConfig,
  StaffPermissions,
  StaffRole,
  StaffUser,
  StockAlertSubscription,
  StoreSettings,
} from '../types/taba';
import {
  deriveKeylessOrderTrackingKey,
  deriveOrderActionChainTip,
  deriveOrderActionProof,
  deriveOrderTrackingKey,
  generateOrderTrackingSecret,
  KEYLESS_TRACKING_SEED,
  normalizeTrackingSecret,
} from '../utils/crypto';
import {
  sanitizeImageForFirestore,
  validateBannerMediaSize,
  validateProductMediaSize,
} from '../utils/imageProcessor';
import { sanitizeOrderQuantity } from '../components/QuantityControl';
import {
  mergeSettingsWithDefaults,
  normalizeBannerCopy,
  planCatalogMigration,
  stripUndefined,
  verifyBackupPayload,
} from '../utils/catalogMigration';
import { recordAppError } from '../utils/errorMonitor';
import {
  appendSuggestionBatchMarker,
  computeMissingProductFingerprint,
  MissingProductBatchItemInput,
  validateMissingProductBatch,
  validateMissingProductPayload,
} from '../utils/missingProduct';
import { normalizePhoneDigits } from '../utils/phone';
import {
  clampBannerDurationSec,
  countProductsInCategory,
  isValidCategoryId,
} from '../utils/productCategory';

const CART_STORAGE_KEY = 'taba_cart_v1';
const FAV_STORAGE_KEY = 'taba_favorites_v1';
const MY_ORDERS_STORAGE_KEY = 'taba_my_orders_v1';
const MY_ORDER_STATUS_KEY = 'taba_order_status_snapshots_v1';
const BANNERS_CACHE_KEY = 'taba_banners_cache_v1';
const SETTINGS_CACHE_KEY = 'taba_settings_cache_v1';
const CATALOG_CACHE_KEY = 'taba_catalog_cache_v2';
const CATALOG_TTL_MS = 20 * 60 * 1000;
const STOREFRONT_VISIBILITY_THROTTLE_MS = 5 * 60 * 1000;
const CATALOG_SEEDED_KEY = 'taba_catalog_seeded_v1';
const CATALOG_MIGRATION_DONE_KEY = 'taba_catalog_migration_v2_done';
const DEFAULT_ADMIN_PAGE_SIZE = 50;
const LAST_AUTO_BACKUP_KEY = 'taba_last_auto_backup_at_v1';
const PRE_RESTORE_LOCAL_KEY = 'taba_pre_restore_rollback_v1';

export type BackupRestoreScope = 'all' | 'products' | 'orders' | 'settings';

export interface CartEntry {
  productId: string;
  quantity: number;
  selectedColor?: string;
  selectedSize?: string;
  unitPriceDelta?: number;
}

interface PersistedState {
  categories: Category[];
  products: Product[];
  banners: Banner[];
  zones: DeliveryZone[];
  coupons: Coupon[];
  orders: Order[];
  reviews: ProductReview[];
  complaints: ComplaintSuggestion[];
  returnRequests: ReturnRequest[];
  faqs: FaqItem[];
  settings: StoreSettings;
  auditLog: AuditLogEntry[];
  staffUsers: StaffUser[];
  missingProductRequests: MissingProductRequest[];
  stockAlerts: StockAlertSubscription[];
  siteFeedback: SiteExperienceFeedback[];
  priceStockLogs: PriceStockLogEntry[];
  cart: CartEntry[];
  favorites: string[];
  readNotificationIds: string[];
  dismissedNotificationIds: string[];
}

interface TabaContextValue extends PersistedState {
  currentView: 'store' | 'admin';
  setCurrentView: (view: 'store' | 'admin') => void;
  activeAdminSection: string;
  setActiveAdminSection: (section: string) => void;
  currentStaff: StaffUser | null;
  authReady: boolean;
  authError: string | null;
  ownerClaimed: boolean | null;
  primaryOwnerUid: string | null;
  isCloudLoading: boolean;
  isBannersReady: boolean;
  isOffline: boolean;
  isUsingCachedData: boolean;
  lastSyncedAt: number | null;
  refreshStorefrontCatalog: (force?: boolean, reason?: CatalogSyncReason) => Promise<void>;
  hasMoreOrders: boolean;
  loadMoreOrders: () => void;
  hasMoreAuditLog: boolean;
  loadMoreAuditLog: () => void;
  hasMorePriceStockLogs: boolean;
  loadMorePriceStockLogs: () => void;
  hasMoreComplaints: boolean;
  loadMoreComplaints: () => void;
  hasMoreReturnRequests: boolean;
  loadMoreReturnRequests: () => void;
  hasMoreMissingRequests: boolean;
  loadMoreMissingRequests: () => void;
  notifications: AdminNotification[];
  unreadNotificationsCount: number;
  backupSnapshots: BackupSnapshot[];
  orderStatusAlerts: OrderStatusAlert[];
  dismissOrderStatusAlert: (alertId: string) => void;
  refreshSavedOrdersStatus: () => Promise<void>;
  loginWithCredentials: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  bootstrapOwnerAccount: (payload: {
    name: string;
    username: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logoutStaff: () => void;
  // Cart & Favorites
  addToCart: (
    productId: string,
    qty?: number,
    variant?: { selectedColor?: string; selectedSize?: string; unitPriceDelta?: number }
  ) => void;
  updateCartQty: (
    productId: string,
    qty: number,
    selectedColor?: string,
    selectedSize?: string
  ) => void;
  removeFromCart: (productId: string, selectedColor?: string, selectedSize?: string) => void;
  clearCart: () => void;
  toggleFavorite: (productId: string) => void;
  clearFavorites: () => void;
  reorderIntoCart: (order: Order) => void;
  // Customer Actions
  validateCouponForCart: (
    code: string,
    totalItemsCount: number
  ) => { valid: boolean; coupon?: Coupon; message: string };
  validateCouponAsync: (
    code: string,
    totalItemsCount: number
  ) => Promise<{ valid: boolean; coupon?: Coupon; message: string }>;
  submitOrder: (payload: {
    customerName: string;
    customerPhone: string;
    zoneId?: string;
    addressType?: AddressPlaceType;
    streetName?: string;
    buildingNumber?: string;
    floorNumber?: string;
    apartmentNumber?: string;
    locationUrl?: string;
    detailedAddress: string;
    landmark: string;
    notes: string;
    couponCode?: string;
    idempotencyKey: string;
  }) => Promise<{ ok: boolean; order?: Order; trackingSecret?: string; error?: string }>;
  fetchOrderTracking: (
    orderNumber: string,
    phone: string,
    customerSecret?: string
  ) => Promise<Order | null>;
  fetchOrdersByPhone: (phone: string) => Promise<Order[]>;
  trackOrderPrivate: (orderNumber: string, phone: string) => Order | null;
  getOrdersByPhone: (phone: string) => Order[];
  hasSavedOrderSecret: (orderNumber: string, phone: string) => boolean;
  customerEditOrder: (
    orderId: string,
    phone: string,
    updates: {
      detailedAddress: string;
      landmark: string;
      notes: string;
      items: Array<{ productId: string; quantity: number; selectedSize?: string }>;
    },
    customerSecret?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  customerCancelOrder: (
    orderId: string,
    phone: string,
    reason: string,
    customerSecret?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  customerRespondSubstitute: (
    orderId: string,
    productId: string,
    decision: 'accepted' | 'rejected',
    customerSecret?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  submitProductReview: (payload: {
    productId: string;
    customerName: string;
    rating: number;
    comment: string;
  }) => void;
  submitComplaint: (payload: {
    type: 'شكوى' | 'مقترح';
    customerName: string;
    customerPhone: string;
    orderNumber?: string;
    message: string;
  }) => void;
  submitReturnRequest: (payload: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    productName: string;
    returnedItems?: ReturnedProductEntry[];
    requestType: 'استبدال' | 'استرجاع';
    reason: string;
  }) => ReturnRequest;
  fetchReturnTracking: (codeOrOrder: string, phone: string) => Promise<ReturnRequest[]>;
  trackReturnRequests: (codeOrOrder: string, phone: string) => ReturnRequest[];
  // Admin Actions
  updateOrderByStaff: (
    orderId: string,
    updates: {
      newStatus: OrderStatus;
      notes: string;
      reviewedDiscount?: number;
      reviewedTotal?: number;
      priceReviewedByStaff?: boolean;
      customerApprovedTotal?: boolean;
      cancellationReason?: string;
      items?: OrderItem[];
      deliveryFee?: number;
      deliveryFeeConfirmed?: boolean;
    }
  ) => Promise<{ ok: boolean; error?: string; computedTotal?: number; confirmedFee?: number }>;
  updateOrderItemsAndFeeByStaff: (
    orderId: string,
    updates: {
      items: OrderItem[];
      deliveryFee?: number;
      deliveryFeeConfirmed?: boolean;
      notes?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  proposeSubstituteItem: (
    orderId: string,
    targetProductId: string,
    substituteProductId: string,
    note: string
  ) => Promise<{ ok: boolean; error?: string }>;
  saveProduct: (
    product: Omit<Product, 'id' | 'createdAt' | 'requestCount'> & { id?: string }
  ) => Promise<{ ok: boolean; error?: string; productId?: string }>;
  stageConfirmedCatalogForReview: () => Promise<{
    ok: boolean;
    addedCount?: number;
    skippedCount?: number;
    missingCategoryCount?: number;
    temporarilyDeferredCount?: number;
    error?: string;
  }>;
  deleteProduct: (productId: string) => Promise<{ ok: boolean; error?: string }>;
  submitMissingProductRequest: (payload: {
    productName: string;
    mode: MissingProductMode;
    unitOrSize?: string;
    customerName?: string;
    customerPhone?: string;
    notes: string;
    imageUrl?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  submitMissingProductRequestsBatch: (payload: {
    mode: MissingProductMode;
    customerName?: string;
    customerPhone?: string;
    items: MissingProductBatchItemInput[];
  }) => Promise<{ ok: boolean; submittedCount?: number; error?: string }>;
  updateMissingProductStatus: (
    requestId: string,
    status: MissingProductStatus,
    adminReply?: string,
    linkedProductId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteMissingProductRequest: (requestId: string) => Promise<void>;
  submitStockAlert: (payload: {
    productId: string;
    productName: string;
    customerName: string;
    customerPhone: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  updateStockAlertStatus: (alertId: string, status: 'pending' | 'notified') => Promise<void>;
  submitSiteFeedback: (payload: {
    customerName: string;
    customerPhone?: string;
    rating: number;
    easeOfUseRating: number;
    comment: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  markSiteFeedbackReviewed: (feedbackId: string, adminNote?: string) => Promise<void>;
  addCategory: (
    name: string,
    iconKey?: ProductVisualKind
  ) => Promise<{ ok: boolean; error?: string }>;
  renameCategory: (
    categoryId: string,
    newName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateCategoryDetails: (
    categoryId: string,
    updates: { name?: string; iconKey?: ProductVisualKind }
  ) => Promise<{ ok: boolean; error?: string }>;
  moveCategory: (
    categoryId: string,
    direction: 'up' | 'down'
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteCategory: (categoryId: string) => Promise<{ ok: boolean; error?: string }>;
  saveBanner: (banner: Banner) => Promise<{ ok: boolean; error?: string }>;
  addBanner: (
    banner: Omit<Banner, 'id' | 'sortOrder'>
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteBanner: (bannerId: string) => Promise<{ ok: boolean; error?: string }>;
  moveBanner: (
    bannerId: string,
    direction: 'up' | 'down'
  ) => Promise<{ ok: boolean; error?: string }>;
  renewBannerOfferThreeDays: (bannerId: string) => Promise<{ ok: boolean; error?: string }>;
  renewProductOfferThreeDays: (productId: string) => Promise<{ ok: boolean; error?: string }>;
  applyBulkOffer: (payload: {
    productIds: string[];
    startsAt: string;
    expiresAt: string;
    active: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  saveCoupon: (coupon: Coupon) => Promise<{ ok: boolean; error?: string }>;
  deleteCoupon: (couponId: string) => Promise<{ ok: boolean; error?: string }>;
  saveZone: (zone: DeliveryZone) => Promise<{ ok: boolean; error?: string }>;
  deleteZone: (zoneId: string) => Promise<{ ok: boolean; error?: string }>;
  updateSettings: (partial: Partial<StoreSettings>) => Promise<{ ok: boolean; error?: string }>;
  saveFaq: (faq: FaqItem) => Promise<{ ok: boolean; error?: string }>;
  deleteFaq: (faqId: string) => Promise<{ ok: boolean; error?: string }>;
  moderateReview: (
    reviewId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<{ ok: boolean; error?: string }>;
  updateComplaintStatus: (
    complaintId: string,
    status: ComplaintSuggestion['status'],
    adminReply?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateReturnRequestStatus: (
    requestId: string,
    status: ReturnRequestStatus,
    adminNote?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateReturnRequestDetails: (
    requestId: string,
    updates: {
      status?: ReturnRequestStatus;
      assignedStaffId?: string;
      assignedStaffName?: string;
      adminNote?: string;
      returnedItems?: ReturnedProductEntry[];
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  createStaffReturnRequest: (payload: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    requestType: 'استبدال' | 'استرجاع';
    reason: string;
    returnedItems: ReturnedProductEntry[];
    assignedStaffId?: string;
    adminNote?: string;
  }) => ReturnRequest;
  restockReturnedItem: (
    requestId: string,
    itemIndex: number
  ) => Promise<{ ok: boolean; message: string }>;
  markNotificationRead: (notificationId: string) => void;
  markAllNotificationsRead: () => void;
  dismissNotification: (notificationId: string) => void;
  createStaffAccount: (payload: {
    name: string;
    username: string;
    password: string;
    role: StaffRole;
    permissions: StaffPermissions;
  }) => Promise<{ ok: boolean; error?: string; username?: string }>;
  updateStaffAccount: (
    staffId: string,
    updates: {
      name?: string;
      role?: StaffRole;
      isActive?: boolean;
      permissions?: StaffPermissions;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  resetStaffPassword: (
    staffId: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  changeOwnPassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  removeOwnOwnerAccount: (
    currentPassword: string,
    successorOwnerId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteStaffAccount: (staffId: string) => Promise<{ ok: boolean; error?: string }>;
  updateOwnProfile: (payload: {
    name: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  exportJsonBackup: () => string;
  verifyBackupJson: (jsonString: string) => BackupVerificationReport;
  importJsonBackup: (
    jsonString: string,
    scope?: BackupRestoreScope
  ) => Promise<{ ok: boolean; error?: string }>;
  createBackupSnapshot: (
    label?: string,
    kind?: 'auto' | 'manual'
  ) => Promise<{ ok: boolean; snapshot?: BackupSnapshot; error?: string }>;
  restoreFromSnapshot: (
    snapshotId: string,
    scope?: BackupRestoreScope
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteBackupSnapshot: (snapshotId: string) => void;
  resetDemoWorkspace: () => void;
}

const TabaContext = createContext<TabaContextValue | null>(null);

const OWNER_PERMS: StaffPermissions = {
  manageProducts: true,
  manageOrders: true,
  cancelOrders: true,
  manageOffers: true,
  manageHomepage: true,
  manageDelivery: true,
  manageReviews: true,
  viewReports: true,
  manageStaff: true,
  viewAuditLog: true,
};

// Shared pure helpers (stripUndefined, upgradeAnniversary18To19, normalizeBannerCopy, mergeSettingsWithDefaults) live in ../utils/catalogMigration.ts

function loadLocalArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore read error
  }
  return [];
}

function loadCachedBanners(): Banner[] | null {
  try {
    const raw = localStorage.getItem(BANNERS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((b) => normalizeBannerCopy(b as Banner));
    }
  } catch {
    // Ignore cache read error
  }
  return null;
}

function saveCachedBanners(list: Banner[]): void {
  try {
    localStorage.setItem(BANNERS_CACHE_KEY, JSON.stringify(list));
  } catch {
    try {
      // Fallback: cache banners without inline base64 blobs if storage quota is tight
      const compact = list.map((b) =>
        b.imageUrl && b.imageUrl.startsWith('data:') ? { ...b, imageUrl: undefined } : b
      );
      localStorage.setItem(BANNERS_CACHE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota errors
    }
  }
}

function loadCachedSettings(): StoreSettings | null {
  try {
    const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoreSettings>;
    if (parsed && typeof parsed === 'object') {
      return mergeSettingsWithDefaults(parsed);
    }
  } catch {
    // Ignore cache read error
  }
  return null;
}

function saveCachedSettings(next: StoreSettings): void {
  try {
    localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(next));
  } catch {
    try {
      const compact: StoreSettings =
        next.brandLogoUrl && next.brandLogoUrl.startsWith('data:')
          ? { ...next, brandLogoUrl: INITIAL_SETTINGS.brandLogoUrl }
          : next;
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota errors
    }
  }
}

interface CachedStoreCatalog {
  categories: Category[];
  products: Product[];
  banners: Banner[];
  hasExplicitBanners?: boolean;
  zones: DeliveryZone[];
  faqs: FaqItem[];
  reviews: ProductReview[];
  settings: StoreSettings;
  catalogUpdatedAt?: string;
  cacheVersion?: number;
  syncedAt: number;
}

function loadCachedCatalog(): CachedStoreCatalog | null {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedStoreCatalog>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.products)) return null;
    const hasBannersArray = Array.isArray(parsed.banners);
    return {
      categories: parsed.categories,
      products: parsed.products,
      banners: hasBannersArray
        ? (parsed.banners as Banner[]).map((b) => normalizeBannerCopy(b))
        : [],
      hasExplicitBanners: Boolean(parsed.hasExplicitBanners || (hasBannersArray && parsed.cacheVersion === CACHE_SCHEMA_VERSION)),
      zones: Array.isArray(parsed.zones) ? parsed.zones : [],
      faqs: Array.isArray(parsed.faqs) ? parsed.faqs : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
      settings: mergeSettingsWithDefaults(parsed.settings),
      catalogUpdatedAt: parsed.catalogUpdatedAt,
      cacheVersion: typeof parsed.cacheVersion === 'number' ? parsed.cacheVersion : undefined,
      syncedAt: typeof parsed.syncedAt === 'number' ? parsed.syncedAt : 0,
    };
  } catch {
    return null;
  }
}

function saveCachedCatalog(catalog: CachedStoreCatalog): void {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog));
  } catch {
    // Pass 1: preserve main product imageUrl for all products while trimming galleryImages & inline banner/logo data URLs
    try {
      const keepMainProductImages: CachedStoreCatalog = {
        ...catalog,
        products: catalog.products.map((p) =>
          p.galleryImages && p.galleryImages.length > 0
            ? {
                ...p,
                galleryImages: p.galleryImages.filter((g) => !g.startsWith('data:')),
              }
            : p
        ),
        banners: catalog.banners.map((b) =>
          b.imageUrl?.startsWith('data:') ? { ...b, imageUrl: undefined } : b
        ),
        settings:
          catalog.settings.brandLogoUrl?.startsWith('data:')
            ? { ...catalog.settings, brandLogoUrl: INITIAL_SETTINGS.brandLogoUrl }
            : catalog.settings,
      };
      localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(keepMainProductImages));
      return;
    } catch {
      // Fall through to Pass 2
    }
    // Pass 2: last resort — strip inline data: imageUrl so catalog metadata still caches cleanly
    try {
      const compact: CachedStoreCatalog = {
        ...catalog,
        products: catalog.products.map((p) =>
          p.imageUrl?.startsWith('data:') || (p.galleryImages && p.galleryImages.length > 0)
            ? {
                ...p,
                imageUrl: p.imageUrl?.startsWith('data:') ? undefined : p.imageUrl,
                galleryImages: p.galleryImages?.filter((g) => !g.startsWith('data:')),
              }
            : p
        ),
        banners: catalog.banners.map((b) =>
          b.imageUrl?.startsWith('data:') ? { ...b, imageUrl: undefined } : b
        ),
        settings:
          catalog.settings.brandLogoUrl?.startsWith('data:')
            ? { ...catalog.settings, brandLogoUrl: INITIAL_SETTINGS.brandLogoUrl }
            : catalog.settings,
      };
      localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota errors
    }
  }
}

// sanitizeImageForFirestore imported from ../utils/imageProcessor

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function computeProductAvailability(qty: number, threshold: number): Product['availability'] {
  if (qty <= 0) return 'غير متوفر';
  if (qty <= threshold) return 'كمية محدودة';
  return 'متوفر';
}

function normalizeStaffUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

function isValidStaffUsername(username: string): boolean {
  return /^[a-z0-9_.-]{3,40}$/.test(username);
}

function buildStaffAuthAlias(username: string, version: number): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 5) || 'k9m2a';
  return `${username}.v${version}_${rand}@taba-staff.firebaseapp.com`;
}

function mapFirebaseAuthError(err: unknown): string {
  const classified = classifyFirebaseError(err);
  if (classified.reason !== 'unknown') {
    return classified.messageAr;
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/weak-password')) {
    return 'كلمة المرور ضعيفة جدًا؛ يجب أن تتكون من 8 أحرف على الأقل.';
  }
  return classified.messageAr;
}

async function commitBatchedOps(ops: Array<(batch: WriteBatch) => void>): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const apply of slice) {
      apply(batch);
    }
    await batch.commit();
  }
}

function saveOrderAccessLocal(orderNumber: string, phone: string, trackingSecret?: string) {
  try {
    const numClean = orderNumber.trim().toUpperCase();
    const phoneClean = phone.replace(/[^0-9]/g, '');
    if (!numClean || !phoneClean) return;
    const prev = loadLocalArray<SavedOrderAccess>(MY_ORDERS_STORAGE_KEY).filter(
      (x) => typeof x?.orderNumber === 'string' && typeof x?.phone === 'string'
    );
    const existing = prev.find(
      (x) =>
        x.orderNumber.toUpperCase() === numClean &&
        x.phone.replace(/[^0-9]/g, '') === phoneClean
    );
    const merged: SavedOrderAccess = {
      orderNumber: numClean,
      phone: phoneClean,
      trackingSecret: trackingSecret ?? existing?.trackingSecret,
    };
    const next = [
      merged,
      ...prev.filter(
        (x) =>
          !(
            x.orderNumber.toUpperCase() === numClean &&
            x.phone.replace(/[^0-9]/g, '') === phoneClean
          )
      ),
    ].slice(0, 30);
    localStorage.setItem(MY_ORDERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function getSavedOrderSecret(orderNumber: string, phone: string): string | undefined {
  const numClean = orderNumber.trim().toUpperCase();
  const phoneClean = phone.replace(/[^0-9]/g, '');
  const list = loadLocalArray<SavedOrderAccess>(MY_ORDERS_STORAGE_KEY);
  const found = list.find(
    (x) =>
      typeof x?.orderNumber === 'string' &&
      typeof x?.phone === 'string' &&
      x.orderNumber.toUpperCase() === numClean &&
      x.phone.replace(/[^0-9]/g, '') === phoneClean
  )?.trackingSecret;
  return typeof found === 'string' && found.trim().length > 0 ? found : undefined;
}

function loadOrderStatusMap(): Record<string, OrderStatus> {
  try {
    const raw = localStorage.getItem(MY_ORDER_STATUS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, OrderStatus>;
      }
    }
  } catch {
    // Ignore storage read failure
  }
  return {};
}

function saveOrderStatusSnapshot(orderNumber: string, status: OrderStatus) {
  try {
    const map = loadOrderStatusMap();
    map[orderNumber.trim().toUpperCase()] = status;
    localStorage.setItem(MY_ORDER_STATUS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage write failure
  }
}

const SUBMITTED_IDEM_STORAGE_KEY = 'taba_submitted_idem_v1';
const ORDER_SUBMIT_LOCK_KEY = 'taba_order_submit_lock_v1';

interface SubmittedIdemEntry {
  key: string;
  fingerprint: string;
  order: Order;
  trackingSecret?: string;
  savedAt: number;
}

function loadSubmittedIdemEntries(): SubmittedIdemEntry[] {
  try {
    const raw = localStorage.getItem(SUBMITTED_IDEM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return parsed.filter(
      (item): item is SubmittedIdemEntry =>
        Boolean(item && typeof item.key === 'string' && typeof item.savedAt === 'number' && item.savedAt > cutoff && item.order)
    );
  } catch {
    return [];
  }
}

function saveSubmittedIdemEntry(entry: SubmittedIdemEntry): void {
  try {
    const prev = loadSubmittedIdemEntries().filter((x) => x.key !== entry.key);
    localStorage.setItem(SUBMITTED_IDEM_STORAGE_KEY, JSON.stringify([entry, ...prev].slice(0, 20)));
  } catch {
    // Ignore storage error
  }
}

const RECENT_MISSING_REQ_KEY = 'taba_missing_req_recent_v1';
const MISSING_REQ_COOLDOWN_MS = 2 * 60 * 1000;

function hasRecentMissingSubmission(fingerprint: string): boolean {
  try {
    const raw = localStorage.getItem(RECENT_MISSING_REQ_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw) as Array<{ fp: string; at: number }>;
    const now = Date.now();
    return Array.isArray(list) && list.some((e) => e.fp === fingerprint && now - e.at < MISSING_REQ_COOLDOWN_MS);
  } catch {
    return false;
  }
}

function recordRecentMissingSubmission(fingerprint: string): void {
  try {
    const raw = localStorage.getItem(RECENT_MISSING_REQ_KEY);
    const list = raw ? (JSON.parse(raw) as Array<{ fp: string; at: number }>) : [];
    const now = Date.now();
    const fresh = (Array.isArray(list) ? list : []).filter((e) => now - e.at < MISSING_REQ_COOLDOWN_MS);
    localStorage.setItem(
      RECENT_MISSING_REQ_KEY,
      JSON.stringify([{ fp: fingerprint, at: now }, ...fresh].slice(0, 20))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function buildTrackingPayload(order: Order) {
  return stripUndefined({
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    addressType: order.addressType,
    detailedAddress: order.detailedAddress,
    landmark: order.landmark || '',
    locationUrl: order.locationUrl,
    notes: order.notes || '',
    couponCode: order.couponCode,
    reviewedDiscount: order.reviewedDiscount,
    reviewedTotal: order.reviewedTotal,
    priceReviewedByStaff: order.priceReviewedByStaff,
    customerApprovedTotal: order.customerApprovedTotal,
    status: order.status,
    cancellationReason: order.cancellationReason,
    items: order.items,
    history: order.history,
    createdAt: order.createdAt,
    trackingKey: order.trackingKey,
    actionAuthHash: order.actionAuthHash,
    customerActionCount: order.customerActionCount ?? 0,
    lastCustomerActionId: order.lastCustomerActionId,
    updatedAt: serverTimestamp(),
  });
}

function buildReturnTrackingPayload(req: ReturnRequest) {
  return stripUndefined({
    returnId: req.id,
    returnCode: req.returnCode,
    orderNumber: req.orderNumber,
    requestType: req.requestType,
    reason: req.reason,
    status: req.status,
    assignedStaffName: req.assignedStaffName,
    adminNote: req.adminNote,
    returnedItems: req.returnedItems,
    createdAt: req.createdAt,
    updatedAt: req.updatedAt,
  });
}

export const TabaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialCachedCatalog = useMemo(() => loadCachedCatalog(), []);
  const initialCachedBanners = useMemo(() => loadCachedBanners(), []);
  const initialCachedSettings = useMemo(() => loadCachedSettings(), []);

  const [categories, setCategories] = useState<Category[]>(
    () =>
      initialCachedCatalog && initialCachedCatalog.categories.length > 0
        ? initialCachedCatalog.categories
        : INITIAL_CATEGORIES
  );
  const [rawProducts, setRawProducts] = useState<Product[]>(
    () =>
      initialCachedCatalog && initialCachedCatalog.products.length > 0
        ? initialCachedCatalog.products
        : INITIAL_PRODUCTS
  );
  const [privatePricingMap, setPrivatePricingMap] = useState<Record<string, number>>({});
  const [banners, setBanners] = useState<Banner[]>(() =>
    resolveInitialBanners(
      initialCachedCatalog,
      initialCachedBanners,
      INITIAL_BANNERS.map(normalizeBannerCopy)
    )
  );
  const [zones, setZones] = useState<DeliveryZone[]>(
    () =>
      initialCachedCatalog && initialCachedCatalog.zones.length > 0
        ? initialCachedCatalog.zones
        : INITIAL_ZONES
  );
  const [coupons, setCoupons] = useState<Coupon[]>(INITIAL_COUPONS);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviews, setReviews] = useState<ProductReview[]>(
    () =>
      initialCachedCatalog && initialCachedCatalog.reviews.length > 0
        ? initialCachedCatalog.reviews
        : INITIAL_REVIEWS
  );
  const [complaints, setComplaints] = useState<ComplaintSuggestion[]>([]);
  const [returnRequests, setReturnRequests] = useState<ReturnRequest[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>(
    () =>
      initialCachedCatalog && initialCachedCatalog.faqs.length > 0
        ? initialCachedCatalog.faqs
        : INITIAL_FAQS
  );
  const [settings, setSettings] = useState<StoreSettings>(
    () => initialCachedCatalog?.settings ?? initialCachedSettings ?? INITIAL_SETTINGS
  );
  const settingsRef = useRef<StoreSettings>(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const products = useMemo(() => {
    if (Object.keys(privatePricingMap).length === 0) return rawProducts;
    return rawProducts.map((p) =>
      privatePricingMap[p.id] !== undefined ? { ...p, internalPrice: privatePricingMap[p.id] } : p
    );
  }, [rawProducts, privatePricingMap]);

  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [missingProductRequests, setMissingProductRequests] = useState<MissingProductRequest[]>([]);
  const [stockAlerts, setStockAlerts] = useState<StockAlertSubscription[]>([]);
  const [siteFeedback, setSiteFeedback] = useState<SiteExperienceFeedback[]>([]);
  const [priceStockLogs, setPriceStockLogs] = useState<PriceStockLogEntry[]>([]);
  const [backupSnapshots, setBackupSnapshots] = useState<BackupSnapshot[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>([]);
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<string[]>([]);
  const [orderStatusAlerts, setOrderStatusAlerts] = useState<OrderStatusAlert[]>([]);

  const [cart, setCart] = useState<CartEntry[]>(() => loadLocalArray<CartEntry>(CART_STORAGE_KEY));
  const [favorites, setFavorites] = useState<string[]>(() =>
    loadLocalArray<string>(FAV_STORAGE_KEY)
  );
  const [trackedOrdersCache, setTrackedOrdersCache] = useState<Order[]>([]);
  const [trackedReturnsCache, setTrackedReturnsCache] = useState<ReturnRequest[]>([]);
  const [checkedCouponsCache, setCheckedCouponsCache] = useState<Record<string, Coupon>>({});

  const [currentView, setCurrentViewState] = useState<'store' | 'admin'>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.hash === '#/admin' || window.location.pathname === '/admin') {
        return 'admin';
      }
    }
    return 'store';
  });

  const [currentStaff, setCurrentStaff] = useState<StaffUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [ownerClaimed, setOwnerClaimed] = useState<boolean | null>(null);
  const [primaryOwnerUid, setPrimaryOwnerUid] = useState<string | null>(null);
  const [isCloudLoading, setIsCloudLoading] = useState(() => !initialCachedCatalog);
  const [isBannersReady, setIsBannersReady] = useState<boolean>(
    () =>
      Boolean(
        initialCachedCatalog?.hasExplicitBanners ||
          (initialCachedCatalog && initialCachedCatalog.banners.length > 0) ||
          (initialCachedBanners !== null && initialCachedSettings)
      )
  );
  const [isOffline, setIsOffline] = useState<boolean>(() => isNavigatorOffline());
  const [isUsingCachedData, setIsUsingCachedData] = useState<boolean>(() => isNavigatorOffline());
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() =>
    initialCachedCatalog && initialCachedCatalog.syncedAt > 0 ? initialCachedCatalog.syncedAt : null
  );
  const [activeAdminSection, setActiveAdminSection] = useState<string>('overview');
  const [ordersLimit, setOrdersLimit] = useState<number>(DEFAULT_ADMIN_PAGE_SIZE);
  const [hasMoreOrders, setHasMoreOrders] = useState<boolean>(false);
  const [auditLogLimit, setAuditLogLimit] = useState<number>(DEFAULT_ADMIN_PAGE_SIZE);
  const [hasMoreAuditLog, setHasMoreAuditLog] = useState<boolean>(false);
  const [priceStockLogsLimit, setPriceStockLogsLimit] = useState<number>(DEFAULT_ADMIN_PAGE_SIZE);
  const [hasMorePriceStockLogs, setHasMorePriceStockLogs] = useState<boolean>(false);
  const [complaintsLimit, setComplaintsLimit] = useState<number>(DEFAULT_ADMIN_PAGE_SIZE);
  const [hasMoreComplaints, setHasMoreComplaints] = useState<boolean>(false);
  const [returnRequestsLimit, setReturnRequestsLimit] = useState<number>(DEFAULT_ADMIN_PAGE_SIZE);
  const [hasMoreReturnRequests, setHasMoreReturnRequests] = useState<boolean>(false);
  const [missingRequestsLimit, setMissingRequestsLimit] = useState<number>(DEFAULT_ADMIN_PAGE_SIZE);
  const [hasMoreMissingRequests, setHasMoreMissingRequests] = useState<boolean>(false);
  const loadMoreOrders = useCallback(() => setOrdersLimit((n) => n + DEFAULT_ADMIN_PAGE_SIZE), []);
  const loadMoreAuditLog = useCallback(() => setAuditLogLimit((n) => n + DEFAULT_ADMIN_PAGE_SIZE), []);
  const loadMorePriceStockLogs = useCallback(
    () => setPriceStockLogsLimit((n) => n + DEFAULT_ADMIN_PAGE_SIZE),
    []
  );
  const loadMoreComplaints = useCallback(
    () => setComplaintsLimit((n) => n + DEFAULT_ADMIN_PAGE_SIZE),
    []
  );
  const loadMoreReturnRequests = useCallback(
    () => setReturnRequestsLimit((n) => n + DEFAULT_ADMIN_PAGE_SIZE),
    []
  );
  const loadMoreMissingRequests = useCallback(
    () => setMissingRequestsLimit((n) => n + DEFAULT_ADMIN_PAGE_SIZE),
    []
  );
  const inFlightOrderKeysRef = useRef<Set<string>>(new Set());
  const inFlightOrderFingerprintsRef = useRef<Set<string>>(new Set());
  const inFlightMissingKeysRef = useRef<Set<string>>(new Set());
  const inFlightMiscKeysRef = useRef<Set<string>>(new Set());
  const isBootstrappingOwnerRef = useRef(false);
  const isSelfDeletingRef = useRef(false);
  const hasUpgraded18To19Ref = useRef(false);
  const hasTestedConnectionRef = useRef(false);
  const lastCatalogCheckAtRef = useRef<number>(0);
  const lastLiveMetaCheckAtRef = useRef<number>(0);
  const catalogRefreshInFlightRef = useRef<boolean>(false);
  const storefrontSyncedOnceRef = useRef(false);
  const settingsDebounceTimerRef = useRef<number | null>(null);
  const settingsFlushChainRef = useRef<Promise<{ ok: boolean; error?: string }>>(
    Promise.resolve({ ok: true })
  );
  const pendingSettingsWaitersRef = useRef<Array<(res: { ok: boolean; error?: string }) => void>>([]);
  const pendingSettingsAuditActorRef = useRef<StaffUser | null>(null);

  const persistSnapshotToLocalCatalog = useCallback(
    (patch: Partial<CachedStoreCatalog>) => {
      const prev = loadCachedCatalog();
      const nextSettings = patch.settings ?? prev?.settings ?? settingsRef.current;
      saveCachedCatalog({
        categories: patch.categories ?? prev?.categories ?? categories,
        products: patch.products ?? prev?.products ?? rawProducts,
        banners: patch.banners ?? prev?.banners ?? banners,
        hasExplicitBanners:
          patch.banners !== undefined
            ? true
            : patch.hasExplicitBanners ?? prev?.hasExplicitBanners ?? false,
        zones: patch.zones ?? prev?.zones ?? zones,
        faqs: patch.faqs ?? prev?.faqs ?? faqs,
        reviews: patch.reviews ?? prev?.reviews ?? reviews,
        settings: nextSettings,
        catalogUpdatedAt: patch.catalogUpdatedAt ?? nextSettings.catalogUpdatedAt ?? prev?.catalogUpdatedAt,
        cacheVersion: patch.cacheVersion ?? prev?.cacheVersion ?? CACHE_SCHEMA_VERSION,
        syncedAt: patch.syncedAt ?? prev?.syncedAt ?? Date.now(),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const writeSettingsDocSerialized = useCallback(
    async (writeAuditActor?: StaffUser | null): Promise<{ ok: boolean; error?: string }> => {
      const run = settingsFlushChainRef.current.then(async (): Promise<{ ok: boolean; error?: string }> => {
        const snapshot = stripUndefined(settingsRef.current);
        try {
          try {
            await setDoc(doc(db, 'settings', 'store'), snapshot);
          } catch (innerErr) {
            const innerCode = (innerErr as { code?: string })?.code;
            if (innerCode === 'permission-denied') {
              const { catalogUpdatedAt: _ignored, ...legacySettings } = snapshot;
              await setDoc(doc(db, 'settings', 'store'), legacySettings);
            } else {
              throw innerErr;
            }
          }
          if (writeAuditActor && auth.currentUser) {
            const auditId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            await setDoc(
              doc(db, 'audit_log', auditId),
              stripUndefined({
                id: auditId,
                actorName: (writeAuditActor.name || 'موظف').slice(0, 120),
                actorUsername: writeAuditActor.username ? writeAuditActor.username.slice(0, 64) : undefined,
                actorRole: (writeAuditActor.role || 'staff').slice(0, 40),
                action: 'تحديث إعدادات المعرض',
                details: 'تعديل الإعدادات العامة أو وضع الصيانة أو الشكل والنصوص',
                timestamp: new Date().toISOString(),
                serverTimestamp: serverTimestamp(),
                isSecurityEvent: false,
              })
            ).catch(() => {});
          }
          return { ok: true };
        } catch (err) {
          console.error('settings/store serialized write error:', err);
          const classified = classifyFirebaseError(err);
          recordAppError({
            source: 'firestore',
            code: classified.code,
            messageAr: 'تعذر حفظ إعدادات المتجر على السحابة',
            details: err instanceof Error ? err.message : String(err),
          });
          return { ok: false, error: classified.messageAr };
        }
      });
      settingsFlushChainRef.current = run.catch(() => ({ ok: false, error: 'تعذر حفظ الإعدادات' }));
      return run;
    },
    []
  );

  const flushPendingDebouncedSettings = useCallback(async () => {
    if (settingsDebounceTimerRef.current !== null) {
      window.clearTimeout(settingsDebounceTimerRef.current);
      settingsDebounceTimerRef.current = null;
    }
    const waiters = pendingSettingsWaitersRef.current;
    const actor = pendingSettingsAuditActorRef.current;
    pendingSettingsWaitersRef.current = [];
    pendingSettingsAuditActorRef.current = null;
    if (waiters.length === 0 && !actor) {
      return settingsFlushChainRef.current;
    }
    const res = await writeSettingsDocSerialized(actor);
    waiters.forEach((resolve) => resolve(res));
    return res;
  }, [writeSettingsDocSerialized]);

  useEffect(() => {
    const onHiddenFlush = () => {
      if (document.hidden && pendingSettingsWaitersRef.current.length > 0) {
        void flushPendingDebouncedSettings();
      }
    };
    document.addEventListener('visibilitychange', onHiddenFlush);
    return () => {
      document.removeEventListener('visibilitychange', onHiddenFlush);
      if (settingsDebounceTimerRef.current !== null) {
        window.clearTimeout(settingsDebounceTimerRef.current);
        settingsDebounceTimerRef.current = null;
      }
    };
  }, [flushPendingDebouncedSettings]);

  const touchCatalogUpdatedAt = useCallback(async () => {
    const actor = currentStaff;
    if (!actor) return;
    if (settingsDebounceTimerRef.current !== null) {
      window.clearTimeout(settingsDebounceTimerRef.current);
      settingsDebounceTimerRef.current = null;
    }
    const nowIso = new Date().toISOString();
    const nextSettings = stripUndefined({
      ...settingsRef.current,
      catalogUpdatedAt: nowIso,
    });
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveCachedSettings(nextSettings);
    persistSnapshotToLocalCatalog({ settings: nextSettings, catalogUpdatedAt: nowIso, syncedAt: Date.now() });
    const pendingWaiters = pendingSettingsWaitersRef.current;
    const pendingActor = pendingSettingsAuditActorRef.current;
    pendingSettingsWaitersRef.current = [];
    pendingSettingsAuditActorRef.current = null;
    const res = await writeSettingsDocSerialized(pendingActor);
    pendingWaiters.forEach((resolve) => resolve(res));
  }, [currentStaff, persistSnapshotToLocalCatalog, writeSettingsDocSerialized]);

  useEffect(() => {
    if (currentView !== 'admin' || currentStaff || hasTestedConnectionRef.current) return;
    hasTestedConnectionRef.current = true;
    void testConnection();
  }, [currentView, currentStaff]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage error
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      // Ignore storage error
    }
  }, [favorites]);

  useEffect(() => {
    const onStorageSync = (e: StorageEvent) => {
      if (e.key === CART_STORAGE_KEY) {
        setCart(loadLocalArray<CartEntry>(CART_STORAGE_KEY));
      } else if (e.key === FAV_STORAGE_KEY) {
        setFavorites(loadLocalArray<string>(FAV_STORAGE_KEY));
      }
    };
    window.addEventListener('storage', onStorageSync);
    return () => window.removeEventListener('storage', onStorageSync);
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      setCurrentViewState(window.location.hash === '#/admin' ? 'admin' : 'store');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const setCurrentView = (view: 'store' | 'admin') => {
    setCurrentViewState(view);
    if (typeof window !== 'undefined') {
      window.location.hash = view === 'admin' ? '#/admin' : '#/';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const writeAuditLog = useCallback(
    async (
      actor: { name: string; role: string; username?: string; email?: string },
      action: string,
      details: string,
      isSecurityEvent = false
    ) => {
      if (!auth.currentUser) return;
      const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const entry = stripUndefined({
        id,
        actorName: (actor.name || 'موظف').slice(0, 120),
        actorUsername: actor.username ? actor.username.slice(0, 64) : undefined,
        actorEmail: actor.email ? actor.email.slice(0, 160) : undefined,
        actorRole: (actor.role || 'staff').slice(0, 40),
        action: action.slice(0, 160),
        details: details.slice(0, 600),
        timestamp: new Date().toISOString(),
        serverTimestamp: serverTimestamp(),
        isSecurityEvent,
      });
      try {
        await setDoc(doc(db, 'audit_log', id), entry);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code !== 'permission-denied') {
          console.warn('Audit log write notice:', err);
        }
      }
    },
    []
  );

  // Auto-seed catalog once when Owner first enters empty or partially initialized Firestore database
  const ensureCatalogSeeded = useCallback(
    async (ownerActor: StaffUser, forceCheck = false) => {
      try {
        if (!forceCheck) {
          try {
            if (localStorage.getItem(CATALOG_SEEDED_KEY) === '1') {
              return;
            }
          } catch {
            // Ignore storage read failure
          }
        }

        const [catSnap, prodSnap, banSnap, zoneSnap, coupSnap, faqSnap, settingsSnap] =
          await Promise.all([
            getDocs(query(collection(db, 'categories'), limit(1))),
            getDocs(query(collection(db, 'products'), limit(1))),
            getDocs(query(collection(db, 'banners'), limit(1))),
            getDocs(query(collection(db, 'zones'), limit(1))),
            getDocs(query(collection(db, 'coupons'), limit(1))),
            getDocs(query(collection(db, 'faqs'), limit(1))),
            getDoc(doc(db, 'settings', 'store')),
          ]);

        if (
          !catSnap.empty &&
          !prodSnap.empty &&
          !banSnap.empty &&
          !zoneSnap.empty &&
          !coupSnap.empty &&
          !faqSnap.empty &&
          settingsSnap.exists()
        ) {
          try {
            localStorage.setItem(CATALOG_SEEDED_KEY, '1');
          } catch {
            // Ignore storage write failure
          }
          return;
        }

        const batch = writeBatch(db);
        if (catSnap.empty) {
          for (const cat of INITIAL_CATEGORIES) {
            batch.set(doc(db, 'categories', cat.id), stripUndefined(cat));
          }
        }
        if (prodSnap.empty) {
          for (const prod of INITIAL_PRODUCTS) {
            const maskedProd = stripUndefined({
              ...prod,
              internalPrice: INITIAL_SETTINGS.theme.showPricesOnStore ? prod.internalPrice : 0,
              imageUrl: sanitizeImageForFirestore(prod.imageUrl),
              originalImageUrl: undefined,
            });
            batch.set(doc(db, 'products', prod.id), maskedProd);
            batch.set(doc(db, 'product_pricing', prod.id), {
              id: prod.id,
              internalPrice: prod.internalPrice,
              updatedAt: new Date().toISOString(),
            });
          }
        }
        if (banSnap.empty) {
          for (const ban of INITIAL_BANNERS) {
            batch.set(
              doc(db, 'banners', ban.id),
              stripUndefined({ ...ban, imageUrl: sanitizeImageForFirestore(ban.imageUrl) })
            );
          }
        }
        if (zoneSnap.empty) {
          for (const zone of INITIAL_ZONES) {
            batch.set(doc(db, 'zones', zone.id), stripUndefined(zone));
          }
        }
        if (coupSnap.empty) {
          for (const coup of INITIAL_COUPONS) {
            const codeKey = coup.code.toUpperCase();
            batch.set(doc(db, 'coupons', codeKey), stripUndefined({ ...coup, id: codeKey }));
          }
        }
        if (faqSnap.empty) {
          for (const faq of INITIAL_FAQS) {
            batch.set(doc(db, 'faqs', faq.id), stripUndefined(faq));
          }
        }
        if (!settingsSnap.exists()) {
          batch.set(doc(db, 'settings', 'store'), stripUndefined(INITIAL_SETTINGS));
        }
        await batch.commit();
        try {
          localStorage.setItem(CATALOG_SEEDED_KEY, '1');
        } catch {
          // Ignore storage write failure
        }
        await writeAuditLog(
          ownerActor,
          'تهيئة قاعدة البيانات السحابية',
          'تم رفع الأقسام والمنتجات والبانرات والمناطق والإعدادات الافتراضية إلى Firestore بنجاح.',
          true
        );
      } catch (error) {
        console.warn('ensureCatalogSeeded notice:', error);
      }
    },
    [writeAuditLog]
  );

  // Lazy check for owner_claim ONLY when navigating to Admin view (saves reads on storefront)
  useEffect(() => {
    if (currentView !== 'admin') return;
    let active = true;
    void (async () => {
      try {
        const snap = await getDocWithRetry(doc(db, 'system_bootstrap', 'owner_claim'));
        if (!active) return;
        setOwnerClaimed(snap.exists());
        const data = snap.exists() ? (snap.data() as { ownerUid?: string }) : undefined;
        setPrimaryOwnerUid(typeof data?.ownerUid === 'string' ? data.ownerUid : null);
      } catch (err) {
        if (!active) return;
        console.warn('Bootstrap owner claim check notice:', err);
        setOwnerClaimed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [currentView]);

  const resolveStaffFromUid = useCallback(
    async (uid: string, recordAuditLogin: boolean): Promise<StaffUser | null> => {
      const mapSnap = await getDocWithRetry(doc(db, 'staff_uid_map', uid));
      if (!mapSnap.exists()) {
        return null;
      }
      const mapped = mapSnap.data() as { username?: string };
      const username = mapped.username ? normalizeStaffUsername(mapped.username) : '';
      if (!isValidStaffUsername(username)) {
        return null;
      }

      const staffRef = doc(db, 'staff_users', username);
      const staffSnap = await getDocWithRetry(staffRef);
      if (!staffSnap.exists()) {
        return null;
      }
      const staffData = staffSnap.data() as StaffUser;
      if (staffData.authUid !== uid) {
        return null;
      }
      if (!staffData.isActive && staffData.role !== 'owner') {
        return { ...staffData, id: username, username, isActive: false };
      }

      const nowIso = new Date().toISOString();
      if (recordAuditLogin) {
        await updateDoc(staffRef, { lastLoginAt: nowIso }).catch(() => {});
      }
      const resolvedStaff: StaffUser = {
        ...staffData,
        id: username,
        username,
        permissions: staffData.role === 'owner' ? OWNER_PERMS : staffData.permissions,
        lastLoginAt: recordAuditLogin ? nowIso : staffData.lastLoginAt,
      };
      if (resolvedStaff.role === 'owner') {
        await ensureCatalogSeeded(resolvedStaff);
      }
      if (recordAuditLogin) {
        await writeAuditLog(
          resolvedStaff,
          resolvedStaff.role === 'owner' ? 'تسجيل دخول المالك' : 'تسجيل دخول موظف',
          `دخول موثق باسم المستخدم (${username})`,
          true
        );
      }
      return resolvedStaff;
    },
    [ensureCatalogSeeded, writeAuditLog]
  );

  // Listen to Firebase Auth state and resolve staff profile securely by Auth UID
  useEffect(() => {
    let active = true;
    let retryTimer: number | null = null;
    let onlineListener: (() => void) | null = null;

    const clearPendingRecovery = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (onlineListener) {
        window.removeEventListener('online', onlineListener);
        onlineListener = null;
      }
    };

    const verifySignedInUid = async (uid: string) => {
      try {
        const resolved = await resolveStaffFromUid(uid, false);
        if (!active || auth.currentUser?.uid !== uid) return;
        if (!resolved) {
          setAuthError('انتهت صلاحية بيانات الدخول أو تم تغيير كلمة المرور أو إزالة الحساب.');
          setCurrentStaff(null);
          setAuthReady(true);
          await signOut(auth);
          return;
        }
        if (!resolved.isActive) {
          setAuthError('تم إيقاف هذا الحساب مؤقتًا من قِبل مالك المعرض.');
          setCurrentStaff(null);
          setAuthReady(true);
          await signOut(auth);
          return;
        }

        clearPendingRecovery();
        setCurrentStaff(resolved);
        setAuthError(null);
        setAuthReady(true);
      } catch (error) {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (isTransientFirestoreOfflineError(error)) {
          console.warn('Auth staff verification deferred while Firestore reconnects:', error);
          setAuthError('جاري الاتصال بخادم قاعدة البيانات للتحقق من الجلسة...');
          setAuthReady(true);
          clearPendingRecovery();
          retryTimer = window.setTimeout(() => {
            if (active && auth.currentUser?.uid === uid) {
              void verifySignedInUid(uid);
            }
          }, 3500);
          onlineListener = () => {
            if (active && auth.currentUser?.uid === uid) {
              void verifySignedInUid(uid);
            }
          };
          window.addEventListener('online', onlineListener, { once: true });
          return;
        }
        const classified = classifyFirebaseError(error);
        console.error('Auth staff verification error:', error);
        recordAppError({
          source: 'auth',
          code: classified.code,
          messageAr: classified.messageAr,
          details: error instanceof Error ? error.message : String(error),
        });
        setAuthError(
          classified.reason === 'unknown'
            ? 'تعذر التحقق من صلاحية الحساب في قاعدة البيانات.'
            : classified.messageAr
        );
        setCurrentStaff(null);
        setAuthReady(true);
      }
    };

    const unsub = onAuthStateChanged(auth, (fbUser) => {
      clearPendingRecovery();
      if (isBootstrappingOwnerRef.current) {
        return;
      }
      if (!fbUser) {
        setCurrentStaff(null);
        setAuthReady(true);
        return;
      }
      void verifySignedInUid(fbUser.uid);
    });

    return () => {
      active = false;
      clearPendingRecovery();
      unsub();
    };
  }, [resolveStaffFromUid]);

  // Clean up any legacy Service Workers / CacheStorage once on boot (preserves all localStorage user data)
  useEffect(() => {
    void unregisterLegacyServiceWorkers();
  }, []);

  // Hybrid Storefront Sync:
  // - Always revalidates live settings/store (phone number, hours, maintenance) & banners on visit / reconnect / bfcache restore
  //   so edited or deleted banners and changed phone numbers never stay stale on returning devices.
  // - Keeps the large products/categories/zones/faqs/reviews catalog cached for CATALOG_TTL_MS (20 min) unless catalogUpdatedAt changes.
  const refreshStorefrontCatalog = useCallback(async (force = false, reason: CatalogSyncReason = 'manual') => {
    if (catalogRefreshInFlightRef.current && !force) return;

    const cached = loadCachedCatalog();
    const nowMs = Date.now();
    const hasWarmCache = Boolean(
      cached && cached.categories.length > 0 && cached.products.length > 0
    );

    if (isNavigatorOffline()) {
      setIsOffline(true);
      setIsUsingCachedData(true);
      setIsBannersReady(true);
      setIsCloudLoading(false);
      return;
    }

    const needLiveMeta = shouldRevalidateLiveMeta({
      force,
      reason,
      hasCheckedOnce: storefrontSyncedOnceRef.current,
      cachedSchemaVersion: cached?.cacheVersion,
      lastMetaCheckAt: lastLiveMetaCheckAtRef.current,
      nowMs,
    });

    if (!needLiveMeta && !force && hasWarmCache && cached && nowMs - cached.syncedAt < CATALOG_TTL_MS) {
      setIsBannersReady(true);
      setIsCloudLoading(false);
      return;
    }

    catalogRefreshInFlightRef.current = true;
    try {
      lastLiveMetaCheckAtRef.current = nowMs;

      // Always read live settings + banners directly from server so phone & banner edits/deletes propagate immediately
      const [settingsSnap, banSnap] = await Promise.all([
        getDocWithRetry(doc(db, 'settings', 'store'), 2, true),
        getDocsWithRetry(collection(db, 'banners'), 2, true),
      ]);

      let remoteSettings = settingsRef.current;
      let remoteCatalogUpdatedAt: string | undefined;
      const storeInitialized = settingsSnap.exists();

      if (settingsSnap.exists()) {
        const rawSettings = settingsSnap.data() as Partial<StoreSettings>;
        remoteCatalogUpdatedAt = rawSettings.catalogUpdatedAt;
        remoteSettings = mergeSettingsWithDefaults(rawSettings);
        settingsRef.current = remoteSettings;
        setSettings(remoteSettings);
        saveCachedSettings(remoteSettings);
      }

      // Atomically replace banners with the exact server array (including [] if all banners were deleted)
      const nextBans = banSnap.docs
        .map((d) => normalizeBannerCopy(d.data() as Banner))
        .sort((a, b) => a.sortOrder - b.sortOrder);
      if (!banSnap.empty || storeInitialized) {
        setBanners(nextBans);
        saveCachedBanners(nextBans);
      }

      const syncedNow = Date.now();
      setIsOffline(false);
      setIsUsingCachedData(false);
      setLastSyncedAt(syncedNow);

      const needFullCatalog = shouldRefreshFullCatalog({
        force,
        hasWarmCatalog: hasWarmCache,
        cachedSchemaVersion: cached?.cacheVersion,
        cachedSyncedAt: cached?.syncedAt ?? 0,
        catalogTtlMs: CATALOG_TTL_MS,
        remoteCatalogUpdatedAt,
        cachedCatalogUpdatedAt: cached?.catalogUpdatedAt,
        nowMs: syncedNow,
      });

      if (!needFullCatalog && cached) {
        persistSnapshotToLocalCatalog({
          settings: remoteSettings,
          banners: !banSnap.empty || storeInitialized ? nextBans : cached.banners,
          hasExplicitBanners: !banSnap.empty || storeInitialized || cached.hasExplicitBanners,
          catalogUpdatedAt: remoteCatalogUpdatedAt ?? remoteSettings.catalogUpdatedAt ?? cached.catalogUpdatedAt,
          cacheVersion: CACHE_SCHEMA_VERSION,
        });
        storefrontSyncedOnceRef.current = true;
        return;
      }

      lastCatalogCheckAtRef.current = syncedNow;
      const [catSnap, prodSnap, zoneSnap, faqSnap, revSnap] = await Promise.all([
        getDocs(collection(db, 'categories')),
        getDocs(collection(db, 'products')),
        getDocs(collection(db, 'zones')),
        getDocs(collection(db, 'faqs')),
        getDocs(query(collection(db, 'reviews'), where('status', '==', 'approved'), limit(120))),
      ]);

      const nextCats = !catSnap.empty
        ? catSnap.docs.map((d) => d.data() as Category).sort((a, b) => a.sortOrder - b.sortOrder)
        : storeInitialized
        ? []
        : categories;
      const nextProds = !prodSnap.empty
        ? prodSnap.docs
            .map((d) => d.data() as Product)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : storeInitialized
        ? []
        : rawProducts;
      const nextZones = !zoneSnap.empty
        ? zoneSnap.docs.map((d) => d.data() as DeliveryZone)
        : storeInitialized
        ? []
        : zones;
      const nextFaqs = !faqSnap.empty
        ? faqSnap.docs.map((d) => d.data() as FaqItem)
        : storeInitialized
        ? []
        : faqs;
      const nextRevs = revSnap.docs
        .map((d) => d.data() as ProductReview)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      if (!catSnap.empty || storeInitialized) setCategories(nextCats);
      if (!prodSnap.empty || storeInitialized) setRawProducts(nextProds);
      if (!zoneSnap.empty || storeInitialized) setZones(nextZones);
      if (!faqSnap.empty || storeInitialized) setFaqs(nextFaqs);
      setReviews(nextRevs);

      saveCachedCatalog({
        categories: nextCats,
        products: nextProds,
        banners: !banSnap.empty || storeInitialized ? nextBans : banners,
        hasExplicitBanners: !banSnap.empty || storeInitialized,
        zones: nextZones,
        faqs: nextFaqs,
        reviews: nextRevs,
        settings: remoteSettings,
        catalogUpdatedAt: remoteCatalogUpdatedAt ?? remoteSettings.catalogUpdatedAt,
        cacheVersion: CACHE_SCHEMA_VERSION,
        syncedAt: Date.now(),
      });
      storefrontSyncedOnceRef.current = true;
    } catch (err) {
      console.warn('Storefront catalog sync notice (keeping cached data):', err);
      const classified = classifyFirebaseError(err);
      const networkDown = classified.reason === 'offline' || isNavigatorOffline();
      setIsOffline(networkDown);
      setIsUsingCachedData(true);
      recordAppError({
        source: 'catalog',
        code: classified.code,
        messageAr: 'تعذر تحديث بيانات المتجر من السحابة (تم العرض من الذاكرة المؤقتة)',
        details: err instanceof Error ? err.message : String(err),
      });
    } finally {
      catalogRefreshInFlightRef.current = false;
      setIsBannersReady(true);
      setIsCloudLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch between Storefront (low-read cached sync) and Authenticated Admin (real-time listeners)
  const useLiveCatalogListeners = Boolean(currentView === 'admin' && currentStaff);

  useEffect(() => {
    if (useLiveCatalogListeners) {
      const unsubs: Array<() => void> = [];
      let bannersSynced = false;
      let settingsSynced = false;
      const markReady = () => {
        if (bannersSynced && settingsSynced) {
          setIsBannersReady(true);
        }
      };

      unsubs.push(
        onSnapshot(
          collection(db, 'categories'),
          (snap) => {
            if (!snap.empty || !snap.metadata.fromCache) {
              const list = snap.docs
                .map((d) => d.data() as Category)
                .sort((a, b) => a.sortOrder - b.sortOrder);
              setCategories(list);
              persistSnapshotToLocalCatalog({ categories: list });
            }
            setIsCloudLoading(false);
          },
          (err) => console.warn('Admin categories listener notice:', err)
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'products'),
          (snap) => {
            if (!snap.empty || !snap.metadata.fromCache) {
              const list = snap.docs
                .map((d) => d.data() as Product)
                .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
              setRawProducts(list);
              persistSnapshotToLocalCatalog({ products: list });
            }
          },
          (err) => console.warn('Admin products listener notice:', err)
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'banners'),
          (snap) => {
            if (!snap.empty || !snap.metadata.fromCache) {
              const list = snap.docs
                .map((d) => normalizeBannerCopy(d.data() as Banner))
                .sort((a, b) => a.sortOrder - b.sortOrder);
              setBanners(list);
              saveCachedBanners(list);
              persistSnapshotToLocalCatalog({ banners: list });
            }
            bannersSynced = true;
            markReady();
          },
          (err) => {
            bannersSynced = true;
            markReady();
            console.warn('Admin banners listener notice:', err);
          }
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'zones'),
          (snap) => {
            if (!snap.empty || !snap.metadata.fromCache) {
              const list = snap.docs.map((d) => d.data() as DeliveryZone);
              setZones(list);
              persistSnapshotToLocalCatalog({ zones: list });
            }
          },
          (err) => console.warn('Admin zones listener notice:', err)
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'faqs'),
          (snap) => {
            if (!snap.empty || !snap.metadata.fromCache) {
              const list = snap.docs.map((d) => d.data() as FaqItem);
              setFaqs(list);
              persistSnapshotToLocalCatalog({ faqs: list });
            }
          },
          (err) => console.warn('Admin faqs listener notice:', err)
        )
      );

      unsubs.push(
        onSnapshot(
          doc(db, 'settings', 'store'),
          (snap) => {
            if (snap.exists()) {
              const merged = mergeSettingsWithDefaults(snap.data() as Partial<StoreSettings>);
              settingsRef.current = merged;
              setSettings(merged);
              saveCachedSettings(merged);
              persistSnapshotToLocalCatalog({
                settings: merged,
                catalogUpdatedAt: merged.catalogUpdatedAt,
              });
            }
            settingsSynced = true;
            markReady();
          },
          (err) => {
            settingsSynced = true;
            markReady();
            console.warn('Admin settings listener notice:', err);
          }
        )
      );

      return () => {
        unsubs.forEach((u) => u());
      };
    }

    const readinessFallbackTimer = window.setTimeout(() => {
      setIsBannersReady(true);
    }, 2000);
    void refreshStorefrontCatalog(false, 'init');

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void refreshStorefrontCatalog(false, 'visibility');
      }
    };
    const onOnline = () => {
      void refreshStorefrontCatalog(false, 'online');
    };
    const onOffline = () => {
      setIsOffline(true);
      setIsUsingCachedData(true);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void refreshStorefrontCatalog(false, 'pageshow');
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.clearTimeout(readinessFallbackTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [useLiveCatalogListeners, refreshStorefrontCatalog, persistSnapshotToLocalCatalog]);

  // Persist 18 -> 19 / 2008 -> 2007 copy cleanup & legacy price isolation once when authorized staff enters Admin
  useEffect(() => {
    if (!useLiveCatalogListeners || !currentStaff || hasUpgraded18To19Ref.current) return;
    const canEditHomepage =
      currentStaff.role === 'owner' || currentStaff.permissions.manageHomepage;
    const canEditProducts =
      currentStaff.role === 'owner' || currentStaff.permissions.manageProducts;
    if (!canEditHomepage && !canEditProducts) return;
    try {
      if (localStorage.getItem(CATALOG_MIGRATION_DONE_KEY) === '1') {
        hasUpgraded18To19Ref.current = true;
        return;
      }
    } catch {
      // Ignore storage read failure
    }

    void (async () => {
      try {
        const [banSnap, settingsSnap, prodSnap, pricingSnap] = await Promise.all([
          canEditHomepage ? getDocs(collection(db, 'banners')) : Promise.resolve(null),
          getDoc(doc(db, 'settings', 'store')),
          canEditProducts ? getDocs(collection(db, 'products')) : Promise.resolve(null),
          canEditProducts ? getDocs(collection(db, 'product_pricing')) : Promise.resolve(null),
        ]);
        const plan = planCatalogMigration({
          banners: banSnap ? banSnap.docs.map((d) => ({ ...(d.data() as Banner), id: (d.data() as Banner).id || d.id })) : [],
          rawSettings: settingsSnap.exists() ? (settingsSnap.data() as Partial<StoreSettings>) : null,
          products: prodSnap ? prodSnap.docs.map((d) => ({ ...(d.data() as Product), id: (d.data() as Product).id || d.id })) : [],
          existingPricingIds: new Set(pricingSnap ? pricingSnap.docs.map((d) => d.id) : []),
          canEditHomepage,
          canEditProducts,
          fallbackShowPrices: settingsRef.current.theme.showPricesOnStore,
          nowIso: new Date().toISOString(),
        });

        const migrationOps: Array<(batch: WriteBatch) => void> = [];
        for (const bannerDoc of plan.bannersToUpsert) {
          migrationOps.push((batch) => batch.set(doc(db, 'banners', bannerDoc.id), bannerDoc));
        }
        if (plan.settingsCopyMigrated && plan.nextSettings) {
          const nextSettings = plan.nextSettings;
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          saveCachedSettings(nextSettings);
          persistSnapshotToLocalCatalog({
            settings: nextSettings,
            catalogUpdatedAt: nextSettings.catalogUpdatedAt,
          });
        }
        for (const pricingDoc of plan.pricingToCreate) {
          migrationOps.push((batch) => batch.set(doc(db, 'product_pricing', pricingDoc.id), pricingDoc));
        }
        for (const pid of plan.productIdsToScrubPrice) {
          migrationOps.push((batch) => batch.update(doc(db, 'products', pid), { internalPrice: 0 }));
        }
        if (plan.shouldWriteSettings && plan.nextSettings) {
          const nextSettings = plan.nextSettings;
          migrationOps.push((batch) => batch.set(doc(db, 'settings', 'store'), nextSettings));
        }

        if (migrationOps.length > 0) {
          await commitBatchedOps(migrationOps);
        }
        hasUpgraded18To19Ref.current = true;
        try {
          localStorage.setItem(CATALOG_MIGRATION_DONE_KEY, '1');
        } catch {
          // Ignore storage write failure
        }
      } catch (err) {
        console.warn('Bootstrap catalog migration notice:', err);
        recordAppError({
          source: 'firestore',
          code: (err as { code?: string })?.code,
          messageAr: 'تعذر إكمال الترحيل التلقائي للبيانات القديمة عند دخول الإدارة',
          details: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  }, [useLiveCatalogListeners, currentStaff, persistSnapshotToLocalCatalog]);

  // Reviews listener (lazy: active only in Admin on relevant tabs; storefront uses refreshStorefrontCatalog)
  const canManageReviews = Boolean(
    currentStaff && (currentStaff.role === 'owner' || currentStaff.permissions.manageReviews)
  );
  const needReviewsInAdmin = ['overview', 'notifications', 'reviews', 'reports', 'backup'].includes(
    activeAdminSection
  );
  useEffect(() => {
    if (!authReady || !useLiveCatalogListeners || !needReviewsInAdmin) return;
    const revQuery = canManageReviews
      ? query(collection(db, 'reviews'), limit(120))
      : query(collection(db, 'reviews'), where('status', '==', 'approved'), limit(100));

    const unsub = onSnapshot(
      revQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ProductReview)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        setReviews(list);
      },
      (err) => {
        if (isSelfDeletingRef.current) return;
        const code = (err as { code?: string })?.code;
        if (canManageReviews && code === 'permission-denied' && auth.currentUser) {
          void resolveStaffFromUid(auth.currentUser.uid, false).then((fresh) => {
            if (!fresh) {
              setAuthError('تمت إزالة صلاحية دخول هذا الحساب أو تغيير كلمة مروره من قِبل المالك.');
              setCurrentStaff(null);
              void signOut(auth);
            } else if (!fresh.isActive) {
              setAuthError('تم إيقاف هذا الحساب مؤقتًا من قِبل مالك المعرض.');
              setCurrentStaff(null);
              void signOut(auth);
            } else {
              setCurrentStaff(fresh);
            }
          });
          return;
        }
        console.warn('Admin reviews listener notice:', err);
      }
    );
    return () => unsub();
  }, [authReady, useLiveCatalogListeners, needReviewsInAdmin, canManageReviews, resolveStaffFromUid]);

  // Authenticated Staff-Only Real-time Subscriptions (strictly permission-scoped to match Firestore rules)
  const staffIdentityKey = currentStaff ? `${currentStaff.id}:${currentStaff.role}` : null;
  const staffPermsKey = currentStaff ? JSON.stringify(currentStaff.permissions) : '';

  useEffect(() => {
    if (!authReady || !currentStaff) {
      setOrders([]);
      setComplaints([]);
      setReturnRequests([]);
      setStaffUsers([]);
      setAuditLog([]);
      setMissingProductRequests([]);
      setStockAlerts([]);
      setSiteFeedback([]);
      setPriceStockLogs([]);
      setBackupSnapshots([]);
      setPrivatePricingMap({});
      setReadNotificationIds([]);
      setDismissedNotificationIds([]);
      return;
    }

    // Never attach permanent staff listeners while browsing the storefront
    if (!useLiveCatalogListeners) {
      return;
    }

    const unsubs: Array<() => void> = [];
    const usernameLower = normalizeStaffUsername(currentStaff.username || currentStaff.id);
    const isOwner = currentStaff.role === 'owner';
    const perms = currentStaff.permissions;
    const handleStaffListenerError = async (err: unknown, op: OperationType, path: string) => {
      if (isSelfDeletingRef.current) return;
      const code = (err as { code?: string })?.code;
      if (code === 'permission-denied') {
        const fbUser = auth.currentUser;
        if (!fbUser) return;
        try {
          const fresh = await resolveStaffFromUid(fbUser.uid, false);
          if (!fresh) {
            setAuthError('تمت إزالة صلاحية دخول هذا الحساب أو تغيير كلمة مروره من قِبل المالك.');
            setCurrentStaff(null);
            await signOut(auth);
            return;
          }
          if (!fresh.isActive) {
            setAuthError('تم إيقاف هذا الحساب مؤقتًا من قِبل مالك المعرض.');
            setCurrentStaff(null);
            await signOut(auth);
            return;
          }
          if (
            JSON.stringify(fresh.permissions) !== JSON.stringify(currentStaff.permissions) ||
            fresh.role !== currentStaff.role
          ) {
            setCurrentStaff(fresh);
            return;
          }
        } catch {
          // Fall through cleanly
        }
      }
      console.warn(`Staff listener notice (${op} ${path}):`, err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: `تعذر مزامنة البيانات المباشرة (${path})`,
        details: err instanceof Error ? err.message : String(err),
      });
    };

    // Live self-profile watcher (enforces real-time suspension, UID/password rotation, or role/permission changes)
    unsubs.push(
      onSnapshot(
        doc(db, 'staff_users', usernameLower),
        (snap) => {
          if (!snap.exists()) {
            if (isSelfDeletingRef.current) return;
            setAuthError('تمت إزالة صلاحية دخول هذا الحساب من قاعدة البيانات.');
            setCurrentStaff(null);
            void signOut(auth);
            return;
          }
          const fresh = snap.data() as StaffUser;
          const activeUid = auth.currentUser?.uid;
          if (fresh.authUid && activeUid && fresh.authUid !== activeUid) {
            setAuthError('تم تحديث كلمة مرور هذا الحساب أو إنهاء الجلسة من قِبل المالك. يرجى تسجيل الدخول مجددًا.');
            setCurrentStaff(null);
            void signOut(auth);
            return;
          }
          if (!fresh.isActive && fresh.role !== 'owner') {
            setAuthError('تم إيقاف هذا الحساب مؤقتًا من قِبل مالك المعرض.');
            setCurrentStaff(null);
            void signOut(auth);
            return;
          }
          setCurrentStaff((prev) => {
            if (!prev) return { ...fresh, id: usernameLower, username: usernameLower };
            const prevPerms = JSON.stringify(prev.permissions);
            const nextPerms = JSON.stringify(fresh.permissions);
            if (
              prev.role === fresh.role &&
              prev.isActive === fresh.isActive &&
              prev.name === fresh.name &&
              prev.credentialVersion === fresh.credentialVersion &&
              prevPerms === nextPerms
            ) {
              return prev;
            }
            return { ...fresh, id: usernameLower, username: usernameLower };
          });
        },
        (err) => {
          if (isSelfDeletingRef.current) return;
          console.warn('Self staff listener notice:', err);
          setAuthError('انتهت صلاحية الجلسة أو تم تغيير كلمة المرور من قِبل المالك.');
          setCurrentStaff(null);
          void signOut(auth);
        }
      )
    );

    const sec = activeAdminSection;
    const needPricing = ['overview', 'products', 'orders', 'reports', 'offers', 'missing-requests', 'backup'].includes(sec);
    const needOrders = ['overview', 'notifications', 'orders', 'returns', 'reports', 'delivery', 'backup'].includes(sec);
    const needOrderActions = ['overview', 'notifications', 'orders'].includes(sec);
    const needComplaints = ['overview', 'notifications', 'delivery', 'reports', 'backup'].includes(sec);
    const needReturns = ['overview', 'notifications', 'returns', 'orders', 'reports', 'delivery', 'backup'].includes(sec);
    const needStaffList = ['staff', 'returns', 'orders', 'overview'].includes(sec);
    const needCoupons = ['offers', 'orders', 'overview', 'backup'].includes(sec);
    const needAuditLog = sec === 'staff';
    const needBackups = sec === 'backup';
    const needMissingAndFeedback = ['missing-requests', 'notifications', 'overview'].includes(sec);
    const needPriceStockLogs = ['reports', 'products', 'staff'].includes(sec);

    if (needPricing && (isOwner || perms.manageProducts || perms.manageOrders || perms.viewReports)) {
      unsubs.push(
        onSnapshot(
          collection(db, 'product_pricing'),
          (snap) => {
            const nextMap: Record<string, number> = {};
            snap.docs.forEach((d) => {
              const data = d.data() as Partial<ProductPriceEntry> & { productId?: string };
              const pid = data.id || data.productId || d.id;
              if (typeof data.internalPrice === 'number' && Number.isFinite(data.internalPrice)) {
                nextMap[pid] = data.internalPrice;
              }
            });
            setPrivatePricingMap(nextMap);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'product_pricing')
        )
      );
    } else if (!isOwner && !perms.manageProducts && !perms.manageOrders && !perms.viewReports) {
      setPrivatePricingMap({});
    }

    if (needOrders && (isOwner || perms.manageOrders || perms.viewReports || perms.manageDelivery)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(ordersLimit)),
          (snap) => {
            const list = snap.docs.map((d) => d.data() as Order);
            setOrders(list);
            setHasMoreOrders(snap.docs.length >= ordersLimit);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'orders')
        )
      );
    } else if (!isOwner && !perms.manageOrders && !perms.viewReports && !perms.manageDelivery) {
      setOrders([]);
      setHasMoreOrders(false);
    }

    if (needComplaints && (isOwner || perms.manageDelivery || perms.manageOrders || perms.manageReviews)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'complaints'), orderBy('createdAt', 'desc'), limit(complaintsLimit)),
          (snap) => {
            const list = snap.docs.map((d) => d.data() as ComplaintSuggestion);
            setComplaints(list);
            setHasMoreComplaints(snap.docs.length >= complaintsLimit);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'complaints')
        )
      );
    } else if (!isOwner && !perms.manageDelivery && !perms.manageOrders && !perms.manageReviews) {
      setComplaints([]);
      setHasMoreComplaints(false);
    }

    if (needReturns && (isOwner || perms.manageOrders || perms.manageDelivery)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'return_requests'), orderBy('createdAt', 'desc'), limit(returnRequestsLimit)),
          (snap) => {
            const list = snap.docs.map((d) => d.data() as ReturnRequest);
            setReturnRequests(list);
            setHasMoreReturnRequests(snap.docs.length >= returnRequestsLimit);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'return_requests')
        )
      );
    } else if (!isOwner && !perms.manageOrders && !perms.manageDelivery) {
      setReturnRequests([]);
      setHasMoreReturnRequests(false);
    }

    if (needStaffList && (isOwner || perms.manageOrders || perms.manageDelivery)) {
      unsubs.push(
        onSnapshot(
          collection(db, 'staff_users'),
          (snap) => {
            setStaffUsers(snap.docs.map((d) => d.data() as StaffUser));
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'staff_users')
        )
      );
    } else if (!isOwner && !perms.manageOrders && !perms.manageDelivery) {
      setStaffUsers([currentStaff]);
    }

    if (needCoupons && (isOwner || perms.manageOffers || perms.manageOrders)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'coupons'), limit(100)),
          (snap) => {
            setCoupons(snap.docs.map((d) => d.data() as Coupon));
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'coupons')
        )
      );
    } else if (!isOwner && !perms.manageOffers && !perms.manageOrders) {
      setCoupons([]);
    }

    unsubs.push(
      onSnapshot(
        doc(db, 'staff_notification_state', usernameLower),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as {
              readNotificationIds?: string[];
              dismissedNotificationIds?: string[];
            };
            setReadNotificationIds(data.readNotificationIds ?? []);
            setDismissedNotificationIds(data.dismissedNotificationIds ?? []);
          }
        },
        (err) =>
          void handleStaffListenerError(
            err,
            OperationType.GET,
            `staff_notification_state/${usernameLower}`
          )
      )
    );

    // Automatically apply customer pre-prep actions onto staff orders collection atomically (when viewing orders/overview/notifications)
    if (needOrderActions && (isOwner || perms.manageOrders)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'order_customer_actions'), limit(50)),
          async (snap) => {
            for (const actionDoc of snap.docs) {
              const act = actionDoc.data() as {
                id: string;
                orderId: string;
                actionType: 'edit' | 'cancel' | 'substitute_response';
                payload: Record<string, unknown>;
              };
              if (act.actionType === 'cancel' && !isOwner && !perms.cancelOrders) {
                continue;
              }
              try {
                const ordRef = doc(db, 'orders', act.orderId);
                await runTransaction(db, async (tx) => {
                  const freshActSnap = await tx.get(actionDoc.ref);
                  if (!freshActSnap.exists()) return;

                  const ordSnap = await tx.get(ordRef);
                  if (!ordSnap.exists()) {
                    tx.delete(actionDoc.ref);
                    return;
                  }

                  const ord = ordSnap.data() as Order & { serverCreatedAt?: unknown };
                  const trackingKey =
                    ord.trackingKey ||
                    `${ord.orderNumber.toUpperCase()}_${ord.customerPhone.replace(/[^0-9]/g, '')}`;
                  const trackingRef = doc(db, 'order_tracking', trackingKey);
                  const trackingSnap = await tx.get(trackingRef);
                  if (!trackingSnap.exists()) {
                    tx.delete(actionDoc.ref);
                    return;
                  }

                  const tData = trackingSnap.data() as Partial<Order>;
                  const nextStatus = tData.status ?? ord.status;
                  const nextItems = tData.items ?? ord.items;
                  const wasDeducted = ord.stockDeducted === true;

                  const shouldRestoreOnCancel =
                    wasDeducted && act.actionType === 'cancel' && nextStatus === 'ملغي';
                  const shouldAdjustOnEdit =
                    wasDeducted && act.actionType === 'edit' && nextStatus !== 'ملغي';

                  const oldQtyByProd = new Map<string, number>();
                  for (const it of ord.items) {
                    oldQtyByProd.set(it.productId, (oldQtyByProd.get(it.productId) ?? 0) + it.quantity);
                  }
                  const newQtyByProd = new Map<string, number>();
                  for (const it of nextItems) {
                    newQtyByProd.set(it.productId, (newQtyByProd.get(it.productId) ?? 0) + it.quantity);
                  }

                  const affectedProdIds = Array.from(
                    new Set([...oldQtyByProd.keys(), ...newQtyByProd.keys()])
                  );
                  const prodSnaps = new Map<string, Product>();
                  if (shouldRestoreOnCancel || shouldAdjustOnEdit) {
                    const pDocs = await Promise.all(
                      affectedProdIds.map((pid) => tx.get(doc(db, 'products', pid)))
                    );
                    pDocs.forEach((pSnap, idx) => {
                      if (pSnap.exists()) {
                        prodSnaps.set(affectedProdIds[idx], pSnap.data() as Product);
                      }
                    });
                  }

                  if (shouldRestoreOnCancel) {
                    for (const [pid, oldQty] of oldQtyByProd.entries()) {
                      const pData = prodSnaps.get(pid);
                      if (!pData || oldQty <= 0) continue;
                      const nextQty = pData.stockQty + oldQty;
                      const nextAvail = computeProductAvailability(nextQty, pData.lowStockThreshold);
                      tx.update(doc(db, 'products', pid), {
                        stockQty: nextQty,
                        availability: nextAvail,
                      });
                    }
                  } else if (shouldAdjustOnEdit) {
                    for (const pid of affectedProdIds) {
                      const pData = prodSnaps.get(pid);
                      if (!pData) continue;
                      const delta = (oldQtyByProd.get(pid) ?? 0) - (newQtyByProd.get(pid) ?? 0);
                      if (delta === 0) continue;
                      const nextQty = Math.max(0, pData.stockQty + delta);
                      const nextAvail = computeProductAvailability(nextQty, pData.lowStockThreshold);
                      tx.update(doc(db, 'products', pid), {
                        stockQty: nextQty,
                        availability: nextAvail,
                      });
                    }
                  }

                  tx.set(
                    ordRef,
                    stripUndefined({
                      ...ord,
                      status: nextStatus,
                      cancellationReason: tData.cancellationReason ?? ord.cancellationReason,
                      detailedAddress: tData.detailedAddress ?? ord.detailedAddress,
                      landmark: tData.landmark ?? ord.landmark,
                      notes: tData.notes ?? ord.notes,
                      items: nextItems,
                      history: tData.history ?? ord.history,
                      stockDeducted: shouldRestoreOnCancel ? false : ord.stockDeducted,
                      priceReviewedByStaff:
                        act.actionType === 'edit' ? false : ord.priceReviewedByStaff,
                      customerApprovedTotal:
                        act.actionType === 'edit' ? false : ord.customerApprovedTotal,
                      trackingKey: tData.trackingKey ?? ord.trackingKey,
                      actionAuthHash: tData.actionAuthHash ?? ord.actionAuthHash,
                      customerActionCount: tData.customerActionCount ?? ord.customerActionCount,
                      lastCustomerActionId: tData.lastCustomerActionId ?? ord.lastCustomerActionId,
                      serverCreatedAt: ord.serverCreatedAt ?? serverTimestamp(),
                    })
                  );
                  tx.delete(actionDoc.ref);
                });
              } catch (err) {
                console.error('Error syncing customer order action:', err);
              }
            }
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'order_customer_actions')
        )
      );
    }

    if (needAuditLog && (isOwner || perms.viewAuditLog)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'audit_log'), orderBy('timestamp', 'desc'), limit(auditLogLimit)),
          (snap) => {
            setAuditLog(snap.docs.map((d) => d.data() as AuditLogEntry));
            setHasMoreAuditLog(snap.docs.length >= auditLogLimit);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'audit_log')
        )
      );
    } else if (!isOwner && !perms.viewAuditLog) {
      setAuditLog([]);
      setHasMoreAuditLog(false);
    }

    if (needBackups && (isOwner || perms.manageDelivery || perms.manageHomepage)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'backup_snapshots'), orderBy('createdAt', 'desc'), limit(5)),
          (snap) => {
            setBackupSnapshots(snap.docs.map((d) => d.data() as BackupSnapshot));
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'backup_snapshots')
        )
      );
    } else if (!isOwner && !perms.manageDelivery && !perms.manageHomepage) {
      setBackupSnapshots([]);
    }

    if (needMissingAndFeedback && (isOwner || perms.manageProducts || perms.manageOrders)) {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'missing_product_requests'),
            orderBy('createdAt', 'desc'),
            limit(missingRequestsLimit)
          ),
          (snap) => {
            setMissingProductRequests(snap.docs.map((d) => d.data() as MissingProductRequest));
            setHasMoreMissingRequests(snap.docs.length >= missingRequestsLimit);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'missing_product_requests')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stock_alerts'), orderBy('createdAt', 'desc'), limit(50)),
          (snap) => {
            setStockAlerts(snap.docs.map((d) => d.data() as StockAlertSubscription));
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'stock_alerts')
        )
      );
    } else if (!isOwner && !perms.manageProducts && !perms.manageOrders) {
      setMissingProductRequests([]);
      setHasMoreMissingRequests(false);
      setStockAlerts([]);
    }

    if (needMissingAndFeedback && (isOwner || perms.manageReviews || perms.manageOrders)) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'site_feedback'), orderBy('createdAt', 'desc'), limit(50)),
          (snap) => {
            setSiteFeedback(snap.docs.map((d) => d.data() as SiteExperienceFeedback));
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'site_feedback')
        )
      );
    } else if (!isOwner && !perms.manageReviews && !perms.manageOrders) {
      setSiteFeedback([]);
    }

    if (needPriceStockLogs && (isOwner || perms.viewReports || perms.manageProducts)) {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'price_stock_logs'),
            orderBy('changedAt', 'desc'),
            limit(priceStockLogsLimit)
          ),
          (snap) => {
            setPriceStockLogs(snap.docs.map((d) => d.data() as PriceStockLogEntry));
            setHasMorePriceStockLogs(snap.docs.length >= priceStockLogsLimit);
          },
          (err) => void handleStaffListenerError(err, OperationType.LIST, 'price_stock_logs')
        )
      );
    } else if (!isOwner && !perms.viewReports && !perms.manageProducts) {
      setPriceStockLogs([]);
      setHasMorePriceStockLogs(false);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    authReady,
    useLiveCatalogListeners,
    activeAdminSection,
    staffIdentityKey,
    staffPermsKey,
    ordersLimit,
    auditLogLimit,
    priceStockLogsLimit,
    complaintsLimit,
    returnRequestsLimit,
    missingRequestsLimit,
  ]);

  const buildCompactCloudBackupJson = useCallback(() => {
    const cleanStrip = <T extends Record<string, unknown>>(item: T) => {
      const { serverCreatedAt: _s, ...rest } = item;
      return rest;
    };
    const baseData = {
      categories,
      products: products.map(({ originalImageUrl: _orig, ...rest }) => rest),
      banners,
      zones,
      coupons,
      orders: orders.map((o) => cleanStrip(o as unknown as Record<string, unknown>)),
      reviews: reviews.map((r) => cleanStrip(r as unknown as Record<string, unknown>)),
      complaints: complaints.map((c) => cleanStrip(c as unknown as Record<string, unknown>)),
      returnRequests: returnRequests.map((r) => cleanStrip(r as unknown as Record<string, unknown>)),
      faqs,
      settings,
    };
    const fullStr = JSON.stringify(baseData, null, 2);
    if (getUtf8ByteLength(fullStr) <= 440000) return fullStr;

    // Strip inline data: URLs if needed so cloud snapshot stays strictly below Firestore 500KB limit
    const strippedData = {
      ...baseData,
      products: baseData.products.map((p) =>
        p.imageUrl && p.imageUrl.startsWith('data:') ? { ...p, imageUrl: undefined } : p
      ),
      banners: banners.map((b) =>
        b.imageUrl && b.imageUrl.startsWith('data:') ? { ...b, imageUrl: undefined } : b
      ),
      settings:
        settings.brandLogoUrl && settings.brandLogoUrl.startsWith('data:')
          ? { ...settings, brandLogoUrl: INITIAL_SETTINGS.brandLogoUrl }
          : settings,
    };
    return JSON.stringify(strippedData);
  }, [
    categories,
    products,
    banners,
    zones,
    coupons,
    orders,
    reviews,
    complaints,
    returnRequests,
    faqs,
    settings,
  ]);

  // Periodic automatic snapshot scheduler (tracks timestamp locally so settings/store is never dirty-written)
  useEffect(() => {
    if (!currentStaff || !settings.autoBackupEnabled) return;
    const canBackup =
      currentStaff.role === 'owner' ||
      currentStaff.permissions.manageDelivery ||
      currentStaff.permissions.manageHomepage;
    if (!canBackup) return;

    const intervalMs = Math.max(1, settings.autoBackupIntervalHours || 6) * 60 * 60 * 1000;
    let lastLocalTs = 0;
    try {
      const savedTs = localStorage.getItem(LAST_AUTO_BACKUP_KEY);
      if (savedTs) lastLocalTs = new Date(savedTs).getTime() || 0;
    } catch {
      // Ignore storage read error
    }
    const latestAutoSnapTs = backupSnapshots.find((s) => s.kind === 'auto')?.createdAt
      ? new Date(backupSnapshots.find((s) => s.kind === 'auto')!.createdAt).getTime()
      : 0;
    const settingsTs = settings.lastAutoBackupAt
      ? new Date(settings.lastAutoBackupAt).getTime()
      : 0;
    const lastTs = Math.max(lastLocalTs, latestAutoSnapTs, settingsTs);

    if (!lastTs || Date.now() - lastTs >= intervalMs) {
      const nowIso = new Date().toISOString();
      const payloadJson = buildCompactCloudBackupJson();
      if (getUtf8ByteLength(payloadJson) <= 480000 && payloadJson.length <= 495000) {
        const snapId = `snap-auto-${Date.now()}`;
        const snap: BackupSnapshot = {
          id: snapId,
          label: `نسخة دورية تلقائية (${new Date(nowIso).toLocaleString('ar-EG', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })})`,
          kind: 'auto',
          createdAt: nowIso,
          createdBy: 'النسخ السحابي التلقائي',
          stats: {
            products: products.length,
            categories: categories.length,
            orders: orders.length,
            returns: returnRequests.length,
            complaints: complaints.length,
            staff: staffUsers.length,
          },
          payloadJson,
        };
        try {
          localStorage.setItem(LAST_AUTO_BACKUP_KEY, nowIso);
        } catch {
          // Ignore storage write failure
        }
        void setDoc(doc(db, 'backup_snapshots', snapId), stripUndefined(snap)).catch(() => {});
      }
    }
  }, [
    currentStaff,
    settings.autoBackupEnabled,
    settings.autoBackupIntervalHours,
    settings.lastAutoBackupAt,
    backupSnapshots,
    products.length,
    categories.length,
    orders.length,
    returnRequests.length,
    complaints.length,
    staffUsers.length,
    buildCompactCloudBackupJson,
  ]);

  // ==================== Auth Handlers (Username + Password via Firebase Auth) ====================

  const bootstrapOwnerAccount = async (payload: {
    name: string;
    username: string;
    password: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    const cleanName = payload.name.trim();
    const cleanUsername = normalizeStaffUsername(payload.username);
    if (cleanName.length < 2) {
      return { ok: false, error: 'يرجى إدخال اسم المالك (حرفان على الأقل).' };
    }
    if (!isValidStaffUsername(cleanUsername)) {
      return {
        ok: false,
        error:
          'اسم المستخدم يجب أن يكون بالإنجليزية (3 إلى 40 حرفًا: حروف صغيرة أو أرقام أو . _ - بدون مسافات أو @).',
      };
    }
    if (payload.password.length < 8) {
      return { ok: false, error: 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.' };
    }

    const claimSnap = await getDocWithRetry(doc(db, 'system_bootstrap', 'owner_claim'));
    if (claimSnap.exists()) {
      setOwnerClaimed(true);
      return { ok: false, error: 'تمت تهيئة حساب المالك مسبقًا. يرجى تسجيل الدخول مباشرة.' };
    }

    const authEmailAlias = buildStaffAuthAlias(cleanUsername, 1);
    const nowIso = new Date().toISOString();
    isBootstrappingOwnerRef.current = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, authEmailAlias, payload.password);
      const uid = cred.user.uid;
      const ownerDoc: StaffUser = {
        id: cleanUsername,
        username: cleanUsername,
        name: cleanName,
        role: 'owner',
        isActive: true,
        permissions: OWNER_PERMS,
        authUid: uid,
        authEmailAlias,
        credentialVersion: 1,
        passwordUpdatedAt: nowIso,
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'system_bootstrap', 'owner_claim'), {
        claimed: true,
        ownerUid: uid,
        claimedAt: nowIso,
      });
      batch.set(doc(db, 'staff_uid_map', uid), {
        username: cleanUsername,
        updatedAt: nowIso,
      });
      batch.set(doc(db, 'staff_login_directory', cleanUsername), {
        username: cleanUsername,
        authEmailAlias,
      });
      batch.set(doc(db, 'staff_users', cleanUsername), stripUndefined(ownerDoc));
      await batch.commit();

      setOwnerClaimed(true);
      setCurrentStaff(ownerDoc);
      setAuthReady(true);
      await ensureCatalogSeeded(ownerDoc);
      await writeAuditLog(
        ownerDoc,
        'تهيئة حساب المالك الرئيسي',
        `إنشاء حساب المالك (${cleanUsername}) بنظام اسم المستخدم وكلمة المرور الآمن`,
        true
      );
      return { ok: true };
    } catch (err) {
      await signOut(auth).catch(() => {});
      const msg = mapFirebaseAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      isBootstrappingOwnerRef.current = false;
    }
  };

  const loginWithCredentials = async (
    username: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    const cleanUsername = normalizeStaffUsername(username);
    if (!isValidStaffUsername(cleanUsername)) {
      const msg = 'يرجى إدخال اسم مستخدم صحيح (أحرف إنجليزية أو أرقام أو . _ - بدون @).';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    if (!password) {
      const msg = 'يرجى إدخال كلمة المرور.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    try {
      const dirSnap = await getDocWithRetry(doc(db, 'staff_login_directory', cleanUsername));
      if (!dirSnap.exists()) {
        const msg = 'اسم المستخدم أو كلمة المرور غير صحيحة.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      const dirData = dirSnap.data() as { authEmailAlias?: string };
      if (!dirData.authEmailAlias) {
        const msg = 'تعذر العثور على بيانات المصادقة لهذا الحساب.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      const cred = await signInWithEmailAndPassword(auth, dirData.authEmailAlias, password);
      const resolved = await resolveStaffFromUid(cred.user.uid, true);
      if (!resolved) {
        await signOut(auth).catch(() => {});
        const msg = 'انتهت صلاحية بيانات الدخول أو تم تغيير كلمة المرور مؤخرًا.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      if (!resolved.isActive) {
        await signOut(auth).catch(() => {});
        const msg = 'تم إيقاف هذا الحساب مؤقتًا من قِبل مالك المعرض.';
        setAuthError(msg);
        return { ok: false, error: msg };
      }
      setCurrentStaff(resolved);
      setAuthError(null);
      return { ok: true };
    } catch (err) {
      const msg = mapFirebaseAuthError(err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'auth',
        code: classified.code,
        messageAr: msg,
        details: err instanceof Error ? err.message : String(err),
      });
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  };

  const logoutStaff = () => {
    const staffSnapshot = currentStaff;
    setCurrentStaff(null);
    void (async () => {
      try {
        if (staffSnapshot && auth.currentUser) {
          await writeAuditLog(staffSnapshot, 'تسجيل خروج', 'خروج آمن من لوحة الإدارة', true);
        }
      } finally {
        await signOut(auth).catch(() => {});
      }
    })();
  };

  // ==================== Cart & Favorites ====================

  const matchesCartEntry = (
    c: CartEntry,
    productId: string,
    selectedColor?: string,
    selectedSize?: string
  ) =>
    c.productId === productId &&
    (c.selectedColor ?? '') === (selectedColor ?? '') &&
    (c.selectedSize ?? '') === (selectedSize ?? '');

  const addToCart = (
    productId: string,
    qty = 1,
    variant?: { selectedColor?: string; selectedSize?: string; unitPriceDelta?: number }
  ) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod || prod.availability === 'غير متوفر') return;
    const safeQty = sanitizeOrderQuantity(qty);
    const selColor = variant?.selectedColor?.trim() || undefined;
    const selSize = variant?.selectedSize?.trim() || undefined;
    const delta = variant?.unitPriceDelta ?? 0;
    setCart((prev) => {
      const existing = prev.find((c) => matchesCartEntry(c, productId, selColor, selSize));
      return existing
        ? prev.map((c) =>
            matchesCartEntry(c, productId, selColor, selSize)
              ? {
                  ...c,
                  quantity: sanitizeOrderQuantity(c.quantity + safeQty),
                  unitPriceDelta: delta || c.unitPriceDelta,
                }
              : c
          )
        : [
            ...prev,
            {
              productId,
              quantity: safeQty,
              ...(selColor ? { selectedColor: selColor } : {}),
              ...(selSize ? { selectedSize: selSize } : {}),
              ...(delta ? { unitPriceDelta: delta } : {}),
            },
          ];
    });
  };

  const updateCartQty = (
    productId: string,
    qty: number,
    selectedColor?: string,
    selectedSize?: string
  ) => {
    if (!Number.isFinite(qty) || qty <= 0) {
      setCart((prev) =>
        prev.filter((c) => !matchesCartEntry(c, productId, selectedColor, selectedSize))
      );
      return;
    }
    const safeQty = sanitizeOrderQuantity(qty);
    setCart((prev) =>
      prev.map((c) =>
        matchesCartEntry(c, productId, selectedColor, selectedSize) ? { ...c, quantity: safeQty } : c
      )
    );
  };

  const removeFromCart = (productId: string, selectedColor?: string, selectedSize?: string) => {
    setCart((prev) =>
      prev.filter((c) => !matchesCartEntry(c, productId, selectedColor, selectedSize))
    );
  };

  const clearCart = () => setCart([]);

  const toggleFavorite = (productId: string) => {
    setFavorites((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const clearFavorites = () => setFavorites([]);

  const reorderIntoCart = (order: Order) => {
    setCart((prev) => {
      const nextCart = [...prev];
      for (const item of order.items) {
        const prod = products.find((p) => p.id === item.productId);
        if (!prod || prod.availability === 'غير متوفر') continue;
        const selSize = item.selectedSize?.trim() || undefined;
        const existing = nextCart.find((c) =>
          matchesCartEntry(c, item.productId, undefined, selSize)
        );
        if (existing) {
          existing.quantity += item.quantity;
        } else {
          nextCart.push({
            productId: item.productId,
            quantity: item.quantity,
            ...(selSize ? { selectedSize: selSize } : {}),
          });
        }
      }
      return nextCart;
    });
  };

  // ==================== Coupons & Checkout ====================

  const evaluateCoupon = (coupon: Coupon | undefined, totalItemsCount: number) => {
    if (!coupon || !coupon.isActive) {
      return { valid: false, message: 'الكوبون غير صالح أو متوقف حاليًا' };
    }
    if (new Date(coupon.expiresAt).getTime() < Date.now()) {
      return { valid: false, message: 'انتهت صلاحية هذا الكوبون' };
    }
    if (coupon.usedCount >= coupon.maxUses) {
      return { valid: false, message: 'تم استنفاد الحد الأقصى لاستخدام الكوبون' };
    }
    if (totalItemsCount < coupon.minItemsCount) {
      return {
        valid: false,
        message: `يتطلب الكوبون ${coupon.minItemsCount} قطع على الأقل في الطلب`,
      };
    }
    return {
      valid: true,
      coupon,
      message: `تم تسجيل الكوبون (${coupon.code}) وسيتم تطبيقه بعد مراجعة الأسعار`,
    };
  };

  const validateCouponForCart = (code: string, totalItemsCount: number) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return { valid: false, message: 'يرجى إدخال كود الكوبون' };
    const coupon =
      checkedCouponsCache[clean] ?? coupons.find((c) => c.code.toUpperCase() === clean);
    return evaluateCoupon(coupon, totalItemsCount);
  };

  const validateCouponAsync = async (code: string, totalItemsCount: number) => {
    const clean = code.trim().toUpperCase();
    if (!clean || !/^[A-Z0-9_-]+$/.test(clean)) {
      return { valid: false, message: 'يرجى إدخال كود كوبون صحيح' };
    }
    try {
      const snap = await Promise.race([
        getDoc(doc(db, 'coupons', clean)),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('COUPON_TIMEOUT')), 8000)
        ),
      ]);
      if (!snap.exists()) {
        return { valid: false, message: 'كود الكوبون غير موجود' };
      }
      const coupon = snap.data() as Coupon;
      setCheckedCouponsCache((prev) => ({ ...prev, [clean]: coupon }));
      return evaluateCoupon(coupon, totalItemsCount);
    } catch (error) {
      console.warn('Coupon validation notice:', error);
      return {
        valid: false,
        message: 'تعذر التحقق من الكوبون حاليًا، يمكنك إرسال الطلب بدون كوبون أو المحاولة مجددًا.',
      };
    }
  };

  const submitOrder = async (payload: {
    customerName: string;
    customerPhone: string;
    zoneId?: string;
    addressType?: AddressPlaceType;
    streetName?: string;
    buildingNumber?: string;
    floorNumber?: string;
    apartmentNumber?: string;
    locationUrl?: string;
    detailedAddress: string;
    landmark: string;
    notes: string;
    couponCode?: string;
    idempotencyKey: string;
  }) => {
    if (settings.isMaintenanceMode) {
      return { ok: false, error: settings.maintenanceMessage };
    }
    if (!settings.isAcceptingOrders) {
      return { ok: false, error: settings.pauseMessage };
    }
    if (cart.length === 0) {
      return { ok: false, error: 'السلة فارغة' };
    }

    const nameClean = payload.customerName.trim();
    if (nameClean.length < 2 || nameClean.length > 120) {
      return { ok: false, error: 'يرجى إدخال اسم العميل (حرفين على الأقل)' };
    }

    const phoneClean = normalizePhoneDigits(payload.customerPhone);
    if (!/^01[0125][0-9]{8}$/.test(phoneClean)) {
      return { ok: false, error: 'يرجى إدخال رقم هاتف مصري صحيح مكون من 11 رقمًا' };
    }

    const totalQty = cart.reduce((acc, c) => acc + c.quantity, 0);

    if (cart.length > 100) {
      return {
        ok: false,
        error: 'الحد الأقصى للطلب الواحد هو 100 صنف. يرجى تقسيم الطلب على طلبين أو تقليل عدد الأصناف.',
      };
    }

    const missingCartIds: string[] = [];
    const items: OrderItem[] = [];
    for (const entry of cart) {
      const prod = products.find((p) => p.id === entry.productId);
      if (!prod) {
        missingCartIds.push(entry.productId);
        continue;
      }
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(prod.id)) {
        return {
          ok: false,
          error: `تعذر تسجيل المنتج «${prod.name}» بسبب معرّف غير صالح. يرجى إزالته من السلة والمحاولة مجددًا.`,
        };
      }
      const qty = Math.max(1, Math.min(500, Math.floor(Number(entry.quantity) || 1)));
      const variantParts = [entry.selectedColor, entry.selectedSize].filter(Boolean);
      const displayName = (
        variantParts.length > 0
          ? `${prod.name} (${variantParts.join(' · ')})`
          : prod.name
      )
        .trim()
        .slice(0, 160);
      if (!displayName) {
        return { ok: false, error: 'يوجد منتج في السلة بدون اسم صالح. يرجى مراجعة السلة.' };
      }
      const cleanSelectedSize = entry.selectedSize?.trim().slice(0, 40) || undefined;
      items.push({
        productId: prod.id,
        productName: displayName,
        quantity: qty,
        ...(cleanSelectedSize ? { selectedSize: cleanSelectedSize } : {}),
        internalUnitPrice: 0, // Never trust browser-submitted unit prices at checkout; resolved authoritatively by staff from Firestore catalog
      });
    }

    if (missingCartIds.length > 0) {
      return {
        ok: false,
        error: `يوجد ${missingCartIds.length} صنف في السلة لم يعد متاحًا بالكتالوج الحالي. يرجى تحديث السلة وإزالة الأصناف غير المتوفرة ثم إعادة تأكيد الطلب.`,
      };
    }

    if (items.length === 0) {
      return { ok: false, error: 'لم يتم العثور على المنتجات المختارة في السلة' };
    }

    const cleanIdemKey = payload.idempotencyKey
      ? payload.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
      : '';
    const orderFingerprint = computeOrderFingerprint(phoneClean, '', items);

    if (inFlightOrderFingerprintsRef.current.has(orderFingerprint)) {
      return { ok: false, error: 'جاري تسجيل هذا الطلب حاليًا، يرجى الانتظار لحظات.' };
    }

    if (cleanIdemKey) {
      if (inFlightOrderKeysRef.current.has(cleanIdemKey)) {
        return { ok: false, error: 'جاري تسجيل طلبك حاليًا، يرجى الانتظار لحظات.' };
      }
      const existingOrder = [...orders, ...trackedOrdersCache].find(
        (o) => o.idempotencyKey && o.idempotencyKey === payload.idempotencyKey
      );
      if (existingOrder) {
        return {
          ok: true,
          order: existingOrder,
          trackingSecret: getSavedOrderSecret(existingOrder.orderNumber, phoneClean),
        };
      }
      const localSubmitted = loadSubmittedIdemEntries();
      const matchedIdem = localSubmitted.find((x) => x.key === cleanIdemKey);
      if (matchedIdem) {
        setCart([]);
        return {
          ok: true,
          order: matchedIdem.order,
          trackingSecret:
            matchedIdem.trackingSecret ??
            getSavedOrderSecret(matchedIdem.order.orderNumber, phoneClean),
        };
      }
      const recentDupCutoff = Date.now() - 90 * 1000;
      const recentSameContent = localSubmitted.find(
        (x) => x.fingerprint === orderFingerprint && x.savedAt >= recentDupCutoff
      );
      if (recentSameContent) {
        setCart([]);
        return {
          ok: true,
          order: recentSameContent.order,
          trackingSecret:
            recentSameContent.trackingSecret ??
            getSavedOrderSecret(recentSameContent.order.orderNumber, phoneClean),
        };
      }
    }

    // Cross-tab lock to prevent double-submit across multiple open browser tabs
    const lockOwnerKey = cleanIdemKey || `fp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const lockRaw = localStorage.getItem(ORDER_SUBMIT_LOCK_KEY);
      if (lockRaw) {
        const lock = JSON.parse(lockRaw) as { key?: string; fingerprint?: string; expiresAt?: number };
        if (lock.expiresAt && lock.expiresAt > Date.now() && lock.fingerprint === orderFingerprint) {
          return { ok: false, error: 'جاري تسجيل هذا الطلب بالفعل في نافذة أخرى، يرجى الانتظار لحظات.' };
        }
      }
      localStorage.setItem(
        ORDER_SUBMIT_LOCK_KEY,
        JSON.stringify({
          key: lockOwnerKey,
          fingerprint: orderFingerprint,
          expiresAt: Date.now() + 20000,
        })
      );
    } catch {
      // Ignore storage errors
    }

    let appliedCouponCode: string | undefined;
    if (payload.couponCode && payload.couponCode.trim()) {
      const check = await validateCouponAsync(payload.couponCode, totalQty);
      if (!check.valid) {
        try {
          localStorage.removeItem(ORDER_SUBMIT_LOCK_KEY);
        } catch {
          // Ignore storage error
        }
        return { ok: false, error: check.message };
      }
      appliedCouponCode = check.coupon?.code;
    }

    const orderNumSuffix = `${String(Date.now()).slice(-6)}${Math.floor(10 + Math.random() * 89)}`;
    const orderNumber = `TABA-${orderNumSuffix}`;
    const orderId =
      cleanIdemKey.length >= 6
        ? `ord-${cleanIdemKey}`
        : `ord-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    const trackingSecret = generateOrderTrackingSecret();
    const trackingKey = await deriveOrderTrackingKey(orderNumber, phoneClean, trackingSecret);
    const actionAuthHash = await deriveOrderActionChainTip(
      orderNumber,
      phoneClean,
      trackingSecret
    );
    const rawComposedAddress = payload.streetName?.trim()
      ? [
          payload.streetName.trim(),
          payload.buildingNumber?.trim() ? `عمارة/منزل ${payload.buildingNumber.trim()}` : '',
          payload.floorNumber?.trim() ? `الدور ${payload.floorNumber.trim()}` : '',
          payload.apartmentNumber?.trim() ? `شقة/وحدة ${payload.apartmentNumber.trim()}` : '',
          payload.addressType ? `(${payload.addressType})` : '',
        ]
          .filter(Boolean)
          .join(' — ')
      : payload.detailedAddress.trim();
    const composedAddress = rawComposedAddress.slice(0, 400);
    if (composedAddress.length < 3) {
      return { ok: false, error: 'يرجى كتابة العنوان التفصيلي بشكل واضح لتوصيل الطلب.' };
    }

    const nowIso = new Date().toISOString();
    const newOrder: Order = {
      id: orderId,
      orderNumber,
      customerName: nameClean,
      customerPhone: phoneClean,
      addressType: payload.addressType,
      streetName: payload.streetName?.trim().slice(0, 160) || undefined,
      buildingNumber: payload.buildingNumber?.trim().slice(0, 40) || undefined,
      floorNumber: payload.floorNumber?.trim().slice(0, 40) || undefined,
      apartmentNumber: payload.apartmentNumber?.trim().slice(0, 40) || undefined,
      locationUrl: payload.locationUrl?.trim().slice(0, 400) || undefined,
      detailedAddress: composedAddress,
      landmark: (payload.landmark.trim() || 'غير محدد').slice(0, 200),
      notes: payload.notes.trim().slice(0, 500),
      couponCode: appliedCouponCode,
      deliveryFee: 0,
      deliveryFeeConfirmed: false,
      reviewedDiscount: 0,
      priceReviewedByStaff: false,
      customerApprovedTotal: false,
      paymentMethod: 'الدفع عند الاستلام',
      status: 'طلب جديد',
      items,
      history: [
        {
          id: `h-${Date.now()}`,
          oldStatus: 'إنشاء الطلب',
          newStatus: 'طلب جديد',
          changedAt: nowIso,
          changedBy: payload.customerName.trim(),
          notes: 'تم إرسال الطلب بانتظار التواصل هاتفيًا من مندوب التوصيل لتأكيد التفاصيل وتكلفة التوصيل',
        },
      ],
      createdAt: nowIso,
      idempotencyKey: cleanIdemKey || payload.idempotencyKey,
      stockDeducted: false,
      requestCounted: false,
      trackingKey,
      actionAuthHash,
      customerActionCount: 0,
    };

    if (cleanIdemKey) {
      inFlightOrderKeysRef.current.add(cleanIdemKey);
    }
    inFlightOrderFingerprintsRef.current.add(orderFingerprint);
    try {
      const validationPlan = buildOrderValidationPlan(items);
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'orders', orderId),
        stripUndefined({
          ...newOrder,
          customerActionCount: undefined,
          serverCreatedAt: serverTimestamp(),
        })
      );
      batch.set(doc(db, 'order_tracking', trackingKey), buildTrackingPayload(newOrder));
      for (const chunk of validationPlan.chunks) {
        batch.set(doc(db, 'orders', orderId, 'item_chunks', chunk.id), stripUndefined({ items: chunk.items }));
      }
      for (const group of validationPlan.groups) {
        batch.set(doc(db, 'orders', orderId, 'item_groups', group.id), stripUndefined({ items: group.items }));
      }

      await Promise.race([
        batch.commit(),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('ORDER_SUBMIT_TIMEOUT')), 15000)
        ),
      ]);

      if (cleanIdemKey) {
        saveSubmittedIdemEntry({
          key: cleanIdemKey,
          fingerprint: orderFingerprint,
          order: newOrder,
          trackingSecret,
          savedAt: Date.now(),
        });
      }
      setCart([]);
      setTrackedOrdersCache((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
      saveOrderAccessLocal(orderNumber, phoneClean, trackingSecret);
      saveOrderStatusSnapshot(orderNumber, newOrder.status);
      return { ok: true, order: newOrder, trackingSecret };
    } catch (error) {
      console.warn('Order submit notice:', error);
      const code = (error as { code?: string })?.code ?? '';
      const rawMessage = error instanceof Error ? error.message : String(error);
      if (code === 'already-exists' || rawMessage.includes('already exists')) {
        const cached = cleanIdemKey
          ? loadSubmittedIdemEntries().find((x) => x.key === cleanIdemKey)
          : undefined;
        const resolved = cached?.order ?? newOrder;
        setCart([]);
        setTrackedOrdersCache((prev) => [resolved, ...prev.filter((o) => o.id !== resolved.id)]);
        return {
          ok: true,
          order: resolved,
          trackingSecret:
            cached?.trackingSecret ?? getSavedOrderSecret(resolved.orderNumber, phoneClean),
        };
      }
      if (rawMessage === 'ORDER_SUBMIT_TIMEOUT') {
        recordAppError({
          source: 'order',
          code: 'order_timeout',
          messageAr: 'انتهى وقت انتظار إرسال الطلب إلى قاعدة البيانات',
        });
        return {
          ok: false,
          error:
            'انتهى وقت انتظار الاتصال بقاعدة البيانات (15 ثانية). يرجى التأكد من اتصال الإنترنت والمحاولة مرة أخرى.',
        };
      }
      const classified = classifyFirebaseError(error);
      recordAppError({
        source: 'order',
        code: classified.code,
        messageAr: classified.messageAr,
        details: rawMessage,
      });
      if (classified.reason === 'quota_exceeded') {
        return { ok: false, error: classified.messageAr };
      }
      if (code === 'permission-denied' || rawMessage.includes('permission-denied')) {
        try {
          const checkProductIds = Array.from(new Set(items.map((it) => it.productId)));
          const [couponSnap, ...prodSnaps] = await Promise.all([
            appliedCouponCode ? getDoc(doc(db, 'coupons', appliedCouponCode)) : Promise.resolve(null),
            ...checkProductIds.map((pid) => getDoc(doc(db, 'products', pid))),
          ]);
          if (appliedCouponCode && (!couponSnap || !couponSnap.exists())) {
            return {
              ok: false,
              error: `كود الكوبون (${appliedCouponCode}) غير موجود حاليًا في قاعدة البيانات. يرجى إزالة الكوبون أو إعادة التحقق منه.`,
            };
          }
          const missingNames: string[] = [];
          prodSnaps.forEach((pSnap, idx) => {
            if (!pSnap.exists()) {
              const matched = items.find((it) => it.productId === checkProductIds[idx]);
              missingNames.push(matched?.productName ?? checkProductIds[idx]);
            }
          });
          if (missingNames.length > 0) {
            return {
              ok: false,
              error: `تعذر تسجيل الطلب لأن المنتجات التالية لم تعد موجودة بقاعدة البيانات: (${missingNames.slice(0, 3).join('، ')}). يرجى إزالتها من السلة ثم إعادة المحاولة.`,
            };
          }
          return {
            ok: false,
            error: `تم رفض عملية تسجيل الطلب من قواعد الأمان (${code || 'permission-denied'}) رغم سلامة جميع المنتجات (${checkProductIds.length} صنف${appliedCouponCode ? ' + الكوبون' : ''}). قد يكون هناك تعارض بين نسخة الواجهة ونسخة قواعد Firestore المنشورة على المشروع.`,
          };
        } catch (diagErr) {
          const diagMsg = diagErr instanceof Error ? diagErr.message : String(diagErr);
          const diagCode = (diagErr as { code?: string })?.code ?? 'diagnostic_failed';
          recordAppError({
            source: 'order',
            code: diagCode,
            messageAr: 'تعذر إتمام الفحص التشخيصي بعد رفض تسجيل الطلب',
            details: `${rawMessage} | diag: ${diagMsg}`,
          });
          return {
            ok: false,
            error: `تم رفض تسجيل الطلب من قواعد الأمان (${code || 'permission-denied'})، كما تعذر إكمال الفحص التشخيصي (${diagCode}). يرجى التحقق من نشر أحدث قواعد Firestore والواجهة على المشروع.`,
          };
        }
      }
      if (code === 'unavailable' || rawMessage.toLowerCase().includes('offline')) {
        return {
          ok: false,
          error: 'أنت غير متصل بالإنترنت حاليًا، يرجى التحقق من الشبكة والمحاولة مرة أخرى.',
        };
      }
      return {
        ok: false,
        error: 'حدث خطأ غير متوقع أثناء إرسال الطلب. لم يتم خصم أي مبلغ، يرجى المحاولة مرة أخرى.',
      };
    } finally {
      if (cleanIdemKey) {
        inFlightOrderKeysRef.current.delete(cleanIdemKey);
      }
      inFlightOrderFingerprintsRef.current.delete(orderFingerprint);
      try {
        const lockRaw = localStorage.getItem(ORDER_SUBMIT_LOCK_KEY);
        if (lockRaw) {
          const parsed = JSON.parse(lockRaw) as { key?: string };
          if (parsed.key === lockOwnerKey) {
            localStorage.removeItem(ORDER_SUBMIT_LOCK_KEY);
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
  };

  // ==================== Order & Return Tracking (Cross-Device) ====================

  const fetchOrderTracking = async (
    orderNumber: string,
    phone: string,
    customerSecret?: string
  ): Promise<Order | null> => {
    const numClean = orderNumber.trim().toUpperCase();
    const phoneClean = phone.replace(/[^0-9]/g, '');
    if (!numClean || !phoneClean) return null;

    const cleanSecret = normalizeTrackingSecret(
      customerSecret || getSavedOrderSecret(numClean, phoneClean) || ''
    );
    const staffMatched =
      currentStaff &&
      (currentStaff.role === 'owner' || currentStaff.permissions.manageOrders)
        ? orders.find(
            (o) =>
              o.orderNumber.toUpperCase() === numClean &&
              o.customerPhone.replace(/[^0-9]/g, '') === phoneClean
          )
        : undefined;

    const candidateKeys: string[] = [];
    if (cleanSecret.length >= 8) {
      const secretKey = await deriveOrderTrackingKey(numClean, phoneClean, cleanSecret);
      candidateKeys.push(secretKey);
    }
    const keylessKey = await deriveKeylessOrderTrackingKey(numClean, phoneClean);
    if (!candidateKeys.includes(keylessKey)) {
      candidateKeys.push(keylessKey);
    }
    if (staffMatched?.trackingKey && !candidateKeys.includes(staffMatched.trackingKey)) {
      candidateKeys.push(staffMatched.trackingKey);
    }

    try {
      let matchedSnap: { id: string; data: Record<string, unknown> } | null = null;
      for (const candidateKey of candidateKeys) {
        const snap = await getDoc(doc(db, 'order_tracking', candidateKey));
        if (snap.exists()) {
          matchedSnap = { id: candidateKey, data: snap.data() as Record<string, unknown> };
          break;
        }
      }
      if (!matchedSnap) return staffMatched ?? null;
      const t = matchedSnap.data;
      const trackingKey = matchedSnap.id;
      const mapped: Order = {
        id: String(t.orderId),
        orderNumber: String(t.orderNumber),
        customerName: String(t.customerName),
        customerPhone: phoneClean,
        zoneId: staffMatched?.zoneId,
        zoneName: staffMatched?.zoneName,
        addressType: t.addressType as AddressPlaceType | undefined,
        detailedAddress: String(t.detailedAddress),
        landmark: String(t.landmark || ''),
        locationUrl: t.locationUrl ? String(t.locationUrl) : undefined,
        notes: String(t.notes || ''),
        couponCode: t.couponCode ? String(t.couponCode) : undefined,
        deliveryFee: 0,
        deliveryFeeConfirmed: false,
        reviewedDiscount: Number(t.reviewedDiscount || 0),
        reviewedTotal: t.reviewedTotal !== undefined ? Number(t.reviewedTotal) : undefined,
        priceReviewedByStaff: Boolean(t.priceReviewedByStaff),
        customerApprovedTotal: Boolean(t.customerApprovedTotal),
        paymentMethod: 'الدفع عند الاستلام',
        status: t.status as OrderStatus,
        cancellationReason: t.cancellationReason ? String(t.cancellationReason) : undefined,
        items: (t.items as OrderItem[]) || [],
        history: (t.history as Order['history']) || [],
        createdAt: String(t.createdAt),
        trackingKey: t.trackingKey ? String(t.trackingKey) : trackingKey,
        actionAuthHash: t.actionAuthHash ? String(t.actionAuthHash) : undefined,
        customerActionCount:
          typeof t.customerActionCount === 'number' ? t.customerActionCount : 0,
        lastCustomerActionId: t.lastCustomerActionId
          ? String(t.lastCustomerActionId)
          : undefined,
      };
      setTrackedOrdersCache((prev) => [mapped, ...prev.filter((o) => o.id !== mapped.id)]);
      saveOrderAccessLocal(
        mapped.orderNumber,
        phoneClean,
        trackingKey === keylessKey ? undefined : cleanSecret || undefined
      );
      saveOrderStatusSnapshot(mapped.orderNumber, mapped.status);
      return mapped;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') {
        return null;
      }
      console.warn('fetchOrderTracking error:', error);
      return staffMatched ?? null;
    }
  };

  const fetchOrdersByPhone = async (phone: string): Promise<Order[]> => {
    const phoneClean = phone.replace(/[^0-9]/g, '');
    if (!/^01[0125][0-9]{8}$/.test(phoneClean)) return [];
    const localSaved = loadLocalArray<SavedOrderAccess>(MY_ORDERS_STORAGE_KEY).filter(
      (entry) =>
        typeof entry?.orderNumber === 'string' &&
        typeof entry?.phone === 'string' &&
        entry.phone.replace(/[^0-9]/g, '') === phoneClean
    );

    const secretByOrderNum = new Map<string, string | undefined>();
    for (const entry of localSaved) {
      const ordNum = entry.orderNumber.trim().toUpperCase();
      if (!secretByOrderNum.has(ordNum) || entry.trackingSecret) {
        secretByOrderNum.set(ordNum, entry.trackingSecret);
      }
    }

    const canReadStaffIndex = Boolean(
      currentStaff &&
        (currentStaff.role === 'owner' ||
          currentStaff.permissions.manageOrders ||
          currentStaff.permissions.viewReports ||
          currentStaff.permissions.manageDelivery)
    );
    let staffIndexedNums: string[] = [];
    if (canReadStaffIndex) {
      try {
        const histSnap = await getDoc(doc(db, 'phone_order_histories', phoneClean));
        if (histSnap.exists()) {
          staffIndexedNums = (
            (histSnap.data() as { orderNumbers?: string[] }).orderNumbers ?? []
          ).map((n) => n.trim().toUpperCase());
        }
      } catch {
        // Ignore staff index fallback error
      }
    }

    const orderNumbers = Array.from(
      new Set([...secretByOrderNum.keys(), ...staffIndexedNums])
    ).slice(0, 20);
    if (orderNumbers.length === 0) return [];
    try {
      const results = await Promise.all(
        orderNumbers.map((ordNum) =>
          fetchOrderTracking(ordNum, phoneClean, secretByOrderNum.get(ordNum))
        )
      );
      return results.filter((x): x is Order => x !== null);
    } catch {
      return [];
    }
  };

  const hasSavedOrderSecret = (orderNumber: string, phone: string): boolean => {
    return Boolean(getSavedOrderSecret(orderNumber, phone));
  };

  const trackOrderPrivate = (orderNumber: string, phone: string) => {
    const numClean = orderNumber.trim().toUpperCase();
    const phoneClean = phone.replace(/[^0-9]/g, '');
    const pool = [...orders, ...trackedOrdersCache];
    return (
      pool.find(
        (o) =>
          o.orderNumber.toUpperCase() === numClean &&
          o.customerPhone.replace(/[^0-9]/g, '') === phoneClean
      ) ?? null
    );
  };

  const getOrdersByPhone = (phone: string) => {
    const phoneClean = phone.replace(/[^0-9]/g, '');
    if (!phoneClean) return [];
    const map = new Map<string, Order>();
    for (const o of [...orders, ...trackedOrdersCache]) {
      if (o.customerPhone.replace(/[^0-9]/g, '') === phoneClean) {
        map.set(o.id, o);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  };

  const customerEditOrder = async (
    orderId: string,
    phone: string,
    updates: {
      detailedAddress: string;
      landmark: string;
      notes: string;
      items: Array<{ productId: string; quantity: number; selectedSize?: string }>;
    },
    customerSecret?: string
  ) => {
    if (!settings.allowCustomerOrderEdit) {
      return { ok: false, error: 'خاصية تعديل الطلبات غير مفعلة حاليًا من إدارة المعرض' };
    }
    const phoneClean = phone.replace(/[^0-9]/g, '');
    const order = [...orders, ...trackedOrdersCache].find(
      (o) => o.id === orderId && o.customerPhone.replace(/[^0-9]/g, '') === phoneClean
    );
    if (!order) return { ok: false, error: 'لم يتم العثور على الطلب' };
    if (order.status !== 'طلب جديد' && order.status !== 'تم التأكيد') {
      return { ok: false, error: 'لا يمكن تعديل الطلب بعد بدء مرحلة التجهيز' };
    }
    const rawSecret = normalizeTrackingSecret(
      customerSecret || getSavedOrderSecret(order.orderNumber, phoneClean) || ''
    );
    const keylessKey = await deriveKeylessOrderTrackingKey(order.orderNumber, phoneClean);
    const isLegacyKeyless = order.trackingKey === keylessKey;
    if (!isLegacyKeyless && rawSecret.length < 8) {
      return {
        ok: false,
        error: 'يلزم إدخال كود التتبع السري الخاص بالطلب لتأكيد الملكية وتعديله.',
      };
    }
    const expectedKey = isLegacyKeyless
      ? keylessKey
      : await deriveOrderTrackingKey(order.orderNumber, phoneClean, rawSecret);
    if (order.trackingKey && order.trackingKey !== expectedKey) {
      return { ok: false, error: 'كود التتبع السري المدخل غير صحيح لهذا الطلب.' };
    }
    const effectiveSecret = isLegacyKeyless ? KEYLESS_TRACKING_SEED : rawSecret;

    const validUpdates = updates.items
      .filter((i) => i.quantity > 0)
      .map((i) => ({
        productId: i.productId,
        selectedSize: i.selectedSize?.trim() || undefined,
        quantity: Math.max(1, Math.min(500, Math.floor(i.quantity))),
      }));
    if (validUpdates.length === 0) {
      return { ok: false, error: 'يجب الإبقاء على منتج واحد على الأقل، أو إلغاء الطلب بالكامل.' };
    }

    const nextItems: OrderItem[] = order.items
      .map((oldItem) => {
        const updated = validUpdates.find((u) =>
          u.selectedSize !== undefined
            ? matchesOrderItemTarget(oldItem, u.productId, u.selectedSize)
            : matchesOrderItemTarget(oldItem, u.productId)
        );
        return updated ? { ...oldItem, quantity: updated.quantity } : null;
      })
      .filter((x): x is OrderItem => x !== null);
    if (nextItems.length === 0) {
      return { ok: false, error: 'يجب الإبقاء على صنف واحد على الأقل من أصناف الطلب.' };
    }

    const actionId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextActionCount = (order.customerActionCount ?? 0) + 1;
    const trackingKey =
      order.trackingKey || (await deriveOrderTrackingKey(order.orderNumber, phoneClean, effectiveSecret));
    const actionProof = await deriveOrderActionProof(
      order.orderNumber,
      phoneClean,
      effectiveSecret,
      nextActionCount
    );
    const updatedOrder: Order = {
      ...order,
      detailedAddress: updates.detailedAddress.trim() || order.detailedAddress,
      landmark: updates.landmark.trim() || order.landmark,
      notes: updates.notes.trim(),
      items: nextItems,
      trackingKey,
      actionAuthHash: actionProof,
      customerActionCount: nextActionCount,
      lastCustomerActionId: actionId,
      history: [
        ...order.history,
        {
          id: `h-${Date.now()}`,
          oldStatus: order.status,
          newStatus: order.status,
          changedAt: new Date().toISOString(),
          changedBy: order.customerName,
          notes: 'تعديل بيانات أو كميات الطلب من قبل العميل قبل بدء التجهيز',
        },
      ],
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'order_tracking', trackingKey), {
        detailedAddress: updatedOrder.detailedAddress,
        landmark: updatedOrder.landmark || '',
        notes: updatedOrder.notes || '',
        items: updatedOrder.items,
        history: updatedOrder.history,
        actionAuthHash: updatedOrder.actionAuthHash,
        customerActionCount: updatedOrder.customerActionCount ?? nextActionCount,
        lastCustomerActionId: updatedOrder.lastCustomerActionId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'order_customer_actions', actionId), {
        id: actionId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerPhone: phoneClean,
        trackingKey,
        actionProof,
        actionType: 'edit',
        payload: { modified: true },
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      saveOrderAccessLocal(
        order.orderNumber,
        phoneClean,
        effectiveSecret === KEYLESS_TRACKING_SEED ? undefined : effectiveSecret
      );
      setTrackedOrdersCache((prev) => prev.map((o) => (o.id === order.id ? updatedOrder : o)));
      return { ok: true };
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') {
        return {
          ok: false,
          error:
            'يرجى الانتظار 15 ثانية قبل إرسال تعديل جديد، أو تأكد من أن الطلب لم يدخل مرحلة التجهيز.',
        };
      }
      return { ok: false, error: 'تعذر حفظ تعديل الطلب حاليًا، يرجى المحاولة لاحقًا.' };
    }
  };

  const customerCancelOrder = async (
    orderId: string,
    phone: string,
    reason: string,
    customerSecret?: string
  ) => {
    if (!settings.allowCustomerOrderCancel) {
      return { ok: false, error: 'خاصية إلغاء الطلبات غير مفعلة حاليًا، يرجى التواصل عبر واتساب' };
    }
    const phoneClean = phone.replace(/[^0-9]/g, '');
    const order = [...orders, ...trackedOrdersCache].find(
      (o) => o.id === orderId && o.customerPhone.replace(/[^0-9]/g, '') === phoneClean
    );
    if (!order) return { ok: false, error: 'لم يتم العثور على الطلب' };
    if (order.status !== 'طلب جديد' && order.status !== 'تم التأكيد') {
      return { ok: false, error: 'لا يمكن إلغاء الطلب بعد بدء مرحلة التجهيز' };
    }
    const rawSecret = normalizeTrackingSecret(
      customerSecret || getSavedOrderSecret(order.orderNumber, phoneClean) || ''
    );
    const keylessKey = await deriveKeylessOrderTrackingKey(order.orderNumber, phoneClean);
    const isLegacyKeyless = order.trackingKey === keylessKey;
    if (!isLegacyKeyless && rawSecret.length < 8) {
      return {
        ok: false,
        error: 'يلزم إدخال كود التتبع السري الخاص بالطلب لتأكيد الملكية وإلغائه.',
      };
    }
    const expectedKey = isLegacyKeyless
      ? keylessKey
      : await deriveOrderTrackingKey(order.orderNumber, phoneClean, rawSecret);
    if (order.trackingKey && order.trackingKey !== expectedKey) {
      return { ok: false, error: 'كود التتبع السري المدخل غير صحيح لهذا الطلب.' };
    }
    const effectiveSecret = isLegacyKeyless ? KEYLESS_TRACKING_SEED : rawSecret;

    const cleanReason = reason.trim() || 'إلغاء من قبل العميل';
    const actionId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextActionCount = (order.customerActionCount ?? 0) + 1;
    const trackingKey =
      order.trackingKey || (await deriveOrderTrackingKey(order.orderNumber, phoneClean, effectiveSecret));
    const actionProof = await deriveOrderActionProof(
      order.orderNumber,
      phoneClean,
      effectiveSecret,
      nextActionCount
    );
    const updatedOrder: Order = {
      ...order,
      status: 'ملغي',
      cancellationReason: cleanReason,
      trackingKey,
      actionAuthHash: actionProof,
      customerActionCount: nextActionCount,
      lastCustomerActionId: actionId,
      history: [
        ...order.history,
        {
          id: `h-${Date.now()}`,
          oldStatus: order.status,
          newStatus: 'ملغي',
          changedAt: new Date().toISOString(),
          changedBy: order.customerName,
          notes: `سبب الإلغاء: ${cleanReason}`,
        },
      ],
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'order_tracking', trackingKey), {
        status: 'ملغي',
        cancellationReason: cleanReason,
        history: updatedOrder.history,
        actionAuthHash: updatedOrder.actionAuthHash,
        customerActionCount: updatedOrder.customerActionCount ?? nextActionCount,
        lastCustomerActionId: updatedOrder.lastCustomerActionId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'order_customer_actions', actionId), {
        id: actionId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerPhone: phoneClean,
        trackingKey,
        actionProof,
        actionType: 'cancel',
        payload: { reason: cleanReason },
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      saveOrderAccessLocal(
        order.orderNumber,
        phoneClean,
        effectiveSecret === KEYLESS_TRACKING_SEED ? undefined : effectiveSecret
      );
      setTrackedOrdersCache((prev) => prev.map((o) => (o.id === order.id ? updatedOrder : o)));
      return { ok: true };
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') {
        return {
          ok: false,
          error:
            'يرجى الانتظار 15 ثانية قبل إرسال إجراء جديد، أو تواصل عبر واتساب لإلغاء الطلب.',
        };
      }
      return { ok: false, error: 'تعذر إلغاء الطلب حاليًا، يرجى المحاولة لاحقًا.' };
    }
  };

  const customerRespondSubstitute = async (
    orderId: string,
    productId: string,
    decision: 'accepted' | 'rejected',
    customerSecret?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const order = [...orders, ...trackedOrdersCache].find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'لم يتم العثور على الطلب' };
    const phoneClean = order.customerPhone.replace(/[^0-9]/g, '');
    const rawSecret = normalizeTrackingSecret(
      customerSecret || getSavedOrderSecret(order.orderNumber, phoneClean) || ''
    );
    const keylessKey = await deriveKeylessOrderTrackingKey(order.orderNumber, phoneClean);
    const isLegacyKeyless = order.trackingKey === keylessKey;
    if (!isLegacyKeyless && rawSecret.length < 8) {
      return {
        ok: false,
        error: 'يلزم إدخال كود التتبع السري الخاص بالطلب لتأكيد الرد على البديل.',
      };
    }
    const expectedKey = isLegacyKeyless
      ? keylessKey
      : await deriveOrderTrackingKey(order.orderNumber, phoneClean, rawSecret);
    if (order.trackingKey && order.trackingKey !== expectedKey) {
      return { ok: false, error: 'كود التتبع السري المدخل غير صحيح لهذا الطلب.' };
    }
    const effectiveSecret = isLegacyKeyless ? KEYLESS_TRACKING_SEED : rawSecret;

    const targetItem = order.items.find((it) => matchesOrderItemTarget(it, productId));
    const subName = targetItem?.substitute?.productName ?? '';
    const actionId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nextActionCount = (order.customerActionCount ?? 0) + 1;
    const trackingKey =
      order.trackingKey || (await deriveOrderTrackingKey(order.orderNumber, phoneClean, effectiveSecret));
    const actionProof = await deriveOrderActionProof(
      order.orderNumber,
      phoneClean,
      effectiveSecret,
      nextActionCount
    );
    const updatedOrder: Order = {
      ...order,
      trackingKey,
      actionAuthHash: actionProof,
      customerActionCount: nextActionCount,
      lastCustomerActionId: actionId,
      items: order.items.map((it) =>
        matchesOrderItemTarget(it, productId) && it.substitute
          ? { ...it, substitute: { ...it.substitute, status: decision } }
          : it
      ),
      history: [
        ...order.history,
        {
          id: `h-${Date.now()}`,
          oldStatus: order.status,
          newStatus: order.status,
          changedAt: new Date().toISOString(),
          changedBy: order.customerName,
          notes:
            decision === 'accepted'
              ? `وافق العميل على المنتج البديل: ${subName}`
              : `رفض العميل المنتج البديل المقترح: ${subName}`,
        },
      ],
    };

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'order_tracking', trackingKey), {
        items: updatedOrder.items,
        history: updatedOrder.history,
        actionAuthHash: updatedOrder.actionAuthHash,
        customerActionCount: updatedOrder.customerActionCount ?? nextActionCount,
        lastCustomerActionId: updatedOrder.lastCustomerActionId,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'order_customer_actions', actionId), {
        id: actionId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerPhone: phoneClean,
        trackingKey,
        actionProof,
        actionType: 'substitute_response',
        payload: { productId, decision },
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      saveOrderAccessLocal(
        order.orderNumber,
        phoneClean,
        effectiveSecret === KEYLESS_TRACKING_SEED ? undefined : effectiveSecret
      );
      setTrackedOrdersCache((prev) => prev.map((o) => (o.id === order.id ? updatedOrder : o)));
      return { ok: true };
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') {
        return {
          ok: false,
          error:
            'يرجى الانتظار 15 ثانية قبل إرسال إجراء جديد، أو حاول مجددًا بعد لحظات.',
        };
      }
      return { ok: false, error: 'تعذر تسجيل ردك على البديل حاليًا.' };
    }
  };

  // ==================== Reviews, Complaints & Returns ====================

  const submitProductReview = (payload: {
    productId: string;
    customerName: string;
    rating: number;
    comment: string;
  }) => {
    const prod = products.find((p) => p.id === payload.productId);
    const cleanName = payload.customerName.trim().slice(0, 100);
    const cleanComment = payload.comment.trim().slice(0, 600);
    if (!prod || cleanName.length < 2 || cleanComment.length < 2) return;
    const dedupKey = `rev|${prod.id}|${cleanName.toLowerCase()}|${cleanComment.toLowerCase()}`;
    if (inFlightMiscKeysRef.current.has(dedupKey)) return;
    inFlightMiscKeysRef.current.add(dedupKey);
    const reviewId = `rev-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    const review = stripUndefined({
      id: reviewId,
      productId: prod.id,
      productName: prod.name.slice(0, 160),
      customerName: cleanName,
      rating: Math.max(1, Math.min(5, Math.round(payload.rating))),
      comment: cleanComment,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
      serverCreatedAt: serverTimestamp(),
    });
    void setDoc(doc(db, 'reviews', reviewId), review)
      .catch((err) => {
        const classified = classifyFirebaseError(err);
        console.warn('submitProductReview failed:', err);
        recordAppError({
          source: 'firestore',
          code: classified.code,
          messageAr: 'تعذر حفظ تقييم المنتج (قد يكون الاتصال منقطعًا)',
          details: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        window.setTimeout(() => inFlightMiscKeysRef.current.delete(dedupKey), 3000);
      });
  };

  const submitComplaint = (payload: {
    type: 'شكوى' | 'مقترح';
    customerName: string;
    customerPhone: string;
    orderNumber?: string;
    message: string;
  }) => {
    const cleanName = payload.customerName.trim().slice(0, 120);
    const cleanPhone = normalizePhoneDigits(payload.customerPhone, true);
    const cleanMessage = payload.message.trim().slice(0, 1000);
    if (cleanName.length < 2 || cleanPhone.length < 8 || cleanMessage.length < 3) return;
    const dedupKey = `comp|${payload.type}|${cleanPhone}|${cleanMessage.toLowerCase()}`;
    if (inFlightMiscKeysRef.current.has(dedupKey)) return;
    inFlightMiscKeysRef.current.add(dedupKey);
    const id = `comp-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    const entry = stripUndefined({
      id,
      type: payload.type,
      customerName: cleanName,
      customerPhone: cleanPhone,
      orderNumber: payload.orderNumber?.trim().slice(0, 60) || undefined,
      message: cleanMessage,
      status: 'جديد' as const,
      createdAt: new Date().toISOString(),
      serverCreatedAt: serverTimestamp(),
    });
    void setDoc(doc(db, 'complaints', id), entry)
      .catch((err) => {
        const classified = classifyFirebaseError(err);
        console.warn('submitComplaint failed:', err);
        recordAppError({
          source: 'firestore',
          code: classified.code,
          messageAr: 'تعذر حفظ الشكوى أو المقترح في قاعدة البيانات',
          details: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        window.setTimeout(() => inFlightMiscKeysRef.current.delete(dedupKey), 3000);
      });
  };

  const submitReturnRequest = (payload: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    productName: string;
    returnedItems?: ReturnedProductEntry[];
    requestType: 'استبدال' | 'استرجاع';
    reason: string;
  }) => {
    const cleanItems: ReturnedProductEntry[] =
      payload.returnedItems && payload.returnedItems.length > 0
        ? payload.returnedItems
        : [
            {
              productName: payload.productName.trim(),
              quantity: 1,
              condition: 'سليم بغلافه',
              restocked: false,
            },
          ];
    const summaryProductName =
      payload.productName.trim() ||
      cleanItems.map((it) => `${it.productName} (×${it.quantity})`).join('، ');

    const codeNum = `${String(Date.now()).slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
    const phoneClean = normalizePhoneDigits(payload.customerPhone);
    const id = `ret-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    const entry: ReturnRequest = {
      id,
      returnCode: `RET-${codeNum}`,
      orderNumber: payload.orderNumber.trim().toUpperCase().slice(0, 60),
      customerName: payload.customerName.trim().slice(0, 120),
      customerPhone: phoneClean,
      productName: summaryProductName.slice(0, 300),
      returnedItems: cleanItems,
      requestType: payload.requestType,
      reason: payload.reason.trim().slice(0, 600),
      status: 'جديد',
      createdAt: new Date().toISOString(),
    };

    const trackingKey = `${entry.returnCode}_${phoneClean}`;
    void (async () => {
      try {
        const batch = writeBatch(db);
        batch.set(
          doc(db, 'return_requests', id),
          stripUndefined({ ...entry, serverCreatedAt: serverTimestamp() })
        );
        batch.set(doc(db, 'return_tracking', trackingKey), buildReturnTrackingPayload(entry));
        await batch.commit();
      } catch (err) {
        const classified = classifyFirebaseError(err);
        console.warn('submitReturnRequest failed:', err);
        recordAppError({
          source: 'firestore',
          code: classified.code,
          messageAr: 'تعذر حفظ طلب الاستبدال أو الاسترجاع في قاعدة البيانات',
          details: err instanceof Error ? err.message : String(err),
        });
      }
    })();

    setTrackedReturnsCache((prev) => [entry, ...prev]);
    return entry;
  };

  const fetchReturnTracking = async (codeOrOrder: string, phone: string): Promise<ReturnRequest[]> => {
    const q = codeOrOrder.trim().toUpperCase();
    const ph = normalizePhoneDigits(phone);
    if (!q || !ph) return [];
    const key = `${q}_${ph}`;
    try {
      const snap = await getDoc(doc(db, 'return_tracking', key));
      if (!snap.exists()) return [];
      const data = snap.data() as Record<string, unknown>;
      const mapped: ReturnRequest = {
        id: String(data.returnId),
        returnCode: String(data.returnCode),
        orderNumber: String(data.orderNumber),
        customerName: '',
        customerPhone: ph,
        productName: '',
        returnedItems: (data.returnedItems as ReturnedProductEntry[]) || [],
        requestType: data.requestType as 'استبدال' | 'استرجاع',
        reason: String(data.reason),
        status: data.status as ReturnRequestStatus,
        assignedStaffName: data.assignedStaffName ? String(data.assignedStaffName) : undefined,
        adminNote: data.adminNote ? String(data.adminNote) : undefined,
        createdAt: String(data.createdAt),
        updatedAt: data.updatedAt ? String(data.updatedAt) : undefined,
      };
      setTrackedReturnsCache((prev) => [mapped, ...prev.filter((r) => r.id !== mapped.id)]);
      return [mapped];
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `return_tracking/${key}`);
    }
  };

  const trackReturnRequests = (codeOrOrder: string, phone: string) => {
    const q = codeOrOrder.trim().toUpperCase();
    const ph = phone.replace(/[^0-9]/g, '');
    if (!ph) return [];
    const pool = [...returnRequests, ...trackedReturnsCache];
    const seen = new Map<string, ReturnRequest>();
    for (const r of pool) {
      const rPhone = r.customerPhone.replace(/[^0-9]/g, '');
      if (rPhone !== ph) continue;
      if (!q || r.returnCode.toUpperCase() === q || r.orderNumber.toUpperCase() === q) {
        seen.set(r.id, r);
      }
    }
    return Array.from(seen.values());
  };

  // ==================== Admin Actions (Cloud Synced) ====================

  const updateOrderByStaff = async (
    orderId: string,
    updates: {
      newStatus: OrderStatus;
      notes: string;
      reviewedDiscount?: number;
      reviewedTotal?: number;
      priceReviewedByStaff?: boolean;
      customerApprovedTotal?: boolean;
      cancellationReason?: string;
      items?: OrderItem[];
      deliveryFee?: number;
      deliveryFeeConfirmed?: boolean;
    }
  ): Promise<{ ok: boolean; error?: string; computedTotal?: number; confirmedFee?: number }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يرجى تسجيل الدخول أولاً' };
    if (actor.role !== 'owner' && !actor.permissions.manageOrders) {
      return { ok: false, error: 'ليس لديك صلاحية تعديل الطلبات' };
    }
    if (updates.newStatus === 'ملغي' && actor.role !== 'owner' && !actor.permissions.cancelOrders) {
      return { ok: false, error: 'ليس لديك صلاحية إلغاء الطلبات' };
    }

    const ordRef = doc(db, 'orders', orderId);
    const CONFIRMED_STATUSES: OrderStatus[] = [
      'تم التأكيد',
      'جاري التجهيز',
      'خرج للتوصيل',
      'تم التسليم',
    ];

    try {
      let oldStatusLabel: OrderStatus = updates.newStatus;
      let orderNumberLabel = orderId;
      let txComputedTotal: number | undefined;
      let txConfirmedFee: number | undefined;

      await runTransaction(db, async (tx) => {
        const freshSnap = await tx.get(ordRef);
        if (!freshSnap.exists()) {
          throw new Error('ORDER_NOT_FOUND');
        }
        const freshData = freshSnap.data() as Order & { serverCreatedAt?: unknown };
        oldStatusLabel = freshData.status;
        orderNumberLabel = freshData.orderNumber;

        const rawItems =
          updates.items !== undefined
            ? updates.items.filter((i) => i.quantity > 0)
            : freshData.items;
        const nextDeliveryFeeConfirmed =
          updates.deliveryFeeConfirmed !== undefined
            ? updates.deliveryFeeConfirmed
            : isOrderDeliveryFeeConfirmed(freshData);
        const nextDeliveryFee =
          updates.deliveryFee !== undefined
            ? Math.max(0, Number(updates.deliveryFee) || 0)
            : freshData.deliveryFee !== undefined
            ? Math.max(0, Number(freshData.deliveryFee) || 0)
            : 0;
        const nextDiscount = sanitizeOrderDiscount(
          updates.reviewedDiscount !== undefined
            ? updates.reviewedDiscount
            : freshData.reviewedDiscount
        );

        const oldQtyByProd = new Map<string, number>();
        for (const it of freshData.items) {
          oldQtyByProd.set(it.productId, (oldQtyByProd.get(it.productId) ?? 0) + it.quantity);
        }
        const qtyByProd = new Map<string, number>();
        for (const it of rawItems) {
          qtyByProd.set(it.productId, (qtyByProd.get(it.productId) ?? 0) + it.quantity);
        }

        const wasDeducted = freshData.stockDeducted === true;
        const wasCounted = freshData.requestCounted === true;
        const shouldDeductNow = !wasDeducted && CONFIRMED_STATUSES.includes(updates.newStatus);
        const shouldRestoreNow = wasDeducted && updates.newStatus === 'ملغي';
        const shouldAdjustDeltaNow =
          wasDeducted && updates.newStatus !== 'ملغي' && updates.items !== undefined;
        const shouldCountRequestNow = !wasCounted && updates.newStatus !== 'ملغي';
        const needsCatalogPrices =
          !freshData.priceReviewedByStaff || rawItems.some((it) => it.internalUnitPrice <= 0);

        const allProdIds = Array.from(new Set([...oldQtyByProd.keys(), ...qtyByProd.keys()]));

        // Read all referenced product documents, private pricing, and order_tracking BEFORE performing any writes
        const prodSnaps = new Map<string, Product>();
        const privatePriceSnaps = new Map<string, number>();
        const shouldReadProducts =
          shouldDeductNow ||
          shouldRestoreNow ||
          shouldAdjustDeltaNow ||
          shouldCountRequestNow ||
          needsCatalogPrices;
        const trackingKey =
          freshData.trackingKey ||
          `${freshData.orderNumber.toUpperCase()}_${freshData.customerPhone.replace(/[^0-9]/g, '')}`;
        const trackingRef = doc(db, 'order_tracking', trackingKey);
        const [trackingSnap, prodDocSnaps, priceDocSnaps] = await Promise.all([
          tx.get(trackingRef),
          shouldReadProducts
            ? Promise.all(allProdIds.map((pid) => tx.get(doc(db, 'products', pid))))
            : Promise.resolve([]),
          needsCatalogPrices
            ? Promise.all(
                allProdIds.map((pid) => tx.get(doc(db, 'product_pricing', pid)).catch(() => null))
              )
            : Promise.resolve([]),
        ]);
        prodDocSnaps.forEach((pSnap, idx) => {
          if (pSnap.exists()) {
            prodSnaps.set(allProdIds[idx], pSnap.data() as Product);
          }
        });
        priceDocSnaps.forEach((prSnap, idx) => {
          if (prSnap && prSnap.exists()) {
            const pData = prSnap.data() as Partial<ProductPriceEntry>;
            if (typeof pData.internalPrice === 'number' && Number.isFinite(pData.internalPrice)) {
              privatePriceSnaps.set(allProdIds[idx], pData.internalPrice);
            }
          }
        });
        const liveTracking = trackingSnap.exists()
          ? (trackingSnap.data() as Partial<Order>)
          : undefined;

        const cleanItems: OrderItem[] = rawItems.map((it) => {
          const catalogProd = prodSnaps.get(it.productId);
          const authoritativePrice =
            privatePriceSnaps.get(it.productId) ??
            (catalogProd && catalogProd.internalPrice > 0 ? catalogProd.internalPrice : undefined);
          const preferCatalog = !freshData.priceReviewedByStaff && updates.items === undefined;
          const resolvedUnitPrice = preferCatalog
            ? authoritativePrice ?? catalogProd?.internalPrice ?? it.internalUnitPrice
            : it.internalUnitPrice > 0
            ? it.internalUnitPrice
            : authoritativePrice ?? catalogProd?.internalPrice ?? it.internalUnitPrice;
          return {
            ...it,
            quantity: Math.max(1, Math.min(500, Math.floor(it.quantity))),
            internalUnitPrice: Math.max(0, Number(resolvedUnitPrice) || 0),
          };
        });
        const totals = calculateOrderTotals({
          items: cleanItems,
          discount: nextDiscount,
          deliveryFee: nextDeliveryFee,
          deliveryFeeConfirmed: nextDeliveryFeeConfirmed,
        });
        // Always ignore any client-supplied updates.reviewedTotal; transaction math is authoritative.
        const nextReviewedTotal = totals.reviewedTotal;
        txComputedTotal = totals.reviewedTotal;
        txConfirmedFee = nextDeliveryFeeConfirmed ? totals.safeDeliveryFee : undefined;

        const nextStockDeducted = shouldDeductNow
          ? true
          : shouldRestoreNow
          ? false
          : freshData.stockDeducted ?? false;
        const nextRequestCounted = shouldCountRequestNow
          ? true
          : freshData.requestCounted ?? false;

        const safeNotes = (updates.notes.trim() || 'تحديث حالة الطلب من لوحة الإدارة').slice(0, 400);
        const safeChangedBy = (actor.name || 'موظف').slice(0, 120);
        const safeCancelReason =
          updates.cancellationReason !== undefined
            ? updates.cancellationReason.trim().slice(0, 300)
            : freshData.cancellationReason;
        const nextHistory = [
          ...freshData.history,
          {
            id: `h-${Date.now()}`,
            oldStatus: freshData.status,
            newStatus: updates.newStatus,
            changedAt: new Date().toISOString(),
            changedBy: safeChangedBy,
            notes: safeNotes,
          },
        ].slice(-50);

        const updatedOrder: Order = {
          ...freshData,
          items: cleanItems,
          deliveryFee: totals.safeDeliveryFee,
          deliveryFeeConfirmed: nextDeliveryFeeConfirmed,
          status: updates.newStatus,
          reviewedDiscount: totals.safeDiscount,
          reviewedTotal: nextReviewedTotal,
          priceReviewedByStaff: updates.priceReviewedByStaff ?? freshData.priceReviewedByStaff,
          customerApprovedTotal:
            updates.customerApprovedTotal ?? freshData.customerApprovedTotal,
          cancellationReason: safeCancelReason,
          stockDeducted: nextStockDeducted,
          requestCounted: nextRequestCounted,
          history: nextHistory,
        };

        // Apply atomic product inventory / requestCount updates (only allowed keys)
        for (const pid of allProdIds) {
          const pData = prodSnaps.get(pid);
          if (!pData) continue;
          const oldOrderedQty = oldQtyByProd.get(pid) ?? 0;
          const newOrderedQty = qtyByProd.get(pid) ?? 0;

          let nextQty = pData.stockQty;
          let nextAvail = pData.availability;
          let nextReqCount = pData.requestCount || 0;

          if (shouldDeductNow) {
            nextQty = Math.max(0, pData.stockQty - newOrderedQty);
            nextAvail = computeProductAvailability(nextQty, pData.lowStockThreshold);
          } else if (shouldRestoreNow) {
            nextQty = pData.stockQty + oldOrderedQty;
            nextAvail = computeProductAvailability(nextQty, pData.lowStockThreshold);
          } else if (shouldAdjustDeltaNow) {
            const delta = oldOrderedQty - newOrderedQty;
            if (delta !== 0) {
              nextQty = Math.max(0, pData.stockQty + delta);
              nextAvail = computeProductAvailability(nextQty, pData.lowStockThreshold);
            }
          }

          if (shouldCountRequestNow && newOrderedQty > 0) {
            nextReqCount += 1;
          }

          if (
            nextQty !== pData.stockQty ||
            nextAvail !== pData.availability ||
            nextReqCount !== (pData.requestCount || 0)
          ) {
            tx.update(doc(db, 'products', pid), {
              stockQty: nextQty,
              availability: nextAvail,
              requestCount: nextReqCount,
            });
          }
        }

        const safeActionCount = Math.min(
          10,
          Math.max(
            0,
            Math.floor(
              Math.max(liveTracking?.customerActionCount ?? 0, freshData.customerActionCount ?? 0)
            )
          )
        );
        const syncedOrder: Order = {
          ...updatedOrder,
          trackingKey,
          actionAuthHash: liveTracking?.actionAuthHash ?? freshData.actionAuthHash,
          customerActionCount: safeActionCount,
          lastCustomerActionId: liveTracking?.lastCustomerActionId ?? freshData.lastCustomerActionId,
        };

        tx.set(
          ordRef,
          stripUndefined({
            ...syncedOrder,
            serverCreatedAt: freshData.serverCreatedAt ?? serverTimestamp(),
          })
        );
        tx.set(trackingRef, buildTrackingPayload(syncedOrder));
      });

      await writeAuditLog(
        actor,
        'تحديث طلب',
        `طلب ${orderNumberLabel}: من (${oldStatusLabel}) إلى (${updates.newStatus})`
      );
      return { ok: true, computedTotal: txComputedTotal, confirmedFee: txConfirmedFee };
    } catch (error) {
      if (error instanceof Error && error.message === 'ORDER_NOT_FOUND') {
        return { ok: false, error: 'لم يتم العثور على الطلب في قاعدة البيانات' };
      }
      console.error('Order update error:', error);
      const code = (error as { code?: string })?.code ?? '';
      const rawMessage = error instanceof Error ? error.message : String(error);
      recordAppError({
        source: 'order',
        code: code || 'order_update_error',
        messageAr: 'تعذر حفظ تعديل الطلب على الخادم',
        details: rawMessage,
      });
      if (code === 'permission-denied' || rawMessage.includes('permission-denied')) {
        return {
          ok: false,
          error: 'تعذر حفظ التحديث من قواعد الأمان (Firestore Rules). تأكد من نشر أحدث ملف firestore.rules.',
        };
      }
      return {
        ok: false,
        error: 'تعذر حفظ تعديل الطلب على الخادم حاليًا، يرجى المحاولة مرة أخرى.',
      };
    }
  };

  const updateOrderItemsAndFeeByStaff = async (
    orderId: string,
    updates: {
      items: OrderItem[];
      deliveryFee?: number;
      deliveryFeeConfirmed?: boolean;
      notes?: string;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return { ok: false, error: 'الطلب غير موجود' };
    return updateOrderByStaff(orderId, {
      newStatus: target.status,
      items: updates.items,
      deliveryFee: updates.deliveryFee,
      deliveryFeeConfirmed: updates.deliveryFeeConfirmed,
      priceReviewedByStaff: true,
      notes:
        updates.notes?.trim() ||
        (updates.deliveryFeeConfirmed === true && updates.deliveryFee !== undefined
          ? `تأكيد تكلفة التوصيل الفعلية (${updates.deliveryFee} ج.م)`
          : 'تعديل بنود وأسعار الطلب من لوحة الإدارة'),
    });
  };

  const proposeSubstituteItem = async (
    orderId: string,
    targetProductId: string,
    substituteProductId: string,
    note: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = orders.find((o) => o.id === orderId);
    const subProd = products.find((p) => p.id === substituteProductId);
    if (!actor || !target || !subProd) {
      return { ok: false, error: 'لم يتم العثور على الطلب أو المنتج البديل.' };
    }

    try {
      const ordRef = doc(db, 'orders', orderId);
      await runTransaction(db, async (tx) => {
        const ordSnap = await tx.get(ordRef);
        const freshOrder = ordSnap.exists()
          ? (ordSnap.data() as Order & { serverCreatedAt?: unknown })
          : target;
        const trackingKey =
          freshOrder.trackingKey ||
          `${freshOrder.orderNumber.toUpperCase()}_${freshOrder.customerPhone.replace(/[^0-9]/g, '')}`;
        const trackingRef = doc(db, 'order_tracking', trackingKey);
        const trackingSnap = await tx.get(trackingRef);
        const liveTracking = trackingSnap.exists()
          ? (trackingSnap.data() as Partial<Order>)
          : undefined;

        const updatedOrder: Order = {
          ...freshOrder,
          trackingKey,
          actionAuthHash: liveTracking?.actionAuthHash ?? freshOrder.actionAuthHash,
          customerActionCount: Math.max(
            liveTracking?.customerActionCount ?? 0,
            freshOrder.customerActionCount ?? 0
          ),
          lastCustomerActionId:
            liveTracking?.lastCustomerActionId ?? freshOrder.lastCustomerActionId,
          items: freshOrder.items.map((it) =>
            matchesOrderItemTarget(it, targetProductId)
              ? {
                  ...it,
                  substitute: {
                    productId: subProd.id,
                    productName: subProd.name,
                    note: note.trim() || 'منتج بديل مقترح بانتظار موافقة العميل',
                    status: 'pending',
                  },
                }
              : it
          ),
          history: [
            ...freshOrder.history,
            {
              id: `h-${Date.now()}`,
              oldStatus: freshOrder.status,
              newStatus: freshOrder.status,
              changedAt: new Date().toISOString(),
              changedBy: actor.name,
              notes: `اقتراح منتج بديل: ${subProd.name} (بانتظار موافقة العميل)`,
            },
          ],
        };

        tx.set(
          ordRef,
          stripUndefined({
            ...updatedOrder,
            serverCreatedAt:
              (ordSnap.exists() ? ordSnap.data().serverCreatedAt : undefined) ??
              serverTimestamp(),
          })
        );
        tx.set(trackingRef, buildTrackingPayload(updatedOrder));
      });
      await writeAuditLog(
        actor,
        'اقتراح بديل في طلب',
        `اقترح بديلاً (${subProd.name}) على الطلب ${target.orderNumber}`
      );
      return { ok: true };
    } catch (error) {
      console.error('proposeSubstituteItem error:', error);
      return { ok: false, error: classifyFirebaseError(error).messageAr };
    }
  };

  const saveProduct = async (
    product: Omit<Product, 'id' | 'createdAt' | 'requestCount'> & { id?: string }
  ): Promise<{ ok: boolean; error?: string; productId?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    if (product.imageUrl && product.imageUrl.length > 590000) {
      return {
        ok: false,
        error:
          'حجم الصورة الرئيسية يتجاوز الحد المسموح لقاعدة البيانات (590KB). يرجى اختيار صورة أصغر حجمًا.',
      };
    }
    const mediaCheck = validateProductMediaSize(product.imageUrl, product.galleryImages);
    if (!mediaCheck.ok) {
      return { ok: false, error: mediaCheck.error };
    }

    const cleanCategoryId = (product.categoryId ?? '').trim();
    if (!isValidCategoryId(cleanCategoryId, categories)) {
      return {
        ok: false,
        error:
          'القسم المختار غير موجود أو تم تحديث الأقسام. يرجى إعادة اختيار القسم الصحيح ثم الحفظ مرة أخرى.',
      };
    }

    const existing = product.id ? products.find((p) => p.id === product.id) : undefined;
    const id = existing?.id ?? `prod-${Date.now()}`;
    const offerStart =
      product.isOffer && !product.offerStartsAt ? new Date().toISOString() : product.offerStartsAt;
    const offerExpiry =
      product.isOffer && !product.offerExpiresAt
        ? new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString()
        : product.offerExpiresAt;

    const cleanColors = product.colorOptions
      ?.map((c) => ({ name: c.name.trim(), hex: c.hex.trim() || '#0b347e' }))
      .filter((c) => c.name.length > 0)
      .slice(0, 12);
    const cleanSizes = product.sizeOptions
      ?.map((s) => ({
        label: s.label.trim(),
        ...(s.priceDelta && Number.isFinite(s.priceDelta) ? { priceDelta: Number(s.priceDelta) } : {}),
      }))
      .filter((s) => s.label.length > 0)
      .slice(0, 12);
    const cleanGallery = product.galleryImages
      ?.map((img) => sanitizeImageForFirestore(img))
      .filter((img): img is string => Boolean(img))
      .slice(0, 6);

    const realInternalPrice = Math.max(0, Number(product.internalPrice) || 0);
    const showOnStore = Boolean(settingsRef.current.theme.showPricesOnStore);
    const nowIso = new Date().toISOString();

    const fullProd: Product = stripUndefined({
      ...product,
      id,
      categoryId: cleanCategoryId,
      internalPrice: showOnStore ? realInternalPrice : 0,
      unitOrSize: product.unitOrSize?.trim().slice(0, 80) || undefined,
      brand: product.brand?.trim().slice(0, 100) || undefined,
      subCategory: product.subCategory?.trim().slice(0, 100) || undefined,
      seoTitle: product.seoTitle?.trim().slice(0, 160) || undefined,
      seoDescription: product.seoDescription?.trim().slice(0, 320) || undefined,
      imageAlt: product.imageAlt?.trim().slice(0, 180) || undefined,
      requireSizeSelection: product.requireSizeSelection ? true : undefined,
      catalogReviewStatus: product.catalogReviewStatus || undefined,
      missingInfoNotes: product.missingInfoNotes?.trim().slice(0, 500) || undefined,
      details: product.details?.trim().slice(0, 1200) || undefined,
      colorOptions: cleanColors && cleanColors.length > 0 ? cleanColors : undefined,
      sizeOptions: cleanSizes && cleanSizes.length > 0 ? cleanSizes : undefined,
      galleryImages: cleanGallery && cleanGallery.length > 0 ? cleanGallery : undefined,
      createdAt: existing?.createdAt ?? nowIso,
      requestCount: existing?.requestCount ?? 0,
      offerStartsAt: offerStart,
      offerExpiresAt: offerExpiry,
      imageUrl: sanitizeImageForFirestore(product.imageUrl),
      originalImageUrl: undefined,
    });

    const priceEntry: ProductPriceEntry = {
      id,
      internalPrice: realInternalPrice,
      updatedAt: nowIso,
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'products', id), fullProd);
      batch.set(doc(db, 'product_pricing', id), priceEntry);
      await batch.commit();

      setRawProducts((prev) => {
        const existsInList = prev.some((p) => p.id === id);
        const next = existsInList
          ? prev.map((p) => (p.id === id ? fullProd : p))
          : [fullProd, ...prev];
        persistSnapshotToLocalCatalog({ products: next });
        return next;
      });
      setPrivatePricingMap((prev) => ({ ...prev, [id]: realInternalPrice }));
      await touchCatalogUpdatedAt();

      await writeAuditLog(
        actor,
        existing ? 'تعديل منتج' : 'إضافة منتج',
        `${existing ? 'تحديث' : 'إنشاء'} المنتج: ${product.name}`
      );

      if (
        !existing ||
        existing.internalPrice !== realInternalPrice ||
        existing.stockQty !== fullProd.stockQty ||
        existing.availability !== fullProd.availability
      ) {
        const logId = `psl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const logEntry = stripUndefined({
          id: logId,
          productId: id,
          productName: fullProd.name.slice(0, 160),
          oldPrice: existing?.internalPrice ?? realInternalPrice,
          newPrice: realInternalPrice,
          oldStock: existing?.stockQty ?? fullProd.stockQty,
          newStock: fullProd.stockQty,
          oldAvailability: existing?.availability ?? fullProd.availability,
          newAvailability: fullProd.availability,
          changedBy: actor.name.slice(0, 120),
          changedAt: nowIso,
          reason: existing ? 'تعديل يدوي من لوحة الإدارة' : 'إضافة منتج جديد',
          serverTimestamp: serverTimestamp(),
        });
        await setDoc(doc(db, 'price_stock_logs', logId), logEntry).catch((e) =>
          console.warn('Price/stock log notice:', e)
        );
      }

      return { ok: true, productId: id };
    } catch (err) {
      console.error('Failed saving product:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: `تعذر حفظ المنتج (${product.name})`,
        details: err instanceof Error ? err.message : String(err),
      });
      if (classified.reason === 'quota_exceeded' || classified.reason === 'offline') {
        return { ok: false, error: classified.messageAr };
      }
      const raw = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: raw.includes('permission-denied')
          ? 'ليس لديك صلاحية حفظ أو تعديل هذا المنتج.'
          : 'تعذر حفظ المنتج حاليًا، يرجى التحقق من الصورة وحجمها ثم إعادة المحاولة.',
      };
    }
  };

  const stageConfirmedCatalogForReview = async (): Promise<{
    ok: boolean;
    addedCount?: number;
    skippedCount?: number;
    missingCategoryCount?: number;
    temporarilyDeferredCount?: number;
    error?: string;
  }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    if (actor.role !== 'owner' && !actor.permissions.manageProducts) {
      return {
        ok: false,
        error: 'ليس لديك صلاحية إدارة المنتجات لتجهيز قائمة المراجعة.',
      };
    }
    if (categories.length === 0) {
      return {
        ok: false,
        error: 'لا توجد أقسام متاحة حاليًا. يرجى تحميل أو إضافة الأقسام أولاً قبل تجهيز القائمة.',
      };
    }

    const candidates = getMissingStagedProducts(
      STAGED_CATALOG_UPDATES,
      products,
      TEMPORARILY_SKIPPED_STAGED_IDS
    );
    const temporarilyDeferredCount = STAGED_CATALOG_UPDATES.filter((item) =>
      TEMPORARILY_SKIPPED_STAGED_IDS.has(item.id)
    ).length;
    const skippedCount = Math.max(
      0,
      STAGED_CATALOG_UPDATES.length - candidates.length - temporarilyDeferredCount
    );

    const validToAdd: Array<typeof STAGED_CATALOG_UPDATES[number]> = [];
    let missingCategoryCount = 0;
    for (const item of candidates) {
      const resolvedCategoryId = resolveLiveCategoryId(item.categoryId, categories);
      if (!resolvedCategoryId || !isValidCategoryId(resolvedCategoryId, categories)) {
        missingCategoryCount += 1;
        continue;
      }
      validToAdd.push({ ...item, categoryId: resolvedCategoryId });
    }

    if (validToAdd.length === 0) {
      return {
        ok: true,
        addedCount: 0,
        skippedCount,
        missingCategoryCount,
        temporarilyDeferredCount,
      };
    }

    const nowIso = new Date().toISOString();
    const addedProducts: Product[] = [];
    const addedPrices: Record<string, number> = {};

    const syncCommittedState = () => {
      if (addedProducts.length === 0) return;
      setRawProducts((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [...addedProducts.filter((p) => !existingIds.has(p.id)), ...prev];
        persistSnapshotToLocalCatalog({ products: merged });
        return merged;
      });
      setPrivatePricingMap((prev) => ({ ...addedPrices, ...prev }));
    };

    try {
      const CHUNK_SIZE = 20;
      for (let i = 0; i < validToAdd.length; i += CHUNK_SIZE) {
        const chunk = validToAdd.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        const chunkProducts: Product[] = [];
        const chunkPrices: Record<string, number> = {};
        for (const item of chunk) {
          const safeProd: Product = stripUndefined({
            ...item,
            isVisible: false,
            catalogReviewStatus: 'needs_review',
            internalPrice: 0,
            stockQty: 0,
            availability: 'غير متوفر',
            imageUrl: undefined,
            createdAt: nowIso,
            requestCount: 0,
          });
          const priceEntry: ProductPriceEntry = {
            id: safeProd.id,
            internalPrice: 0,
            updatedAt: nowIso,
          };
          batch.set(doc(db, 'products', safeProd.id), safeProd);
          batch.set(doc(db, 'product_pricing', safeProd.id), priceEntry);
          chunkProducts.push(safeProd);
          chunkPrices[safeProd.id] = 0;
        }
        await batch.commit();
        addedProducts.push(...chunkProducts);
        Object.assign(addedPrices, chunkPrices);
      }

      syncCommittedState();
      await touchCatalogUpdatedAt();

      await writeAuditLog(
        actor,
        'تجهيز قائمة مراجعة الكتالوج',
        `تم تجهيز ${addedProducts.length} صنفًا كمراجعة مخفية (تخطي ${skippedCount} مكرر، مؤجل مؤقتًا ${temporarilyDeferredCount}، أقسام ناقصة ${missingCategoryCount})`
      );

      return {
        ok: true,
        addedCount: addedProducts.length,
        skippedCount,
        missingCategoryCount,
        temporarilyDeferredCount,
      };
    } catch (err) {
      syncCommittedState();
      console.error('stageConfirmedCatalogForReview error:', err);
      const classified = classifyFirebaseError(err);
      const rawMessage = err instanceof Error ? err.message : String(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر تجهيز قائمة مراجعة المنتجات المؤكدة',
        details: `${rawMessage} [path: products + product_pricing, committed: ${addedProducts.length}]`,
      });
      return {
        ok: false,
        addedCount: addedProducts.length,
        skippedCount,
        missingCategoryCount,
        error:
          classified.code === 'permission-denied'
            ? 'تم رفض الكتابة بسبب قواعد صلاحيات Firestore الحالية (تأكد من تحديث قواعد Firestore ومن امتلاك الحساب صلاحية إدارة المنتجات).'
            : classified.messageAr,
      };
    }
  };

  const submitMissingProductRequest = async (payload: {
    productName: string;
    mode: MissingProductMode;
    unitOrSize?: string;
    customerName?: string;
    customerPhone?: string;
    notes: string;
    imageUrl?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const checked = validateMissingProductPayload(payload);
    if (!checked.ok) {
      return { ok: false, error: 'error' in checked ? checked.error : 'بيانات الطلب غير مكتملة.' };
    }

    const fingerprint = computeMissingProductFingerprint(
      checked.normalizedName,
      payload.mode,
      checked.phoneClean
    );
    if (inFlightMissingKeysRef.current.has(fingerprint)) {
      return { ok: false, error: 'جاري إرسال هذا الطلب حاليًا، يرجى الانتظار لحظات...' };
    }
    if (hasRecentMissingSubmission(fingerprint)) {
      return {
        ok: false,
        error: 'تم استلام نفس الطلب/الاقتراح قبل قليل بالفعل — لا حاجة لإعادة الإرسال.',
      };
    }

    const id = `mpr-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    const entry = stripUndefined({
      id,
      productName: checked.cleanName,
      normalizedName: checked.normalizedName,
      mode: payload.mode,
      unitOrSize: checked.unitOrSize,
      customerName: checked.customerName,
      customerPhone: checked.phoneClean || undefined,
      notes: checked.combinedNotes,
      imageUrl: sanitizeImageForFirestore(payload.imageUrl),
      status: 'جديد' as const,
      occurrenceCount: 1,
      createdAt: new Date().toISOString(),
      serverCreatedAt: serverTimestamp(),
    });

    inFlightMissingKeysRef.current.add(fingerprint);
    try {
      await setDoc(doc(db, 'missing_product_requests', id), entry);
      recordRecentMissingSubmission(fingerprint);
      return { ok: true };
    } catch (err) {
      console.error('submitMissingProductRequest error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر إرسال طلب/اقتراح المنتج',
        details: err instanceof Error ? err.message : String(err),
      });
      return {
        ok: false,
        error:
          classified.reason === 'offline' || classified.reason === 'quota_exceeded'
            ? classified.messageAr
            : 'تعذر إرسال الطلب حاليًا، يرجى التحقق من الاتصال والمحاولة مرة أخرى.',
      };
    } finally {
      inFlightMissingKeysRef.current.delete(fingerprint);
    }
  };

  const submitMissingProductRequestsBatch = async (payload: {
    mode: MissingProductMode;
    customerName?: string;
    customerPhone?: string;
    items: MissingProductBatchItemInput[];
  }): Promise<{ ok: boolean; submittedCount?: number; error?: string }> => {
    const validated = validateMissingProductBatch(payload.items, {
      mode: payload.mode,
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
    });
    if (!validated.ok) {
      return {
        ok: false,
        error: 'error' in validated ? validated.error : 'بيانات الاقتراحات غير مكتملة.',
      };
    }

    const total = validated.validatedItems.length;
    const fingerprints: string[] = [];
    for (let i = 0; i < total; i++) {
      const item = validated.validatedItems[i];
      const fp = computeMissingProductFingerprint(
        item.normalizedName,
        payload.mode,
        validated.phoneClean
      );
      if (inFlightMissingKeysRef.current.has(fp)) {
        return {
          ok: false,
          error: `جاري إرسال «${item.cleanName}» حاليًا، يرجى الانتظار لحظات...`,
        };
      }
      if (hasRecentMissingSubmission(fp)) {
        return {
          ok: false,
          error: `تم استلام اقتراح/طلب «${item.cleanName}» قبل قليل بالفعل — لا حاجة لإعادة إرساله.`,
        };
      }
      fingerprints.push(fp);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const batchId = `mb${nowMs.toString(36)}${Math.floor(10 + Math.random() * 89)}`;
    const batch = writeBatch(db);

    validated.validatedItems.forEach((item, idx) => {
      const id = `mpr-${nowMs}-${idx}-${Math.floor(100 + Math.random() * 899)}`;
      const notesWithBatch =
        total > 1
          ? appendSuggestionBatchMarker(item.combinedNotes, {
              batchId,
              index: idx + 1,
              total,
            })
          : item.combinedNotes;
      const entry = stripUndefined({
        id,
        productName: item.cleanName,
        normalizedName: item.normalizedName,
        mode: payload.mode,
        unitOrSize: item.unitOrSize,
        customerName: validated.customerName,
        customerPhone: validated.phoneClean || undefined,
        notes: notesWithBatch,
        imageUrl: sanitizeImageForFirestore(item.imageUrl),
        status: 'جديد' as const,
        occurrenceCount: 1,
        createdAt: nowIso,
        serverCreatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'missing_product_requests', id), entry);
    });

    fingerprints.forEach((fp) => inFlightMissingKeysRef.current.add(fp));
    try {
      await batch.commit();
      fingerprints.forEach((fp) => recordRecentMissingSubmission(fp));
      return { ok: true, submittedCount: total };
    } catch (err) {
      console.error('submitMissingProductRequestsBatch error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر إرسال قائمة اقتراحات/طلبات المنتجات',
        details: err instanceof Error ? err.message : String(err),
      });
      return {
        ok: false,
        error:
          classified.reason === 'offline' || classified.reason === 'quota_exceeded'
            ? classified.messageAr
            : 'تعذر إرسال القائمة حاليًا، يرجى التحقق من حجم الصور المرفقة أو اتصال الإنترنت والمحاولة مرة أخرى.',
      };
    } finally {
      fingerprints.forEach((fp) => inFlightMissingKeysRef.current.delete(fp));
    }
  };

  const updateMissingProductStatus = async (
    requestId: string,
    status: MissingProductStatus,
    adminReply?: string,
    linkedProductId?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = missingProductRequests.find((r) => r.id === requestId);
    if (!actor || !target) return { ok: false, error: 'الطلب غير موجود أو الجلسة غير فعّالة' };
    try {
      const refDoc = doc(db, 'missing_product_requests', requestId);
      const snap = await getDoc(refDoc);
      const serverCreatedAt = snap.exists()
        ? snap.data().serverCreatedAt ?? serverTimestamp()
        : serverTimestamp();
      await setDoc(
        refDoc,
        stripUndefined({
          ...target,
          status,
          adminReply: adminReply !== undefined ? adminReply.trim().slice(0, 600) || undefined : target.adminReply,
          linkedProductId: linkedProductId ?? target.linkedProductId,
          updatedAt: new Date().toISOString(),
          serverCreatedAt,
        })
      );
      await writeAuditLog(
        actor,
        'تحديث طلب منتج ناقص',
        `تحديث «${target.productName}» إلى حالة: ${status}`
      );
      return { ok: true };
    } catch (err) {
      console.error('updateMissingProductStatus error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر تحديث حالة طلب/اقتراح المنتج',
        details: err instanceof Error ? err.message : String(err),
      });
      return { ok: false, error: classified.messageAr || 'تعذر تحديث الحالة في قاعدة البيانات' };
    }
  };

  const deleteMissingProductRequest = async (requestId: string): Promise<void> => {
    const actor = currentStaff;
    if (!actor) return;
    await deleteDoc(doc(db, 'missing_product_requests', requestId)).catch((err) =>
      console.warn('deleteMissingProductRequest notice:', err)
    );
  };

  const submitStockAlert = async (payload: {
    productId: string;
    productName: string;
    customerName: string;
    customerPhone: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const cleanName = payload.customerName.trim();
    const phoneClean = normalizePhoneDigits(payload.customerPhone);
    if (cleanName.length < 2) {
      return { ok: false, error: 'يرجى كتابة اسمك للتواصل عند التوفر' };
    }
    if (!/^01[0125][0-9]{8}$/.test(phoneClean)) {
      return { ok: false, error: 'يرجى إدخال رقم هاتف مصري صحيح مكون من 11 رقمًا' };
    }
    const dedupKey = `sal|${payload.productId}|${phoneClean}`;
    if (inFlightMiscKeysRef.current.has(dedupKey)) {
      return { ok: false, error: 'جاري تسجيل تنبيه التوفر بالفعل، يرجى الانتظار لحظة.' };
    }
    inFlightMiscKeysRef.current.add(dedupKey);
    const id = `sal-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    try {
      await setDoc(
        doc(db, 'stock_alerts', id),
        stripUndefined({
          id,
          productId: payload.productId,
          productName: payload.productName.slice(0, 160),
          customerName: cleanName.slice(0, 120),
          customerPhone: phoneClean,
          status: 'pending' as const,
          createdAt: new Date().toISOString(),
          serverCreatedAt: serverTimestamp(),
        })
      );
      return { ok: true };
    } catch (err) {
      console.error('submitStockAlert error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر تسجيل تنبيه التوفر',
        details: err instanceof Error ? err.message : String(err),
      });
      return {
        ok: false,
        error:
          classified.reason === 'offline' || classified.reason === 'quota_exceeded'
            ? classified.messageAr
            : 'تعذر تسجيل تنبيه التوفر حاليًا.',
      };
    } finally {
      inFlightMiscKeysRef.current.delete(dedupKey);
    }
  };

  const updateStockAlertStatus = async (alertId: string, status: 'pending' | 'notified') => {
    const actor = currentStaff;
    const target = stockAlerts.find((s) => s.id === alertId);
    if (!actor || !target) return;
    try {
      const refDoc = doc(db, 'stock_alerts', alertId);
      const snap = await getDoc(refDoc);
      const serverCreatedAt = snap.exists()
        ? snap.data().serverCreatedAt ?? serverTimestamp()
        : serverTimestamp();
      await setDoc(
        refDoc,
        stripUndefined({
          ...target,
          status,
          notifiedAt: status === 'notified' ? new Date().toISOString() : undefined,
          serverCreatedAt,
        })
      );
    } catch (err) {
      console.warn('updateStockAlertStatus notice:', err);
    }
  };

  const submitSiteFeedback = async (payload: {
    customerName: string;
    customerPhone?: string;
    rating: number;
    easeOfUseRating: number;
    comment: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const cleanName = payload.customerName.trim();
    const cleanComment = payload.comment.trim();
    const phoneClean = normalizePhoneDigits(payload.customerPhone || '');
    if (cleanName.length < 2 || cleanComment.length < 2) {
      return { ok: false, error: 'يرجى كتابة الاسم والملاحظة قبل الإرسال' };
    }
    if (phoneClean && !/^[0-9]{10,15}$/.test(phoneClean)) {
      return { ok: false, error: 'يرجى إدخال رقم هاتف صحيح أو تركه فارغًا' };
    }
    const dedupKey = `sfb|${phoneClean || cleanName.toLowerCase()}|${cleanComment.toLowerCase()}`;
    if (inFlightMiscKeysRef.current.has(dedupKey)) {
      return { ok: false, error: 'جاري إرسال تقييمك بالفعل، يرجى الانتظار لحظة.' };
    }
    inFlightMiscKeysRef.current.add(dedupKey);
    const id = `sfb-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`;
    try {
      await setDoc(
        doc(db, 'site_feedback', id),
        stripUndefined({
          id,
          customerName: cleanName.slice(0, 100),
          customerPhone: phoneClean || undefined,
          rating: Math.max(1, Math.min(5, Math.round(payload.rating))),
          easeOfUseRating: Math.max(1, Math.min(5, Math.round(payload.easeOfUseRating))),
          comment: cleanComment.slice(0, 1000),
          status: 'new' as const,
          createdAt: new Date().toISOString(),
          serverCreatedAt: serverTimestamp(),
        })
      );
      return { ok: true };
    } catch (err) {
      console.error('submitSiteFeedback error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر إرسال تقييم تجربة الموقع',
        details: err instanceof Error ? err.message : String(err),
      });
      return {
        ok: false,
        error:
          classified.reason === 'offline' || classified.reason === 'quota_exceeded'
            ? classified.messageAr
            : 'تعذر إرسال التقييم حاليًا، يرجى المحاولة مرة أخرى.',
      };
    } finally {
      inFlightMiscKeysRef.current.delete(dedupKey);
    }
  };

  const markSiteFeedbackReviewed = async (feedbackId: string, adminNote?: string) => {
    const actor = currentStaff;
    const target = siteFeedback.find((f) => f.id === feedbackId);
    if (!actor || !target) return;
    try {
      const refDoc = doc(db, 'site_feedback', feedbackId);
      const snap = await getDoc(refDoc);
      const serverCreatedAt = snap.exists()
        ? snap.data().serverCreatedAt ?? serverTimestamp()
        : serverTimestamp();
      await setDoc(
        refDoc,
        stripUndefined({
          ...target,
          status: 'reviewed' as const,
          adminNote: adminNote !== undefined ? adminNote.trim() || undefined : target.adminNote,
          serverCreatedAt,
        })
      );
    } catch (err) {
      console.warn('markSiteFeedbackReviewed notice:', err);
    }
  };

  const deleteProduct = async (productId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const target = products.find((p) => p.id === productId);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'products', productId));
      batch.delete(doc(db, 'product_pricing', productId));
      await batch.commit();

      setRawProducts((prev) => {
        const next = prev.filter((p) => p.id !== productId);
        persistSnapshotToLocalCatalog({ products: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'حذف منتج', `حذف المنتج: ${target?.name ?? productId}`);
      return { ok: true };
    } catch (err) {
      console.error('deleteProduct error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const addCategory = async (
    name: string,
    iconKey: ProductVisualKind = 'personalcare'
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const clean = name.trim();
    if (!actor || !clean) return { ok: false, error: 'اسم القسم مطلوب' };
    const id = `cat-${Date.now()}`;
    const cat: Category = { id, name: clean, sortOrder: categories.length + 1, iconKey };
    try {
      await setDoc(doc(db, 'categories', id), stripUndefined(cat));
      setCategories((prev) => {
        const next = [...prev, cat].sort((a, b) => a.sortOrder - b.sortOrder);
        persistSnapshotToLocalCatalog({ categories: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'إضافة قسم', `أضاف قسم جديد: ${clean}`);
      return { ok: true };
    } catch (err) {
      console.error('addCategory error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const renameCategory = async (
    categoryId: string,
    newName: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const clean = newName.trim();
    const target = categories.find((c) => c.id === categoryId);
    if (!actor || !clean || !target) return { ok: false, error: 'بيانات القسم غير مكتملة' };
    const nextCat: Category = { ...target, name: clean };
    try {
      await setDoc(doc(db, 'categories', categoryId), stripUndefined(nextCat));
      setCategories((prev) => {
        const next = prev.map((c) => (c.id === categoryId ? nextCat : c));
        persistSnapshotToLocalCatalog({ categories: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'تعديل اسم قسم', `تغيير اسم القسم إلى: ${clean}`);
      return { ok: true };
    } catch (err) {
      console.error('renameCategory error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const updateCategoryDetails = async (
    categoryId: string,
    updates: { name?: string; iconKey?: ProductVisualKind }
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = categories.find((c) => c.id === categoryId);
    if (!actor || !target) return { ok: false, error: 'لم يتم العثور على القسم' };
    const nextCat: Category = {
      ...target,
      name: updates.name !== undefined && updates.name.trim() ? updates.name.trim() : target.name,
      iconKey: updates.iconKey ?? target.iconKey,
    };
    try {
      await setDoc(doc(db, 'categories', categoryId), stripUndefined(nextCat));
      setCategories((prev) => {
        const next = prev.map((c) => (c.id === categoryId ? nextCat : c));
        persistSnapshotToLocalCatalog({ categories: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'تحديث القسم', `تحديث بيانات أو أيقونة القسم (${categoryId})`);
      return { ok: true };
    } catch (err) {
      console.error('updateCategoryDetails error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const moveCategory = async (
    categoryId: string,
    direction: 'up' | 'down'
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = sorted.findIndex((c) => c.id === categoryId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return { ok: true };
    const tmp = sorted[idx];
    sorted[idx] = sorted[swapIdx];
    sorted[swapIdx] = tmp;

    const reordered = sorted.map((c, i) => stripUndefined({ ...c, sortOrder: i + 1 }));
    const batch = writeBatch(db);
    reordered.forEach((c) => {
      batch.set(doc(db, 'categories', c.id), c);
    });
    try {
      await batch.commit();
      setCategories(reordered);
      persistSnapshotToLocalCatalog({ categories: reordered });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'ترتيب الأقسام', `إعادة ترتيب قسم ${tmp.name}`);
      return { ok: true };
    } catch (err) {
      console.error('moveCategory error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const deleteCategory = async (categoryId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const target = categories.find((c) => c.id === categoryId);
    const linkedCount = countProductsInCategory(categoryId, products);
    if (linkedCount > 0) {
      return {
        ok: false,
        error: `لا يمكن حذف قسم «${target?.name ?? categoryId}» لوجود ${linkedCount} منتجات مرتبطة به. يرجى نقل المنتجات لقسم آخر أولًا.`,
      };
    }
    try {
      await deleteDoc(doc(db, 'categories', categoryId));
      setCategories((prev) => {
        const next = prev.filter((c) => c.id !== categoryId);
        persistSnapshotToLocalCatalog({ categories: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'حذف قسم', `حذف القسم: ${target?.name ?? categoryId}`);
      return { ok: true };
    } catch (err) {
      console.error('deleteCategory error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const saveBanner = async (banner: Banner): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const cleanDesktopImg = sanitizeImageForFirestore(banner.imageUrl);
    const cleanMobileImg = sanitizeImageForFirestore(banner.mobileImageUrl);
    const mediaCheck = validateBannerMediaSize(cleanDesktopImg, cleanMobileImg);
    if (!mediaCheck.ok) {
      return { ok: false, error: mediaCheck.error ?? 'حجم صور البانر يتجاوز الحد الآمن.' };
    }
    const clean = stripUndefined(
      normalizeBannerCopy({
        ...banner,
        slideDurationSec: clampBannerDurationSec(banner.slideDurationSec, 5),
        imageUrl: cleanDesktopImg,
        mobileImageUrl: cleanMobileImg,
      })
    );
    try {
      await setDoc(doc(db, 'banners', banner.id), clean);
      setBanners((prev) => {
        const next = prev.map((b) => (b.id === clean.id ? clean : b));
        saveCachedBanners(next);
        persistSnapshotToLocalCatalog({ banners: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'تعديل بانر', `حدّث البانر: ${clean.title}`);
      return { ok: true };
    } catch (err) {
      console.error('saveBanner error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: `تعذر حفظ البانر (${banner.title})`,
        details: err instanceof Error ? err.message : String(err),
      });
      return { ok: false, error: classified.messageAr };
    }
  };

  const addBanner = async (
    banner: Omit<Banner, 'id' | 'sortOrder'>
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const cleanDesktopImg = sanitizeImageForFirestore(banner.imageUrl);
    const cleanMobileImg = sanitizeImageForFirestore(banner.mobileImageUrl);
    const mediaCheck = validateBannerMediaSize(cleanDesktopImg, cleanMobileImg);
    if (!mediaCheck.ok) {
      return { ok: false, error: mediaCheck.error ?? 'حجم صور البانر يتجاوز الحد الآمن.' };
    }
    const id = `ban-${Date.now()}`;
    const clean: Banner = stripUndefined(
      normalizeBannerCopy({
        ...banner,
        id,
        sortOrder: banners.length + 1,
        slideDurationSec: clampBannerDurationSec(banner.slideDurationSec, 5),
        imageUrl: cleanDesktopImg,
        mobileImageUrl: cleanMobileImg,
      })
    );
    try {
      await setDoc(doc(db, 'banners', id), clean);
      setBanners((prev) => {
        const next = [...prev, clean];
        saveCachedBanners(next);
        persistSnapshotToLocalCatalog({ banners: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'إضافة بانر', `أضاف بانر جديد: ${clean.title}`);
      return { ok: true };
    } catch (err) {
      console.error('addBanner error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: `تعذر إضافة البانر (${banner.title})`,
        details: err instanceof Error ? err.message : String(err),
      });
      return { ok: false, error: classified.messageAr };
    }
  };

  const deleteBanner = async (bannerId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const target = banners.find((b) => b.id === bannerId);
    try {
      await deleteDoc(doc(db, 'banners', bannerId));
      setBanners((prev) => {
        const next = prev.filter((b) => b.id !== bannerId);
        saveCachedBanners(next);
        persistSnapshotToLocalCatalog({ banners: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'حذف بانر', `حذف البانر: ${target?.title ?? bannerId}`);
      return { ok: true };
    } catch (err) {
      console.error('deleteBanner error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const moveBanner = async (
    bannerId: string,
    direction: 'up' | 'down'
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const sorted = [...banners].sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = sorted.findIndex((b) => b.id === bannerId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return { ok: true };
    const temp = sorted[idx];
    sorted[idx] = sorted[swapIdx];
    sorted[swapIdx] = temp;

    const reordered = sorted.map((b, i) => stripUndefined({ ...b, sortOrder: i + 1 }));
    const batch = writeBatch(db);
    reordered.forEach((b) => {
      batch.set(doc(db, 'banners', b.id), b);
    });
    try {
      await batch.commit();
      setBanners(reordered);
      saveCachedBanners(reordered);
      persistSnapshotToLocalCatalog({ banners: reordered });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'إعادة ترتيب البانرات', `تغيير ترتيب البانر ${temp.title}`);
      return { ok: true };
    } catch (err) {
      console.error('moveBanner error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const renewBannerOfferThreeDays = async (
    bannerId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = banners.find((b) => b.id === bannerId);
    if (!actor || !target) return { ok: false, error: 'لم يتم العثور على البانر' };
    const nowIso = new Date().toISOString();
    const nextExpiry = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const nextBanner: Banner = stripUndefined(
      normalizeBannerCopy({
        ...target,
        isOfferBanner: true,
        isActive: true,
        offerStartsAt: nowIso,
        offerExpiresAt: nextExpiry,
      })
    );
    try {
      await setDoc(doc(db, 'banners', bannerId), nextBanner);
      setBanners((prev) => {
        const next = prev.map((b) => (b.id === bannerId ? nextBanner : b));
        saveCachedBanners(next);
        persistSnapshotToLocalCatalog({ banners: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'تجديد عرض البانر', 'تجديد مدة عرض البانر لـ 3 أيام إضافية');
      return { ok: true };
    } catch (err) {
      console.error('renewBannerOfferThreeDays error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const renewProductOfferThreeDays = async (
    productId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = products.find((p) => p.id === productId);
    if (!actor || !target) return { ok: false, error: 'لم يتم العثور على المنتج' };
    const nowIso = new Date().toISOString();
    const nextExpiry = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await updateDoc(doc(db, 'products', productId), {
        isOffer: true,
        offerStartsAt: nowIso,
        offerExpiresAt: nextExpiry,
      });
      setRawProducts((prev) => {
        const next = prev.map((p) =>
          p.id === productId
            ? { ...p, isOffer: true, offerStartsAt: nowIso, offerExpiresAt: nextExpiry }
            : p
        );
        persistSnapshotToLocalCatalog({ products: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'تجديد عرض منتج', 'تفعيل وتجديد عرض 3 أيام على المنتج');
      return { ok: true };
    } catch (err) {
      console.error('renewProductOfferThreeDays error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const applyBulkOffer = async (payload: {
    productIds: string[];
    startsAt: string;
    expiresAt: string;
    active: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor || payload.productIds.length === 0) {
      return { ok: false, error: 'يرجى تحديد منتجات لتطبيق العرض' };
    }
    const idSet = new Set(payload.productIds);
    const ops = products
      .filter((p) => idSet.has(p.id))
      .map((p) => (batch: WriteBatch) => {
        batch.update(
          doc(db, 'products', p.id),
          stripUndefined({
            isOffer: payload.active,
            offerStartsAt: payload.active ? payload.startsAt : p.offerStartsAt,
            offerExpiresAt: payload.active ? payload.expiresAt : p.offerExpiresAt,
          })
        );
      });
    try {
      await commitBatchedOps(ops);
      setRawProducts((prev) => {
        const next = prev.map((p) =>
          idSet.has(p.id)
            ? {
                ...p,
                isOffer: payload.active,
                offerStartsAt: payload.active ? payload.startsAt : p.offerStartsAt,
                offerExpiresAt: payload.active ? payload.expiresAt : p.offerExpiresAt,
              }
            : p
        );
        persistSnapshotToLocalCatalog({ products: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(
        actor,
        'إدارة عروض جماعية',
        `${payload.active ? 'تفعيل عرض على' : 'إيقاف عرض'} (${payload.productIds.length}) منتجات`
      );
      return { ok: true };
    } catch (err) {
      console.error('applyBulkOffer error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const saveCoupon = async (coupon: Coupon): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const codeKey = coupon.code.trim().toUpperCase();
    const clean: Coupon = stripUndefined({ ...coupon, id: codeKey, code: codeKey });
    try {
      await setDoc(doc(db, 'coupons', codeKey), clean);
      await writeAuditLog(actor, 'إدارة الكوبونات', `حفظ الكوبون: ${codeKey}`);
      return { ok: true };
    } catch (err) {
      console.error('saveCoupon error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const deleteCoupon = async (couponId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const target = coupons.find((c) => c.id === couponId || c.code === couponId);
    const docId = target?.code.toUpperCase() || couponId;
    try {
      await deleteDoc(doc(db, 'coupons', docId));
      await writeAuditLog(actor, 'حذف كوبون', `تم حذف كوبون خصم (${docId})`);
      return { ok: true };
    } catch (err) {
      console.error('deleteCoupon error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const saveZone = async (zone: DeliveryZone): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const clean = stripUndefined(zone);
    try {
      await setDoc(doc(db, 'zones', zone.id), clean);
      setZones((prev) => {
        const exists = prev.some((z) => z.id === zone.id);
        const next = exists ? prev.map((z) => (z.id === zone.id ? clean : z)) : [...prev, clean];
        persistSnapshotToLocalCatalog({ zones: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'إعدادات مناطق التوصيل', `حفظ منطقة: ${zone.name}`);
      return { ok: true };
    } catch (err) {
      console.error('saveZone error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const deleteZone = async (zoneId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    try {
      await deleteDoc(doc(db, 'zones', zoneId));
      setZones((prev) => {
        const next = prev.filter((z) => z.id !== zoneId);
        persistSnapshotToLocalCatalog({ zones: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'حذف منطقة توصيل', 'تم حذف منطقة التوصيل');
      return { ok: true };
    } catch (err) {
      console.error('deleteZone error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const updateSettings = async (
    partial: Partial<StoreSettings>
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const current = settingsRef.current;
    const nowIso = new Date().toISOString();
    const nextSettings: StoreSettings = stripUndefined(
      mergeSettingsWithDefaults({
        ...current,
        ...partial,
        catalogUpdatedAt: partial.catalogUpdatedAt ?? nowIso,
        brandLogoUrl:
          partial.brandLogoUrl !== undefined
            ? sanitizeImageForFirestore(partial.brandLogoUrl) || INITIAL_SETTINGS.brandLogoUrl
            : current.brandLogoUrl,
        businessHours: partial.businessHours
          ? { ...current.businessHours, ...partial.businessHours }
          : current.businessHours,
        socialLinks: partial.socialLinks
          ? { ...current.socialLinks, ...partial.socialLinks }
          : current.socialLinks,
        theme: partial.theme ? { ...current.theme, ...partial.theme } : current.theme,
        copy: partial.copy ? { ...current.copy, ...partial.copy } : current.copy,
      })
    );

    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveCachedSettings(nextSettings);
    persistSnapshotToLocalCatalog({
      settings: nextSettings,
      catalogUpdatedAt: nextSettings.catalogUpdatedAt,
      syncedAt: Date.now(),
    });

    // Immediate flush for discrete toggles/layout/logo/theme changes; coalesce rapid text input keystrokes
    const immediateControlKeys: ReadonlyArray<keyof StoreSettings> = [
      'isMaintenanceMode',
      'isAcceptingOrders',
      'autoBackupEnabled',
      'autoBackupIntervalHours',
      'brandLogoUrl',
      'homeSectionOrder',
      'allowCustomerOrderEdit',
      'allowCustomerOrderCancel',
      'allowProductReviews',
      'splashEnabled',
      'businessHours',
      'delayedOrderThresholdMinutes',
      'maintenanceAllowTracking',
      'maintenanceAllowWhatsApp',
    ];
    const hasImmediateControlKey = immediateControlKeys.some((k) => partial[k] !== undefined);
    const nonTopNoticeThemeChanged = Boolean(
      partial.theme &&
        (Object.keys(partial.theme) as Array<keyof SiteThemeConfig>).some(
          (k) => k !== 'topNoticeText' && partial.theme![k] !== current.theme[k]
        )
    );
    const showPricesChanged = Boolean(
      partial.theme?.showPricesOnStore !== undefined &&
        partial.theme.showPricesOnStore !== current.theme.showPricesOnStore &&
        (actor.role === 'owner' || actor.permissions.manageProducts)
    );

    if (!hasImmediateControlKey && !nonTopNoticeThemeChanged && !showPricesChanged) {
      pendingSettingsAuditActorRef.current = actor;
      return new Promise<{ ok: boolean; error?: string }>((resolve) => {
        pendingSettingsWaitersRef.current.push(resolve);
        if (settingsDebounceTimerRef.current !== null) {
          window.clearTimeout(settingsDebounceTimerRef.current);
        }
        settingsDebounceTimerRef.current = window.setTimeout(() => {
          settingsDebounceTimerRef.current = null;
          void flushPendingDebouncedSettings();
        }, 650);
      });
    }

    if (settingsDebounceTimerRef.current !== null) {
      window.clearTimeout(settingsDebounceTimerRef.current);
      settingsDebounceTimerRef.current = null;
    }
    const pendingWaiters = pendingSettingsWaitersRef.current;
    pendingSettingsWaitersRef.current = [];
    pendingSettingsAuditActorRef.current = null;

    const flushRes = await writeSettingsDocSerialized(actor);
    pendingWaiters.forEach((resolve) => resolve(flushRes));
    if (!flushRes.ok) {
      return flushRes;
    }

    if (showPricesChanged) {
      const showPrices = Boolean(partial.theme?.showPricesOnStore);
      const priceSyncOps = rawProducts.map((p) => (batch: WriteBatch) => {
        const resolvedPrice =
          privatePricingMap[p.id] !== undefined ? privatePricingMap[p.id] : p.internalPrice;
        batch.update(doc(db, 'products', p.id), {
          internalPrice: showPrices ? resolvedPrice : 0,
        });
      });
      if (priceSyncOps.length > 0) {
        await commitBatchedOps(priceSyncOps).catch((syncErr) => {
          console.warn('Public price visibility sync notice:', syncErr);
          recordAppError({
            source: 'firestore',
            code: (syncErr as { code?: string })?.code,
            messageAr: 'تعذر مزامنة إظهار/إخفاء الأسعار لكل المنتجات',
            details: syncErr instanceof Error ? syncErr.message : String(syncErr),
          });
        });
      }
    }

    return { ok: true };
  };

  const saveFaq = async (faq: FaqItem): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const clean = stripUndefined(faq);
    try {
      await setDoc(doc(db, 'faqs', faq.id), clean);
      setFaqs((prev) => {
        const exists = prev.some((f) => f.id === faq.id);
        const next = exists ? prev.map((f) => (f.id === faq.id ? clean : f)) : [...prev, clean];
        persistSnapshotToLocalCatalog({ faqs: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'إدارة الأسئلة الشائعة', `حفظ سؤال: ${faq.question}`);
      return { ok: true };
    } catch (err) {
      console.error('saveFaq error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const deleteFaq = async (faqId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    try {
      await deleteDoc(doc(db, 'faqs', faqId));
      setFaqs((prev) => {
        const next = prev.filter((f) => f.id !== faqId);
        persistSnapshotToLocalCatalog({ faqs: next });
        return next;
      });
      await touchCatalogUpdatedAt();
      await writeAuditLog(actor, 'حذف سؤال شائع', 'تم حذف سؤال من مركز المساعدة');
      return { ok: true };
    } catch (err) {
      console.error('deleteFaq error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const moderateReview = async (
    reviewId: string,
    decision: 'approved' | 'rejected'
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = reviews.find((r) => r.id === reviewId);
    if (!actor || !target) return { ok: false, error: 'لم يتم العثور على التقييم' };
    try {
      const revRef = doc(db, 'reviews', reviewId);
      const existingSnap = await getDoc(revRef);
      const serverCreatedAt = existingSnap.exists()
        ? existingSnap.data().serverCreatedAt ?? serverTimestamp()
        : serverTimestamp();
      await setDoc(revRef, stripUndefined({ ...target, status: decision, serverCreatedAt }));
      await touchCatalogUpdatedAt();
      await writeAuditLog(
        actor,
        'مراجعة تقييم عميل',
        `تم ${decision === 'approved' ? 'اعتماد ونشر' : 'رفض'} تقييم العميل`
      );
      return { ok: true };
    } catch (err) {
      console.error('moderateReview error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const updateComplaintStatus = async (
    complaintId: string,
    status: ComplaintSuggestion['status'],
    adminReply?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = complaints.find((c) => c.id === complaintId);
    if (!actor || !target) return { ok: false, error: 'لم يتم العثور على الشكوى' };
    try {
      const compRef = doc(db, 'complaints', complaintId);
      const existingSnap = await getDoc(compRef);
      const serverCreatedAt = existingSnap.exists()
        ? existingSnap.data().serverCreatedAt ?? serverTimestamp()
        : serverTimestamp();
      await setDoc(
        compRef,
        stripUndefined({
          ...target,
          status,
          adminReply: adminReply ?? target.adminReply,
          serverCreatedAt,
        })
      );
      await writeAuditLog(actor, 'متابعة الشكاوى والمقترحات', `تحديث الحالة إلى: ${status}`);
      return { ok: true };
    } catch (err) {
      console.error('updateComplaintStatus error:', err);
      return { ok: false, error: classifyFirebaseError(err).messageAr };
    }
  };

  const updateReturnRequestDetails = async (
    requestId: string,
    updates: {
      status?: ReturnRequestStatus;
      assignedStaffId?: string;
      assignedStaffName?: string;
      adminNote?: string;
      returnedItems?: ReturnedProductEntry[];
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const target = returnRequests.find((r) => r.id === requestId);
    if (!actor || !target) return { ok: false, error: 'لم يتم العثور على طلب الاسترجاع' };
    const summaryProductName = updates.returnedItems
      ? updates.returnedItems.map((it) => `${it.productName} (×${it.quantity})`).join('، ')
      : target.productName;
    const nextReq: ReturnRequest = {
      ...target,
      status: updates.status ?? target.status,
      assignedStaffId:
        updates.assignedStaffId !== undefined ? updates.assignedStaffId : target.assignedStaffId,
      assignedStaffName:
        updates.assignedStaffName !== undefined
          ? updates.assignedStaffName
          : target.assignedStaffName,
      adminNote: updates.adminNote !== undefined ? updates.adminNote : target.adminNote,
      returnedItems: updates.returnedItems ?? target.returnedItems,
      productName: summaryProductName || target.productName,
      updatedAt: new Date().toISOString(),
    };

    const trackingKey = `${target.returnCode}_${target.customerPhone.replace(/[^0-9]/g, '')}`;
    try {
      const retRef = doc(db, 'return_requests', requestId);
      const existingSnap = await getDoc(retRef);
      const serverCreatedAt = existingSnap.exists()
        ? existingSnap.data().serverCreatedAt ?? serverTimestamp()
        : serverTimestamp();
      const batch = writeBatch(db);
      batch.set(retRef, stripUndefined({ ...nextReq, serverCreatedAt }));
      batch.set(doc(db, 'return_tracking', trackingKey), buildReturnTrackingPayload(nextReq));
      await batch.commit();
      await writeAuditLog(
        actor,
        'تحديث ملف مرتجع / استبدال',
        `تحديث طلب ${target.returnCode} (${nextReq.status}${
          updates.assignedStaffName ? ` · المسؤول: ${updates.assignedStaffName}` : ''
        })`
      );
      return { ok: true };
    } catch (error) {
      console.error('updateReturnRequestDetails error:', error);
      return { ok: false, error: classifyFirebaseError(error).messageAr };
    }
  };

  const updateReturnRequestStatus = async (
    requestId: string,
    status: ReturnRequestStatus,
    adminNote?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    return updateReturnRequestDetails(requestId, { status, adminNote });
  };

  const createStaffReturnRequest = (payload: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    requestType: 'استبدال' | 'استرجاع';
    reason: string;
    returnedItems: ReturnedProductEntry[];
    assignedStaffId?: string;
    adminNote?: string;
  }) => {
    const actor = currentStaff;
    const assignedUser = payload.assignedStaffId
      ? staffUsers.find((u) => u.id === payload.assignedStaffId)
      : actor ?? undefined;
    const codeNum = `${String(Date.now()).slice(-4)}${Math.floor(10 + Math.random() * 89)}`;
    const phoneClean = payload.customerPhone.replace(/[^0-9]/g, '');
    const summaryName = payload.returnedItems
      .map((it) => `${it.productName} (×${it.quantity})`)
      .join('، ');
    const id = `ret-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const entry: ReturnRequest = {
      id,
      returnCode: `RET-${codeNum}`,
      orderNumber: payload.orderNumber.trim().toUpperCase(),
      customerName: payload.customerName.trim(),
      customerPhone: phoneClean,
      productName: summaryName,
      returnedItems: payload.returnedItems,
      requestType: payload.requestType,
      reason: payload.reason.trim(),
      status: 'قيد المراجعة',
      assignedStaffId: assignedUser?.id,
      assignedStaffName: assignedUser?.name,
      adminNote: payload.adminNote?.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const trackingKey = `${entry.returnCode}_${phoneClean}`;
    void (async () => {
      try {
        const batch = writeBatch(db);
        batch.set(
          doc(db, 'return_requests', id),
          stripUndefined({ ...entry, serverCreatedAt: serverTimestamp() })
        );
        batch.set(doc(db, 'return_tracking', trackingKey), buildReturnTrackingPayload(entry));
        await batch.commit();
        if (actor) {
          await writeAuditLog(
            actor,
            'تسجيل طلب مرتجع من الإدارة',
            `تسجيل ${entry.returnCode} لطلب ${entry.orderNumber} (${entry.requestType})`
          );
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `return_requests/${id}`);
      }
    })();

    return entry;
  };

  const restockReturnedItem = async (
    requestId: string,
    itemIndex: number
  ): Promise<{ ok: boolean; message: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, message: 'يرجى تسجيل الدخول أولاً' };
    if (
      actor.role !== 'owner' &&
      !actor.permissions.manageOrders &&
      !actor.permissions.manageDelivery
    ) {
      return { ok: false, message: 'ليس لديك صلاحية إعادة المرتجع للمخزون' };
    }

    const req = returnRequests.find((r) => r.id === requestId);
    const localItem = req?.returnedItems[itemIndex];
    if (!req || !localItem) return { ok: false, message: 'لم يتم العثور على الصنف المرتجع' };
    if (localItem.restocked) {
      return { ok: false, message: 'تمت إعادة هذه الكمية للمخزون مسبقًا' };
    }

    const matchedProduct =
      (localItem.productId && products.find((p) => p.id === localItem.productId)) ||
      products.find((p) => p.name.trim() === localItem.productName.trim());

    if (!matchedProduct) {
      return {
        ok: false,
        message: 'لم يتم ربط الصنف بمنتج في الكتالوج، يرجى اختياره من القائمة لإرجاع رصيده.',
      };
    }

    const retRef = doc(db, 'return_requests', requestId);
    const prodRef = doc(db, 'products', matchedProduct.id);

    try {
      let restockedQty = localItem.quantity;
      let restockedProdName = matchedProduct.name;
      let restockedReturnCode = req.returnCode;

      await runTransaction(db, async (tx) => {
        const retSnap = await tx.get(retRef);
        const prodSnap = await tx.get(prodRef);

        if (!retSnap.exists()) throw new Error('RETURN_NOT_FOUND');
        if (!prodSnap.exists()) throw new Error('PRODUCT_NOT_FOUND');

        const freshReq = retSnap.data() as ReturnRequest & { serverCreatedAt?: unknown };
        const freshItem = freshReq.returnedItems[itemIndex];
        if (!freshItem) throw new Error('ITEM_NOT_FOUND');
        if (freshItem.restocked) throw new Error('ALREADY_RESTOCKED');

        const freshProd = prodSnap.data() as Product;
        restockedQty = freshItem.quantity;
        restockedProdName = freshProd.name;
        restockedReturnCode = freshReq.returnCode;

        const nextQty = freshProd.stockQty + freshItem.quantity;
        const nextAvail = computeProductAvailability(nextQty, freshProd.lowStockThreshold);

        const nextReq: ReturnRequest = {
          ...freshReq,
          returnedItems: freshReq.returnedItems.map((it, idx) =>
            idx === itemIndex ? { ...it, productId: freshProd.id, restocked: true } : it
          ),
          updatedAt: new Date().toISOString(),
        };
        const trackingKey = `${freshReq.returnCode}_${freshReq.customerPhone.replace(/[^0-9]/g, '')}`;

        tx.update(prodRef, {
          stockQty: nextQty,
          availability: nextAvail,
        });
        tx.set(
          retRef,
          stripUndefined({
            ...nextReq,
            serverCreatedAt: freshReq.serverCreatedAt ?? serverTimestamp(),
          })
        );
        tx.set(doc(db, 'return_tracking', trackingKey), buildReturnTrackingPayload(nextReq));
      });

      await writeAuditLog(
        actor,
        'إعادة منتج مرتجع للمخزون',
        `إضافة (${restockedQty}) من ${restockedProdName} للمخزون من المرتجع ${restockedReturnCode}`
      );
      return {
        ok: true,
        message: `تمت إضافة ${restockedQty} قطعة إلى رصيد «${restockedProdName}» بنجاح.`,
      };
    } catch (error) {
      if (error instanceof Error) {
        if (error.message === 'ALREADY_RESTOCKED') {
          return { ok: false, message: 'تمت إعادة هذه الكمية للمخزون مسبقًا' };
        }
        if (error.message === 'PRODUCT_NOT_FOUND') {
          return { ok: false, message: 'لم يعد المنتج موجودًا في قاعدة البيانات' };
        }
        if (error.message === 'RETURN_NOT_FOUND' || error.message === 'ITEM_NOT_FOUND') {
          return { ok: false, message: 'لم يتم العثور على طلب أو بند المرتجع' };
        }
      }
      handleFirestoreError(error, OperationType.WRITE, `return_requests/${requestId}`);
    }
  };

  // ==================== Notifications State ====================

  const persistNotificationState = (nextRead: string[], nextDismissed: string[]) => {
    if (!currentStaff) return;
    const usernameKey = normalizeStaffUsername(currentStaff.username || currentStaff.id);
    void setDoc(doc(db, 'staff_notification_state', usernameKey), {
      readNotificationIds: nextRead.slice(-500),
      dismissedNotificationIds: nextDismissed.slice(-500),
      updatedAt: serverTimestamp(),
    }).catch((err) =>
      handleFirestoreError(err, OperationType.WRITE, `staff_notification_state/${usernameKey}`)
    );
  };

  const markNotificationRead = (notificationId: string) => {
    if (readNotificationIds.includes(notificationId)) return;
    const nextRead = [...readNotificationIds, notificationId];
    setReadNotificationIds(nextRead);
    persistNotificationState(nextRead, dismissedNotificationIds);
  };

  const dismissNotification = (notificationId: string) => {
    if (dismissedNotificationIds.includes(notificationId)) return;
    const nextDismissed = [...dismissedNotificationIds, notificationId];
    setDismissedNotificationIds(nextDismissed);
    persistNotificationState(readNotificationIds, nextDismissed);
  };

  // ==================== Staff RBAC & Credential Management (Owner Only) ====================

  const createStaffAccount = async (payload: {
    name: string;
    username: string;
    password: string;
    role: StaffRole;
    permissions: StaffPermissions;
  }): Promise<{ ok: boolean; error?: string; username?: string }> => {
    const actor = currentStaff;
    if (!actor || actor.role !== 'owner') {
      return { ok: false, error: 'إنشاء حسابات الموظفين صلاحية حصرية للمالك فقط' };
    }
    const cleanName = payload.name.trim();
    const cleanUsername = normalizeStaffUsername(payload.username);
    if (cleanName.length < 2) {
      return { ok: false, error: 'يرجى إدخال الاسم الكامل للموظف.' };
    }
    if (!isValidStaffUsername(cleanUsername)) {
      return {
        ok: false,
        error:
          'اسم المستخدم يجب أن يكون بالإنجليزية (3 إلى 40 حرفًا: حروف صغيرة أو أرقام أو . _ - بدون مسافات أو @).',
      };
    }
    if (payload.password.length < 8) {
      return { ok: false, error: 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل.' };
    }
    if (
      staffUsers.some((u) => normalizeStaffUsername(u.username || u.id) === cleanUsername)
    ) {
      return { ok: false, error: 'اسم المستخدم مسجل بالفعل، يرجى اختيار اسم مستخدم آخر.' };
    }

    try {
      const existingDir = await getDoc(doc(db, 'staff_login_directory', cleanUsername));
      if (existingDir.exists()) {
        return { ok: false, error: 'اسم المستخدم مسجل بالفعل، يرجى اختيار اسم مستخدم آخر.' };
      }

      const authEmailAlias = buildStaffAuthAlias(cleanUsername, 1);
      const newUid = await createStaffAuthCredential(authEmailAlias, payload.password);
      const targetRole: StaffRole = payload.role;
      const nowIso = new Date().toISOString();

      const newStaff: StaffUser = {
        id: cleanUsername,
        username: cleanUsername,
        name: cleanName,
        role: targetRole,
        isActive: true,
        permissions:
          targetRole === 'owner'
            ? { ...OWNER_PERMS }
            : { ...payload.permissions, manageStaff: false },
        authUid: newUid,
        authEmailAlias,
        credentialVersion: 1,
        passwordUpdatedAt: nowIso,
        createdAt: nowIso,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'staff_uid_map', newUid), {
        username: cleanUsername,
        updatedAt: nowIso,
      });
      batch.set(doc(db, 'staff_login_directory', cleanUsername), {
        username: cleanUsername,
        authEmailAlias,
      });
      batch.set(doc(db, 'staff_users', cleanUsername), stripUndefined(newStaff));
      await batch.commit();

      await writeAuditLog(
        actor,
        targetRole === 'owner' ? 'إضافة مالك شريك (Owner)' : 'إضافة موظف / مدير',
        `إضافة (${cleanName} - ${cleanUsername}) بدور (${targetRole})`,
        true
      );
      return { ok: true, username: cleanUsername };
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      if (raw.includes('auth/')) {
        return { ok: false, error: mapFirebaseAuthError(error) };
      }
      return {
        ok: false,
        error: 'تعذر حفظ الحساب الجديد على الخادم. تأكد من صلاحيات المالك ونشر قواعد الأمان.',
      };
    }
  };

  const updateStaffAccount = async (
    staffId: string,
    updates: {
      name?: string;
      role?: StaffRole;
      isActive?: boolean;
      permissions?: StaffPermissions;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor || actor.role !== 'owner') {
      return { ok: false, error: 'تعديل حسابات الموظفين والملاك صلاحية حصرية للمالك فقط' };
    }
    const targetUser = staffUsers.find((u) => u.id === staffId || u.username === staffId);
    if (!targetUser) {
      return { ok: false, error: 'الحساب غير موجود' };
    }
    const usernameKey = normalizeStaffUsername(targetUser.username || targetUser.id);
    const isTargetPrimaryOwner = Boolean(primaryOwnerUid && targetUser.authUid === primaryOwnerUid);
    const isSelf = Boolean(actor.authUid && targetUser.authUid === actor.authUid);
    if (isTargetPrimaryOwner && !isSelf) {
      return { ok: false, error: 'حساب المالك المؤسس محمي ولا يمكن تعديله من حساب آخر.' };
    }
    if (
      isSelf &&
      ((updates.role && updates.role !== 'owner') || updates.isActive === false)
    ) {
      return { ok: false, error: 'لا يمكنك تخفيض صلاحية حسابك الحالي أو إيقافه.' };
    }
    if (!targetUser.authUid || !targetUser.authEmailAlias) {
      return { ok: false, error: 'يرجى تعيين كلمة مرور جديدة لهذا الحساب أولاً لاستكمال ترحيله.' };
    }

    const safeRole: StaffRole = updates.role ?? targetUser.role;
    const nextPermissions =
      safeRole === 'owner'
        ? { ...OWNER_PERMS }
        : updates.permissions
        ? { ...updates.permissions, manageStaff: false }
        : { ...targetUser.permissions, manageStaff: false };
    const nextPayload: StaffUser = stripUndefined({
      id: usernameKey,
      username: usernameKey,
      name: updates.name !== undefined && updates.name.trim() ? updates.name.trim() : targetUser.name,
      role: safeRole,
      isActive: updates.isActive ?? targetUser.isActive,
      permissions: nextPermissions,
      authUid: targetUser.authUid,
      authEmailAlias: targetUser.authEmailAlias,
      credentialVersion: targetUser.credentialVersion ?? 1,
      passwordUpdatedAt: targetUser.passwordUpdatedAt,
      createdAt: targetUser.createdAt,
      lastLoginAt: targetUser.lastLoginAt,
    });
    try {
      await setDoc(doc(db, 'staff_users', usernameKey), nextPayload);
      await writeAuditLog(
        actor,
        'تحديث بيانات وصلاحيات حساب',
        `تحديث حساب (${nextPayload.name} - ${usernameKey}) بدور (${safeRole}) بواسطة المالك`,
        true
      );
      return { ok: true };
    } catch (error) {
      console.error('Staff update error:', error);
      return {
        ok: false,
        error: 'تعذر تحديث بيانات الحساب من قواعد الأمان.',
      };
    }
  };

  const resetStaffPassword = async (
    staffId: string,
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor || actor.role !== 'owner') {
      return { ok: false, error: 'إعادة تعيين كلمات المرور صلاحية حصرية للمالك فقط' };
    }
    if (newPassword.length < 8) {
      return { ok: false, error: 'كلمة المرور الجديدة يجب أن تتكون من 8 أحرف على الأقل.' };
    }
    const targetUser = staffUsers.find((u) => u.id === staffId || u.username === staffId);
    if (!targetUser) {
      return { ok: false, error: 'الحساب غير موجود' };
    }
    if (targetUser.authUid === actor.authUid) {
      return { ok: false, error: 'لتغيير كلمة مرورك استخدم نموذج «تغيير كلمة مرور المالك».' };
    }
    if (primaryOwnerUid && targetUser.authUid === primaryOwnerUid) {
      return { ok: false, error: 'حساب المالك المؤسس محمي ولا يمكن تغيير كلمة مروره من حساب آخر.' };
    }

    const usernameKey = normalizeStaffUsername(targetUser.username || targetUser.id);
    const nextVersion = (targetUser.credentialVersion ?? 1) + 1;
    const nextAlias = buildStaffAuthAlias(usernameKey, nextVersion);
    const nowIso = new Date().toISOString();

    try {
      const newUid = await createStaffAuthCredential(nextAlias, newPassword);
      const nextPayload: StaffUser = stripUndefined({
        ...targetUser,
        id: usernameKey,
        username: usernameKey,
        authUid: newUid,
        authEmailAlias: nextAlias,
        credentialVersion: nextVersion,
        passwordUpdatedAt: nowIso,
      });

      const batch = writeBatch(db);
      batch.set(doc(db, 'staff_uid_map', newUid), {
        username: usernameKey,
        updatedAt: nowIso,
      });
      batch.set(doc(db, 'staff_login_directory', usernameKey), {
        username: usernameKey,
        authEmailAlias: nextAlias,
      });
      batch.set(doc(db, 'staff_users', usernameKey), nextPayload);
      if (targetUser.authUid && targetUser.authUid !== newUid) {
        batch.delete(doc(db, 'staff_uid_map', targetUser.authUid));
      }
      await batch.commit();

      await writeAuditLog(
        actor,
        'إعادة تعيين كلمة مرور موظف',
        `قام المالك بتعيين كلمة مرور جديدة للحساب (${targetUser.name} - ${usernameKey}) وإبطال الجلسة السابقة`,
        true
      );
      return { ok: true };
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      if (raw.includes('auth/')) {
        return { ok: false, error: mapFirebaseAuthError(error) };
      }
      return {
        ok: false,
        error: 'تعذر إعادة تعيين كلمة المرور على الخادم.',
      };
    }
  };

  const changeOwnPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const fbUser = auth.currentUser;
    if (!actor || !fbUser || !fbUser.email) {
      return { ok: false, error: 'غير مسجل الدخول' };
    }
    if (actor.role !== 'owner') {
      return { ok: false, error: 'تغيير كلمة المرور الذاتي متاح للملاك فقط' };
    }
    if (!currentPassword) {
      return { ok: false, error: 'يرجى إدخال كلمة المرور الحالية.' };
    }
    if (newPassword.length < 8) {
      return { ok: false, error: 'كلمة المرور الجديدة يجب أن تتكون من 8 أحرف على الأقل.' };
    }
    if (currentPassword === newPassword) {
      return { ok: false, error: 'كلمة المرور الجديدة يجب أن تختلف عن الحالية.' };
    }

    const usernameKey = normalizeStaffUsername(actor.username || actor.id);
    const nowIso = new Date().toISOString();
    try {
      const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
      await reauthenticateWithCredential(fbUser, cred);
      await updatePassword(fbUser, newPassword);

      const nextVersion = (actor.credentialVersion ?? 1) + 1;
      await updateDoc(doc(db, 'staff_users', usernameKey), {
        credentialVersion: nextVersion,
        passwordUpdatedAt: nowIso,
      });

      await writeAuditLog(
        actor,
        'تغيير كلمة مرور المالك',
        `قام المالك بتحديث كلمة المرور الخاصة بحسابه (${usernameKey})`,
        true
      );
      return { ok: true };
    } catch (error) {
      return { ok: false, error: mapFirebaseAuthError(error) };
    }
  };

  const removeOwnOwnerAccount = async (
    currentPassword: string,
    successorOwnerId?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    const fbUser = auth.currentUser;
    if (!actor || !fbUser || !fbUser.email) {
      return { ok: false, error: 'غير مسجل الدخول' };
    }
    if (actor.role !== 'owner') {
      return { ok: false, error: 'إزالة الحساب الذاتية متاحة لحسابات الملاك فقط.' };
    }
    if (!currentPassword) {
      return { ok: false, error: 'يرجى إدخال كلمة المرور الحالية لتأكيد إزالة حسابك.' };
    }

    const otherActiveOwners = staffUsers.filter(
      (u) =>
        u.role === 'owner' &&
        u.isActive &&
        u.authUid &&
        u.authUid !== fbUser.uid
    );
    if (otherActiveOwners.length === 0) {
      return {
        ok: false,
        error:
          'لا يمكن إزالة آخر حساب مالك نشط في الموقع. أضف أو فعّل حساب «مالك شريك» آخر أولاً حتى لا ينقطع التحكم بالإدارة.',
      };
    }

    const usernameKey = normalizeStaffUsername(actor.username || actor.id);

    try {
      const claimRef = doc(db, 'system_bootstrap', 'owner_claim');
      const claimSnap = await getDocWithRetry(claimRef);
      const claimData = claimSnap.exists()
        ? (claimSnap.data() as { claimed?: boolean; ownerUid?: string; claimedAt?: string })
        : null;
      const isPrimaryOwner = Boolean(claimData?.ownerUid && claimData.ownerUid === fbUser.uid);

      let targetSuccessor: StaffUser | undefined;
      if (isPrimaryOwner) {
        targetSuccessor = successorOwnerId
          ? otherActiveOwners.find(
              (u) => u.id === successorOwnerId || u.username === successorOwnerId
            )
          : otherActiveOwners.length === 1
          ? otherActiveOwners[0]
          : undefined;
        if (!targetSuccessor || !targetSuccessor.authUid) {
          return {
            ok: false,
            error:
              'بصفتك المالك المؤسس، يرجى اختيار المالك الشريك النشط الذي ستنتقل إليه الصلاحية الرئيسية قبل حذف حسابك.',
          };
        }
      }

      const cred = EmailAuthProvider.credential(fbUser.email, currentPassword);
      await reauthenticateWithCredential(fbUser, cred);

      isSelfDeletingRef.current = true;
      const nowIso = new Date().toISOString();
      const batch = writeBatch(db);

      if (isPrimaryOwner && targetSuccessor?.authUid) {
        batch.update(claimRef, {
          claimed: true,
          ownerUid: targetSuccessor.authUid,
          claimedAt:
            typeof claimData?.claimedAt === 'string' && claimData.claimedAt.length <= 64
              ? claimData.claimedAt
              : nowIso,
        });
      }

      batch.delete(doc(db, 'staff_users', usernameKey));
      batch.delete(doc(db, 'staff_login_directory', usernameKey));
      batch.delete(doc(db, 'staff_uid_map', fbUser.uid));

      const auditId = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      batch.set(
        doc(db, 'audit_log', auditId),
        stripUndefined({
          id: auditId,
          actorName: (actor.name || 'مالك').slice(0, 120),
          actorUsername: usernameKey.slice(0, 64),
          actorRole: (actor.role || 'owner').slice(0, 40),
          action: isPrimaryOwner
            ? 'نقل الملكية الرئيسية وإزالة حساب المالك ذاتيًا'
            : 'إزالة حساب مالك شريك ذاتيًا',
          details: isPrimaryOwner && targetSuccessor
            ? `قام (${usernameKey}) بنقل الملكية الرئيسية إلى (${targetSuccessor.username}) وحذف حسابه من الإدارة والمصادقة`
            : `قام المالك (${usernameKey}) بإزالة حسابه من الإدارة والمصادقة`,
          timestamp: nowIso,
          serverTimestamp: serverTimestamp(),
          isSecurityEvent: true,
        })
      );

      await batch.commit();

      if (isPrimaryOwner && targetSuccessor?.authUid) {
        setPrimaryOwnerUid(targetSuccessor.authUid);
      }

      try {
        await deleteUser(fbUser);
      } catch {
        await signOut(auth).catch(() => {});
      }

      setAuthError(null);
      setCurrentStaff(null);
      return { ok: true };
    } catch (error) {
      isSelfDeletingRef.current = false;
      const raw = error instanceof Error ? error.message : String(error);
      if (raw.includes('auth/')) {
        return { ok: false, error: mapFirebaseAuthError(error) };
      }
      return {
        ok: false,
        error: 'تعذر إتمام إزالة الحساب. تأكد من كلمة المرور الحالية أو صلاحية المالك الشريك البديل.',
      };
    } finally {
      window.setTimeout(() => {
        isSelfDeletingRef.current = false;
      }, 800);
    }
  };

  const deleteStaffAccount = async (staffId: string): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor || actor.role !== 'owner') {
      return { ok: false, error: 'حذف الحسابات صلاحية حصرية للمالك فقط' };
    }
    const target = staffUsers.find((u) => u.id === staffId || u.username === staffId);
    if (!target) return { ok: false, error: 'الحساب غير موجود' };
    const usernameKey = normalizeStaffUsername(target.username || target.id);
    if (target.authUid && actor.authUid && target.authUid === actor.authUid) {
      return { ok: false, error: 'لا يمكنك حذف حسابك المسجل الدخول حاليًا.' };
    }
    if (primaryOwnerUid && target.authUid === primaryOwnerUid) {
      return { ok: false, error: 'لا يمكن حذف حساب المالك المؤسس.' };
    }

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'staff_users', usernameKey));
      batch.delete(doc(db, 'staff_login_directory', usernameKey));
      if (target.authUid) {
        batch.delete(doc(db, 'staff_uid_map', target.authUid));
      }
      await batch.commit();

      await writeAuditLog(
        actor,
        'حذف حساب موظف',
        `حذف المالك حساب (${target.name} - ${usernameKey}) وإلغاء جميع صلاحيات دخوله نهائيًا`,
        true
      );
      return { ok: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `staff_users/${usernameKey}`);
    }
  };

  const updateOwnProfile = async (payload: { name: string }) => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'غير مسجل الدخول' };
    if (actor.role !== 'owner') {
      return { ok: false, error: 'تعديل اسم العرض متاح للمالك الرئيسي فقط' };
    }
    const usernameKey = normalizeStaffUsername(actor.username || actor.id);
    const cleanName = payload.name.trim() || actor.name;
    try {
      await updateDoc(doc(db, 'staff_users', usernameKey), { name: cleanName });
      setCurrentStaff((prev) => (prev ? { ...prev, name: cleanName } : prev));
      await writeAuditLog(actor, 'تحديث الاسم الشخصي للمالك', `تحديث الاسم إلى (${cleanName})`, true);
      return { ok: true };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `staff_users/${usernameKey}`);
    }
  };

  // ==================== Backup Verification, Snapshots & Restore ====================

  const exportJsonBackup = () => {
    const cleanStrip = <T extends Record<string, unknown>>(item: T) => {
      const { serverCreatedAt: _s, ...rest } = item;
      return rest;
    };
    return JSON.stringify(
      {
        categories,
        products: products.map(({ originalImageUrl: _orig, ...rest }) => rest),
        banners,
        zones,
        coupons,
        orders: orders.map((o) => cleanStrip(o as unknown as Record<string, unknown>)),
        reviews: reviews.map((r) => cleanStrip(r as unknown as Record<string, unknown>)),
        complaints: complaints.map((c) => cleanStrip(c as unknown as Record<string, unknown>)),
        returnRequests: returnRequests.map((r) => cleanStrip(r as unknown as Record<string, unknown>)),
        faqs,
        settings,
      },
      null,
      2
    );
  };

  const verifyBackupJson = (jsonString: string): BackupVerificationReport =>
    verifyBackupPayload(jsonString, products);

  const importJsonBackup = async (
    jsonString: string,
    scope: BackupRestoreScope = 'all'
  ): Promise<{ ok: boolean; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول بصلاحية الإدارة أولاً' };
    const isOwner = actor.role === 'owner';
    if (scope === 'all' && !isOwner) {
      return { ok: false, error: 'الاستعادة الكاملة للنظام متاحة للمالك الرئيسي فقط' };
    }
    if (scope === 'products' && !isOwner && !actor.permissions.manageProducts) {
      return { ok: false, error: 'ليس لديك صلاحية استعادة المنتجات والأقسام' };
    }
    if (scope === 'orders' && !isOwner && !actor.permissions.manageOrders) {
      return { ok: false, error: 'ليس لديك صلاحية استعادة الطلبات والمرتجعات' };
    }
    if (
      scope === 'settings' &&
      !isOwner &&
      !actor.permissions.manageHomepage &&
      !actor.permissions.manageDelivery
    ) {
      return { ok: false, error: 'ليس لديك صلاحية استعادة الإعدادات' };
    }

    const check = verifyBackupJson(jsonString);
    if (!check.valid) {
      return { ok: false, error: check.errors[0] || 'صيغة ملف النسخة الاحتياطية غير صالحة' };
    }

    try {
      // Auto-capture pre-restore rollback point locally + in cloud snapshots before mutating data
      const preRestoreFullJson = exportJsonBackup();
      try {
        localStorage.setItem(
          PRE_RESTORE_LOCAL_KEY,
          JSON.stringify({
            capturedAt: new Date().toISOString(),
            scope,
            payloadJson: preRestoreFullJson,
          })
        );
      } catch {
        // Ignore storage quota error
      }
      const preRestoreCompact = buildCompactCloudBackupJson();
      if (
        (isOwner || actor.permissions.manageDelivery || actor.permissions.manageHomepage) &&
        getUtf8ByteLength(preRestoreCompact) <= 480000
      ) {
        const preSnapId = `snap-prerestore-${Date.now()}`;
        const preSnap: BackupSnapshot = {
          id: preSnapId,
          label: `قبل الاستعادة (نقطة رجوع آمنة) — ${new Date().toLocaleString('ar-EG', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}`,
          kind: 'auto',
          createdAt: new Date().toISOString(),
          createdBy: actor.name,
          stats: {
            products: products.length,
            categories: categories.length,
            orders: orders.length,
            returns: returnRequests.length,
            complaints: complaints.length,
            staff: staffUsers.length,
          },
          payloadJson: preRestoreCompact,
        };
        await setDoc(doc(db, 'backup_snapshots', preSnapId), stripUndefined(preSnap)).catch(() => {});
      }

      const parsed = JSON.parse(jsonString) as Partial<PersistedState>;
      const baseOps: Array<(batch: WriteBatch) => void> = [];
      const trackingOps: Array<(batch: WriteBatch) => void> = [];
      const cleanupOps: Array<(batch: WriteBatch) => void> = [];
      const existingProductsMap = new Map(products.map((p) => [p.id, p]));
      const existingBannersMap = new Map(banners.map((b) => [b.id, b]));
      const stripServerTs = <T extends Record<string, unknown>>(obj: T) => {
        const { serverCreatedAt: _s, ...rest } = obj;
        return rest;
      };
      const resolvedShowPrices = parsed.settings
        ? Boolean(mergeSettingsWithDefaults(parsed.settings).theme.showPricesOnStore)
        : Boolean(settingsRef.current.theme.showPricesOnStore);

      if (scope === 'all' || scope === 'products') {
        const nextCatIds = new Set<string>();
        for (const c of parsed.categories ?? []) {
          nextCatIds.add(c.id);
          baseOps.push((batch) => batch.set(doc(db, 'categories', c.id), stripUndefined(c)));
        }
        const nextProdIds = new Set<string>();
        const restoredNowIso = new Date().toISOString();
        for (const p of parsed.products ?? []) {
          nextProdIds.add(p.id);
          const prevProd = existingProductsMap.get(p.id);
          const resolvedImage = sanitizeImageForFirestore(p.imageUrl ?? prevProd?.imageUrl);
          const realPrice = Math.max(0, Number(p.internalPrice) || prevProd?.internalPrice || 0);
          baseOps.push((batch) =>
            batch.set(
              doc(db, 'products', p.id),
              stripUndefined({
                ...p,
                internalPrice: resolvedShowPrices ? realPrice : 0,
                imageUrl: resolvedImage,
                originalImageUrl: undefined,
              })
            )
          );
          baseOps.push((batch) =>
            batch.set(doc(db, 'product_pricing', p.id), {
              id: p.id,
              internalPrice: realPrice,
              updatedAt: restoredNowIso,
            })
          );
        }
        if (scope === 'all') {
          if (Array.isArray(parsed.categories)) {
            for (const c of categories) {
              if (!nextCatIds.has(c.id)) {
                cleanupOps.push((batch) => batch.delete(doc(db, 'categories', c.id)));
              }
            }
          }
          if (Array.isArray(parsed.products)) {
            for (const p of products) {
              if (!nextProdIds.has(p.id)) {
                cleanupOps.push((batch) => batch.delete(doc(db, 'products', p.id)));
                cleanupOps.push((batch) => batch.delete(doc(db, 'product_pricing', p.id)));
              }
            }
          }
        }
      }

      if (scope === 'all' || scope === 'settings') {
        if (parsed.settings) {
          const restoredSettings = stripUndefined(
            mergeSettingsWithDefaults({
              ...parsed.settings,
              catalogUpdatedAt: new Date().toISOString(),
            })
          );
          baseOps.push((batch) => batch.set(doc(db, 'settings', 'store'), restoredSettings));
        }
        const nextBannerIds = new Set<string>();
        for (const b of parsed.banners ?? []) {
          nextBannerIds.add(b.id);
          const prevBanner = existingBannersMap.get(b.id);
          const resolvedBannerImg = sanitizeImageForFirestore(b.imageUrl ?? prevBanner?.imageUrl);
          const resolvedMobileImg = sanitizeImageForFirestore(
            b.mobileImageUrl ?? prevBanner?.mobileImageUrl
          );
          baseOps.push((batch) =>
            batch.set(
              doc(db, 'banners', b.id),
              stripUndefined({
                ...b,
                imageUrl: resolvedBannerImg,
                mobileImageUrl: resolvedMobileImg,
              })
            )
          );
        }
        const nextZoneIds = new Set<string>();
        for (const z of parsed.zones ?? []) {
          nextZoneIds.add(z.id);
          baseOps.push((batch) => batch.set(doc(db, 'zones', z.id), stripUndefined(z)));
        }
        const nextFaqIds = new Set<string>();
        for (const f of parsed.faqs ?? []) {
          nextFaqIds.add(f.id);
          baseOps.push((batch) => batch.set(doc(db, 'faqs', f.id), stripUndefined(f)));
        }
        if (scope === 'all') {
          if (Array.isArray(parsed.banners)) {
            for (const b of banners) {
              if (!nextBannerIds.has(b.id)) {
                cleanupOps.push((batch) => batch.delete(doc(db, 'banners', b.id)));
              }
            }
          }
          if (Array.isArray(parsed.zones)) {
            for (const z of zones) {
              if (!nextZoneIds.has(z.id)) {
                cleanupOps.push((batch) => batch.delete(doc(db, 'zones', z.id)));
              }
            }
          }
          if (Array.isArray(parsed.faqs)) {
            for (const f of faqs) {
              if (!nextFaqIds.has(f.id)) {
                cleanupOps.push((batch) => batch.delete(doc(db, 'faqs', f.id)));
              }
            }
          }
        }
      }

      if (scope === 'all') {
        if (Array.isArray(parsed.coupons)) {
          const nextCouponCodes = new Set<string>();
          for (const coup of parsed.coupons) {
            const codeKey = coup.code.trim().toUpperCase();
            if (!codeKey) continue;
            nextCouponCodes.add(codeKey);
            baseOps.push((batch) =>
              batch.set(
                doc(db, 'coupons', codeKey),
                stripUndefined({ ...coup, id: codeKey, code: codeKey })
              )
            );
          }
          for (const c of coupons) {
            const codeKey = c.code.trim().toUpperCase();
            if (!nextCouponCodes.has(codeKey)) {
              cleanupOps.push((batch) => batch.delete(doc(db, 'coupons', codeKey)));
            }
          }
        }

        if (Array.isArray(parsed.reviews)) {
          const nextReviewIds = new Set<string>();
          for (const rev of parsed.reviews) {
            nextReviewIds.add(rev.id);
            const cleanRev = stripServerTs(rev as unknown as Record<string, unknown>);
            baseOps.push((batch) =>
              batch.set(
                doc(db, 'reviews', rev.id),
                stripUndefined({ ...cleanRev, serverCreatedAt: serverTimestamp() })
              )
            );
          }
          for (const rev of reviews) {
            if (!nextReviewIds.has(rev.id)) {
              cleanupOps.push((batch) => batch.delete(doc(db, 'reviews', rev.id)));
            }
          }
        }
      }

      if (scope === 'all' || scope === 'orders') {
        const nextOrderIds = new Set<string>();
        const phoneHistMap = new Map<string, string[]>();
        for (const o of parsed.orders ?? []) {
          nextOrderIds.add(o.id);
          const cleanOrder = stripServerTs(o as unknown as Record<string, unknown>);
          delete cleanOrder.trackingSecretHash;
          baseOps.push((batch) =>
            batch.set(
              doc(db, 'orders', o.id),
              stripUndefined({ ...cleanOrder, serverCreatedAt: serverTimestamp() })
            )
          );
          const phoneClean = o.customerPhone.replace(/[^0-9]/g, '');
          const tKey = o.trackingKey || `${o.orderNumber.toUpperCase()}_${phoneClean}`;
          trackingOps.push((batch) =>
            batch.set(doc(db, 'order_tracking', tKey), buildTrackingPayload({ ...o, trackingKey: tKey }))
          );
          if (phoneClean.length >= 10 && phoneClean.length <= 15) {
            const prev = phoneHistMap.get(phoneClean) ?? [];
            if (!prev.includes(o.orderNumber)) {
              phoneHistMap.set(phoneClean, [...prev, o.orderNumber].slice(0, 50));
            }
          }
        }
        for (const [phoneClean, orderNumbers] of phoneHistMap.entries()) {
          trackingOps.push((batch) =>
            batch.set(doc(db, 'phone_order_histories', phoneClean), {
              orderNumbers,
              updatedAt: serverTimestamp(),
            })
          );
        }

        const nextReturnIds = new Set<string>();
        for (const r of parsed.returnRequests ?? []) {
          nextReturnIds.add(r.id);
          const cleanRet = stripServerTs(r as unknown as Record<string, unknown>);
          baseOps.push((batch) =>
            batch.set(
              doc(db, 'return_requests', r.id),
              stripUndefined({ ...cleanRet, serverCreatedAt: serverTimestamp() })
            )
          );
          const rtKey = `${r.returnCode}_${r.customerPhone.replace(/[^0-9]/g, '')}`;
          trackingOps.push((batch) =>
            batch.set(doc(db, 'return_tracking', rtKey), buildReturnTrackingPayload(r))
          );
        }

        const nextComplaintIds = new Set<string>();
        for (const comp of parsed.complaints ?? []) {
          nextComplaintIds.add(comp.id);
          const cleanComp = stripServerTs(comp as unknown as Record<string, unknown>);
          baseOps.push((batch) =>
            batch.set(
              doc(db, 'complaints', comp.id),
              stripUndefined({ ...cleanComp, serverCreatedAt: serverTimestamp() })
            )
          );
        }

        if (scope === 'all') {
          if (Array.isArray(parsed.orders)) {
            for (const o of orders) {
              if (!nextOrderIds.has(o.id)) {
                const tKey =
                  o.trackingKey ||
                  `${o.orderNumber.toUpperCase()}_${o.customerPhone.replace(/[^0-9]/g, '')}`;
                cleanupOps.push((batch) => batch.delete(doc(db, 'orders', o.id)));
                cleanupOps.push((batch) => batch.delete(doc(db, 'order_tracking', tKey)));
              }
            }
          }
          if (Array.isArray(parsed.returnRequests)) {
            for (const r of returnRequests) {
              if (!nextReturnIds.has(r.id)) {
                const rtKey = `${r.returnCode}_${r.customerPhone.replace(/[^0-9]/g, '')}`;
                cleanupOps.push((batch) => batch.delete(doc(db, 'return_requests', r.id)));
                cleanupOps.push((batch) => batch.delete(doc(db, 'return_tracking', rtKey)));
              }
            }
          }
          if (Array.isArray(parsed.complaints)) {
            for (const c of complaints) {
              if (!nextComplaintIds.has(c.id)) {
                cleanupOps.push((batch) => batch.delete(doc(db, 'complaints', c.id)));
              }
            }
          }
        }
      }

      // Commit primary collections before tracking & cleanup so exists() checks always succeed
      await commitBatchedOps(baseOps);
      await commitBatchedOps(trackingOps);
      await commitBatchedOps(cleanupOps);
      await touchCatalogUpdatedAt();
      const totalOps = baseOps.length + trackingOps.length + cleanupOps.length;
      await writeAuditLog(
        actor,
        'استعادة نسخة احتياطية سحابية',
        `تم تنفيذ استعادة (${scope}) إلى قاعدة البيانات (${totalOps} عملية) بنجاح.`,
        true
      );
      return { ok: true };
    } catch (err) {
      console.error('importJsonBackup error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: `تعذرت استعادة النسخة الاحتياطية (${scope})`,
        details: err instanceof Error ? err.message : String(err),
      });
      return { ok: false, error: classified.messageAr };
    }
  };

  const createBackupSnapshot = async (
    label?: string,
    kind: 'auto' | 'manual' = 'manual'
  ): Promise<{ ok: boolean; snapshot?: BackupSnapshot; error?: string }> => {
    const actor = currentStaff;
    if (!actor) return { ok: false, error: 'يجب تسجيل الدخول أولاً' };
    const payloadJson = buildCompactCloudBackupJson();
    if (payloadJson.length > 495000 || getUtf8ByteLength(payloadJson) > 495000) {
      return {
        ok: false,
        error:
          'حجم البيانات يتجاوز حد اللقطة السحابية الواحدة (500KB). يرجى استخدام «تصدير JSON» لحفظ نسخة محلية كاملة.',
      };
    }

    const nowIso = new Date().toISOString();
    const snapId = `snap-${kind}-${Date.now()}`;
    const snap: BackupSnapshot = {
      id: snapId,
      label:
        label?.trim() ||
        `${kind === 'auto' ? 'نسخة دورية' : 'نسخة يدوية'} — ${new Date(nowIso).toLocaleString(
          'ar-EG'
        )}`,
      kind,
      createdAt: nowIso,
      createdBy: actor.name,
      stats: {
        products: products.length,
        categories: categories.length,
        orders: orders.length,
        returns: returnRequests.length,
        complaints: complaints.length,
        staff: staffUsers.length,
      },
      payloadJson,
    };

    try {
      await setDoc(doc(db, 'backup_snapshots', snapId), stripUndefined(snap));
      await writeAuditLog(
        actor,
        'إنشاء نسخة احتياطية سحابية',
        `تم حفظ لقطة احتياطية (${snap.label})`
      );
      return { ok: true, snapshot: snap };
    } catch (err) {
      console.error('createBackupSnapshot error:', err);
      const classified = classifyFirebaseError(err);
      recordAppError({
        source: 'firestore',
        code: classified.code,
        messageAr: 'تعذر حفظ اللقطة الاحتياطية على السحابة',
        details: err instanceof Error ? err.message : String(err),
      });
      return { ok: false, error: classified.messageAr };
    }
  };

  const restoreFromSnapshot = async (
    snapshotId: string,
    scope: BackupRestoreScope = 'all'
  ): Promise<{ ok: boolean; error?: string }> => {
    const target = backupSnapshots.find((s) => s.id === snapshotId);
    if (!target) return { ok: false, error: 'لم يتم العثور على النسخة المحفوظة' };
    return importJsonBackup(target.payloadJson, scope);
  };

  const deleteBackupSnapshot = (snapshotId: string) => {
    void deleteDoc(doc(db, 'backup_snapshots', snapshotId)).catch((err) =>
      handleFirestoreError(err, OperationType.DELETE, `backup_snapshots/${snapshotId}`)
    );
  };

  // ==================== Notifications Engine ====================

  const notifications = useMemo<AdminNotification[]>(() => {
    if (!currentStaff) return [];
    const list: AdminNotification[] = [];
    const now = Date.now();
    const delayMs = Math.max(15, settings.delayedOrderThresholdMinutes || 60) * 60 * 1000;

    for (const ord of orders) {
      if (ord.status === 'طلب جديد') {
        list.push({
          id: `notif-new-order-${ord.id}`,
          category: 'new_order',
          severity: 'high',
          title: `طلب جديد: ${ord.orderNumber}`,
          message: ord.zoneName?.trim()
            ? `العميل ${ord.customerName} (${ord.zoneName}) — ${ord.items.length} أصناف بانتظار المراجعة.`
            : `العميل ${ord.customerName} — ${ord.items.length} أصناف (بانتظار تحديد تكلفة التوصيل).`,
          createdAt: ord.createdAt,
          targetSection: 'orders',
          targetEntityId: ord.id,
          requiredPermissions: ['manageOrders'],
        });
      }
      const isClosed = ord.status === 'تم التسليم' || ord.status === 'ملغي';
      const ageMs = now - new Date(ord.createdAt).getTime();
      if (!isClosed && ageMs > delayMs) {
        const mins = Math.round(ageMs / 60000);
        list.push({
          id: `notif-delay-order-${ord.id}`,
          category: 'delayed_order',
          severity: 'high',
          title: `طلب تأخر عن موعده: ${ord.orderNumber}`,
          message: `مرّ ${mins} دقيقة على الطلب وحالته ما زالت «${ord.status}» — يرجى المتابعة.`,
          createdAt: ord.createdAt,
          targetSection: 'orders',
          targetEntityId: ord.id,
          requiredPermissions: ['manageOrders'],
        });
      }
    }

    for (const comp of complaints) {
      if (comp.status === 'جديد') {
        list.push({
          id: `notif-comp-${comp.id}`,
          category: 'new_complaint',
          severity: comp.type === 'شكوى' ? 'high' : 'medium',
          title: `${comp.type === 'شكوى' ? 'شكوى جديدة' : 'مقترح جديد'} من ${comp.customerName}`,
          message: comp.message,
          createdAt: comp.createdAt,
          targetSection: 'delivery',
          targetEntityId: comp.id,
          requiredPermissions: ['manageDelivery', 'manageReviews', 'manageOrders'],
        });
      }
    }

    for (const ret of returnRequests) {
      if (ret.status === 'جديد') {
        list.push({
          id: `notif-ret-${ret.id}`,
          category: 'new_return',
          severity: 'high',
          title: `طلب ${ret.requestType} جديد (${ret.returnCode})`,
          message: `طلب ${ret.orderNumber} — ${ret.productName} (${ret.customerName})`,
          createdAt: ret.createdAt,
          targetSection: 'returns',
          targetEntityId: ret.id,
          requiredPermissions: ['manageOrders', 'manageDelivery'],
        });
      }
    }

    for (const prod of products) {
      if (prod.stockQty <= prod.lowStockThreshold || prod.availability !== 'متوفر') {
        list.push({
          id: `notif-stock-${prod.id}-${prod.stockQty}`,
          category: 'low_stock',
          severity: prod.stockQty <= 0 || prod.availability === 'غير متوفر' ? 'high' : 'medium',
          title:
            prod.stockQty <= 0 || prod.availability === 'غير متوفر'
              ? `نفد من المخزون: ${prod.name}`
              : `منتج أوشك على النفاد: ${prod.name}`,
          message: `الكمية المتبقية: ${prod.stockQty} (الحد الأدنى للتنبيه: ${prod.lowStockThreshold})`,
          createdAt: prod.createdAt,
          targetSection: 'products',
          targetEntityId: prod.id,
          requiredPermissions: ['manageProducts'],
        });
      }
    }

    for (const prod of products) {
      if (prod.isOffer && prod.offerExpiresAt && new Date(prod.offerExpiresAt).getTime() <= now) {
        list.push({
          id: `notif-offer-exp-prod-${prod.id}-${prod.offerExpiresAt}`,
          category: 'expired_offer',
          severity: 'medium',
          title: `انتهى عرض المنتج: ${prod.name}`,
          message: 'انتهت مدة العرض المحددة (3 أيام) ويمكنك تجديده أو إيقافه من قسم العروض.',
          createdAt: prod.offerExpiresAt,
          targetSection: 'offers',
          targetEntityId: prod.id,
          requiredPermissions: ['manageOffers'],
        });
      }
    }

    for (const ban of banners) {
      if (
        ban.isOfferBanner &&
        ban.isActive &&
        ban.offerExpiresAt &&
        new Date(ban.offerExpiresAt).getTime() <= now
      ) {
        list.push({
          id: `notif-offer-exp-ban-${ban.id}-${ban.offerExpiresAt}`,
          category: 'expired_offer',
          severity: 'medium',
          title: `انتهى عرض البانر: ${ban.title}`,
          message: 'انتهت مدة بانر العرض، يرجى تجديده لـ 3 أيام أو إيقافه.',
          createdAt: ban.offerExpiresAt,
          targetSection: 'homepage',
          targetEntityId: ban.id,
          requiredPermissions: ['manageOffers', 'manageHomepage'],
        });
      }
    }

    for (const req of missingProductRequests) {
      if (req.status === 'جديد') {
        list.push({
          id: `notif-missing-${req.id}`,
          category: 'new_missing_request',
          severity: req.mode === 'order_only' || req.mode === 'both' ? 'high' : 'medium',
          title: `طلب / اقتراح منتج غير موجود: ${req.productName}`,
          message:
            req.mode === 'suggest_only'
              ? 'اقتراح لإضافة المنتج على الموقع'
              : `طلب توفير منتج (${req.customerPhone || 'بدون هاتف'})`,
          createdAt: req.createdAt,
          targetSection: 'missing-requests',
          targetEntityId: req.id,
          requiredPermissions: ['manageProducts', 'manageOrders'],
        });
      }
    }

    for (const fb of siteFeedback) {
      if (fb.status === 'new') {
        list.push({
          id: `notif-feedback-${fb.id}`,
          category: 'new_site_feedback',
          severity: fb.rating <= 2 ? 'high' : 'info',
          title: `تقييم تجربة الموقع (${fb.rating}/5) من ${fb.customerName}`,
          message: fb.comment,
          createdAt: fb.createdAt,
          targetSection: 'missing-requests',
          targetEntityId: fb.id,
          requiredPermissions: ['manageReviews', 'manageOrders'],
        });
      }
    }

    for (const sa of stockAlerts) {
      if (sa.status === 'pending') {
        const prod = products.find((p) => p.id === sa.productId);
        if (prod && prod.availability !== 'غير متوفر' && prod.stockQty > 0) {
          list.push({
            id: `notif-stock-alert-${sa.id}`,
            category: 'new_stock_alert',
            severity: 'high',
            title: `عميل بانتظار توفر منتج: ${sa.productName}`,
            message: `المنتج أصبح متاحًا الآن — يرجى إشعار ${sa.customerName} (${sa.customerPhone}).`,
            createdAt: sa.createdAt,
            targetSection: 'missing-requests',
            targetEntityId: sa.id,
            requiredPermissions: ['manageProducts', 'manageOrders'],
          });
        }
      }
    }

    const dismissedSet = new Set(dismissedNotificationIds);
    return list
      .filter((n) => {
        if (dismissedSet.has(n.id)) return false;
        if (currentStaff.role === 'owner') return true;
        return n.requiredPermissions.some((perm) => currentStaff.permissions[perm]);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [
    currentStaff,
    orders,
    complaints,
    returnRequests,
    products,
    banners,
    missingProductRequests,
    siteFeedback,
    stockAlerts,
    settings.delayedOrderThresholdMinutes,
    dismissedNotificationIds,
  ]);

  const unreadNotificationsCount = useMemo(() => {
    const readSet = new Set(readNotificationIds);
    return notifications.filter((n) => !readSet.has(n.id)).length;
  }, [notifications, readNotificationIds]);

  const markAllNotificationsRead = () => {
    const merged = Array.from(new Set([...readNotificationIds, ...notifications.map((n) => n.id)]));
    setReadNotificationIds(merged);
    persistNotificationState(merged, dismissedNotificationIds);
  };

  const refreshSavedOrdersStatus = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const saved = loadLocalArray<SavedOrderAccess>(MY_ORDERS_STORAGE_KEY).filter(
      (x) =>
        typeof x?.orderNumber === 'string' &&
        typeof x?.phone === 'string'
    );
    if (saved.length === 0) return;

    const statusMap = loadOrderStatusMap();
    const activeSaved = saved.filter((entry) => {
      const ordNum = entry.orderNumber.trim().toUpperCase();
      const cachedStatus = statusMap[ordNum];
      return cachedStatus !== 'تم التسليم' && cachedStatus !== 'ملغي';
    });
    if (activeSaved.length === 0) return;

    const detectedAlerts: OrderStatusAlert[] = [];

    await Promise.all(
      activeSaved.slice(0, 6).map(async (entry) => {
        const orderNum = entry.orderNumber.trim().toUpperCase();
        const phoneClean = entry.phone.replace(/[^0-9]/g, '');
        if (!orderNum || !phoneClean) return;
        const secretClean = entry.trackingSecret ? normalizeTrackingSecret(entry.trackingSecret) : '';
        const effectiveSecret = secretClean.length >= 8 ? secretClean : KEYLESS_TRACKING_SEED;

        try {
          const tKey = await deriveOrderTrackingKey(orderNum, phoneClean, effectiveSecret);
          let snap = await getDoc(doc(db, 'order_tracking', tKey));
          if (!snap.exists() && effectiveSecret !== KEYLESS_TRACKING_SEED) {
            const legacyKey = await deriveKeylessOrderTrackingKey(orderNum, phoneClean);
            snap = await getDoc(doc(db, 'order_tracking', legacyKey));
          }
          if (!snap.exists()) return;
          const liveStatus = (snap.data() as { status?: OrderStatus }).status;
          if (!liveStatus) return;

          const prevStatus = statusMap[orderNum];
          if (prevStatus && prevStatus !== liveStatus) {
            detectedAlerts.push({
              id: `alert-${orderNum}-${liveStatus}`,
              orderNumber: orderNum,
              phone: phoneClean,
              oldStatus: prevStatus,
              newStatus: liveStatus,
              detectedAt: new Date().toISOString(),
            });
          }
          saveOrderStatusSnapshot(orderNum, liveStatus);
        } catch {
          // Silent background check
        }
      })
    );

    if (detectedAlerts.length > 0) {
      setOrderStatusAlerts((prev) => {
        const existingIds = new Set(prev.map((a) => a.id));
        const fresh = detectedAlerts.filter((a) => !existingIds.has(a.id));
        return fresh.length > 0 ? [...fresh, ...prev].slice(0, 10) : prev;
      });
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const first = detectedAlerts[0];
        try {
          new Notification(`تحديث حالة طلبك ${first.orderNumber}`, {
            body: `تغيرت حالة الطلب إلى: ${first.newStatus}`,
          });
        } catch {
          // Ignore Notification errors on restricted browsers
        }
      }
    }
  }, []);

  useEffect(() => {
    if (currentView !== 'store') return;
    void refreshSavedOrdersStatus();
    const timer = window.setInterval(() => {
      void refreshSavedOrdersStatus();
    }, 180000);
    return () => window.clearInterval(timer);
  }, [currentView, refreshSavedOrdersStatus]);

  const dismissOrderStatusAlert = (alertId: string) => {
    setOrderStatusAlerts((prev) => prev.filter((a) => a.id !== alertId));
  };

  const resetDemoWorkspace = () => {
    if (!currentStaff || currentStaff.role !== 'owner') return;
    try {
      localStorage.removeItem(CATALOG_SEEDED_KEY);
    } catch {
      // Ignore storage removal failure
    }
    void ensureCatalogSeeded(currentStaff, true);
  };

  return (
    <TabaContext.Provider
      value={{
        categories,
        products,
        banners,
        zones,
        coupons,
        orders,
        reviews,
        complaints,
        returnRequests,
        faqs,
        settings,
        auditLog,
        staffUsers,
        missingProductRequests,
        stockAlerts,
        siteFeedback,
        priceStockLogs,
        cart,
        favorites,
        readNotificationIds,
        dismissedNotificationIds,
        currentView,
        setCurrentView,
        activeAdminSection,
        setActiveAdminSection,
        currentStaff,
        authReady,
        authError,
        ownerClaimed,
        primaryOwnerUid,
        isCloudLoading,
        isBannersReady,
        isOffline,
        isUsingCachedData,
        lastSyncedAt,
        refreshStorefrontCatalog,
        hasMoreOrders,
        loadMoreOrders,
        hasMoreAuditLog,
        loadMoreAuditLog,
        hasMorePriceStockLogs,
        loadMorePriceStockLogs,
        hasMoreComplaints,
        loadMoreComplaints,
        hasMoreReturnRequests,
        loadMoreReturnRequests,
        hasMoreMissingRequests,
        loadMoreMissingRequests,
        notifications,
        unreadNotificationsCount,
        backupSnapshots,
        orderStatusAlerts,
        dismissOrderStatusAlert,
        refreshSavedOrdersStatus,
        loginWithCredentials,
        bootstrapOwnerAccount,
        logoutStaff,
        addToCart,
        updateCartQty,
        removeFromCart,
        clearCart,
        toggleFavorite,
        clearFavorites,
        reorderIntoCart,
        validateCouponForCart,
        validateCouponAsync,
        submitOrder,
        fetchOrderTracking,
        fetchOrdersByPhone,
        trackOrderPrivate,
        getOrdersByPhone,
        hasSavedOrderSecret,
        customerEditOrder,
        customerCancelOrder,
        customerRespondSubstitute,
        submitProductReview,
        submitComplaint,
        submitReturnRequest,
        fetchReturnTracking,
        trackReturnRequests,
        updateOrderByStaff,
        updateOrderItemsAndFeeByStaff,
        proposeSubstituteItem,
        saveProduct,
        stageConfirmedCatalogForReview,
        deleteProduct,
        submitMissingProductRequest,
        submitMissingProductRequestsBatch,
        updateMissingProductStatus,
        deleteMissingProductRequest,
        submitStockAlert,
        updateStockAlertStatus,
        submitSiteFeedback,
        markSiteFeedbackReviewed,
        addCategory,
        renameCategory,
        updateCategoryDetails,
        moveCategory,
        deleteCategory,
        saveBanner,
        addBanner,
        deleteBanner,
        moveBanner,
        renewBannerOfferThreeDays,
        renewProductOfferThreeDays,
        applyBulkOffer,
        saveCoupon,
        deleteCoupon,
        saveZone,
        deleteZone,
        updateSettings,
        saveFaq,
        deleteFaq,
        moderateReview,
        updateComplaintStatus,
        updateReturnRequestStatus,
        updateReturnRequestDetails,
        createStaffReturnRequest,
        restockReturnedItem,
        markNotificationRead,
        markAllNotificationsRead,
        dismissNotification,
        createStaffAccount,
        updateStaffAccount,
        resetStaffPassword,
        changeOwnPassword,
        removeOwnOwnerAccount,
        deleteStaffAccount,
        updateOwnProfile,
        exportJsonBackup,
        verifyBackupJson,
        importJsonBackup,
        createBackupSnapshot,
        restoreFromSnapshot,
        deleteBackupSnapshot,
        resetDemoWorkspace,
      }}
    >
      {children}
    </TabaContext.Provider>
  );
};

export function useTaba() {
  const ctx = useContext(TabaContext);
  if (!ctx) throw new Error('useTaba must be used inside TabaProvider');
  return ctx;
}
