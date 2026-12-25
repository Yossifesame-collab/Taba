export type AvailabilityStatus = 'متوفر' | 'كمية محدودة' | 'غير متوفر';

export type OrderStatus =
  | 'طلب جديد'
  | 'تم التأكيد'
  | 'جاري التجهيز'
  | 'خرج للتوصيل'
  | 'تم التسليم'
  | 'ملغي';

export type StaffRole = 'owner' | 'manager' | 'employee';

export interface StaffPermissions {
  manageProducts: boolean;
  manageOrders: boolean;
  cancelOrders: boolean;
  manageOffers: boolean;
  manageHomepage: boolean;
  manageDelivery: boolean;
  manageReviews: boolean;
  viewReports: boolean;
  manageStaff: boolean;
  viewAuditLog: boolean;
}

export interface StaffUser {
  id: string;
  username: string;
  name: string;
  role: StaffRole;
  isActive: boolean;
  permissions: StaffPermissions;
  authUid?: string;
  authEmailAlias?: string;
  credentialVersion?: number;
  passwordUpdatedAt?: string;
  email?: string;
  createdAt: string;
  lastLoginAt?: string;
}

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
  iconKey?: ProductVisualKind;
}

export type ProductVisualKind =
  | 'tissue'
  | 'detergent'
  | 'plastic'
  | 'kitchenware'
  | 'personalcare';

export interface ProductColorOption {
  name: string;
  hex: string;
}

export interface ProductSizeOption {
  label: string;
  priceDelta?: number;
}

export interface Product {
  id: string;
  name: string;
  shortDescription: string;
  categoryId: string;
  availability: AvailabilityStatus;
  stockQty: number;
  lowStockThreshold: number;
  internalPrice: number; // Strictly hidden from storefront unless enabled by admin
  isNew: boolean;
  isOffer: boolean;
  offerStartsAt?: string;
  offerExpiresAt?: string; // 3-day offer expiry ISO timestamp
  isFeaturedPick: boolean; // ترشيحات طابا
  requestCount: number; // الأكثر طلبًا
  isVisible: boolean;
  visualKind: ProductVisualKind;
  unitOrSize?: string;
  brand?: string;
  subCategory?: string;
  seoTitle?: string;
  seoDescription?: string;
  imageAlt?: string;
  requireSizeSelection?: boolean;
  catalogReviewStatus?: 'approved' | 'needs_review';
  missingInfoNotes?: string;
  details?: string;
  colorOptions?: ProductColorOption[];
  sizeOptions?: ProductSizeOption[];
  galleryImages?: string[];
  imageUrl?: string; // Compressed WebP DataURL, Firebase Storage download URL, or asset path
  originalImageUrl?: string; // Optional retained original image when requested
  createdAt: string;
}

export type BannerOverlayMode = 'none' | 'subtle' | 'medium' | 'strong';
export type BannerDesktopLayout = 'overlay-right' | 'split-right' | 'below' | 'image-only';
export type BannerImagePosition = 'left' | 'center' | 'right';
export type BannerMobileImageRatio = 'auto' | '4/3' | '1/1' | '16/9';

export interface Banner {
  id: string;
  title: string;
  subtitle: string;
  badgeText?: string;
  ctaText: string;
  targetCategoryId?: string;
  sortOrder: number;
  slideDurationSec: number; // Independent display duration (e.g. 4-5 sec)
  isOfferBanner: boolean;
  offerStartsAt?: string;
  offerExpiresAt?: string; // Independent 3-day offer expiry
  isActive: boolean;
  themeTone: 'blue' | 'navy' | 'crimson' | 'slate';
  imageUrl?: string; // Desktop banner image (recommended 1672x941, 16:9)
  mobileImageUrl?: string; // Optional dedicated mobile image (recommended 1080x810 or 1080x1080)
  showBrandBadge?: boolean; // Defaults to false when banner has an image (avoids duplicate header logo)
  overlayMode?: BannerOverlayMode; // Text-side gradient only; defaults to 'none'
  desktopLayout?: BannerDesktopLayout; // Defaults to 'overlay-right' (text on right blue area)
  imagePosition?: BannerImagePosition; // Focal point hint when needed
  mobileImageRatio?: BannerMobileImageRatio; // Defaults to 'auto' to prevent cropping
}

export interface DeliveryZone {
  id: string;
  name: string;
  fee: number;
  minOrderNote: string;
  minItemsCount: number;
  isActive: boolean;
  deliveryHours: string;
}

export interface Coupon {
  id: string;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minItemsCount: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  isActive: boolean;
}

export interface SubstituteProposal {
  productId: string;
  productName: string;
  note: string;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface OrderItem {
  productId: string;
  productName: string;
  quantity: number;
  selectedSize?: string;
  internalUnitPrice: number; // Visible only inside /admin unless store pricing enabled
  substitute?: SubstituteProposal;
}

export interface OrderHistoryEntry {
  id: string;
  oldStatus: OrderStatus | 'إنشاء الطلب';
  newStatus: OrderStatus;
  changedAt: string;
  changedBy: string;
  notes: string;
}

export type AddressPlaceType = 'شقة' | 'منزل عائلة' | 'محل / شركة';

export interface Order {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  zoneId?: string;
  zoneName?: string;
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
  deliveryFee?: number;
  deliveryFeeConfirmed?: boolean;
  reviewedDiscount: number;
  reviewedTotal?: number;
  priceReviewedByStaff: boolean;
  customerApprovedTotal: boolean;
  paymentMethod: 'الدفع عند الاستلام';
  status: OrderStatus;
  cancellationReason?: string;
  items: OrderItem[];
  history: OrderHistoryEntry[];
  createdAt: string;
  idempotencyKey?: string;
  stockDeducted?: boolean;
  requestCounted?: boolean;
  trackingKey?: string;
  actionAuthHash?: string;
  customerActionCount?: number;
  lastCustomerActionId?: string;
}

export interface SavedOrderAccess {
  orderNumber: string;
  phone: string;
  trackingSecret?: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  productName: string;
  customerName: string;
  rating: number;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface ComplaintSuggestion {
  id: string;
  type: 'شكوى' | 'مقترح';
  customerName: string;
  customerPhone: string;
  orderNumber?: string;
  message: string;
  status: 'جديد' | 'قيد المراجعة' | 'تم الحل';
  adminReply?: string;
  createdAt: string;
}

export type ReturnedItemCondition = 'سليم بغلافه' | 'تالف / عيب صناعة' | 'مفتوح';

export interface ReturnedProductEntry {
  productId?: string;
  productName: string;
  quantity: number;
  condition: ReturnedItemCondition;
  restocked?: boolean;
}

export type ReturnRequestStatus =
  | 'جديد'
  | 'قيد المراجعة'
  | 'بانتظار استلام المنتج'
  | 'تمت الموافقة'
  | 'تم الاستبدال / الاسترجاع'
  | 'مرفوض';

export interface ReturnRequest {
  id: string;
  returnCode: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  productName: string;
  returnedItems: ReturnedProductEntry[];
  requestType: 'استبدال' | 'استرجاع';
  reason: string;
  status: ReturnRequestStatus;
  assignedStaffId?: string;
  assignedStaffName?: string;
  adminNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export type NotificationCategory =
  | 'new_order'
  | 'delayed_order'
  | 'new_complaint'
  | 'new_return'
  | 'low_stock'
  | 'expired_offer'
  | 'new_missing_request'
  | 'new_site_feedback'
  | 'new_stock_alert'
  | 'system_backup';

export interface AdminNotification {
  id: string;
  category: NotificationCategory;
  severity: 'high' | 'medium' | 'info';
  title: string;
  message: string;
  createdAt: string;
  targetSection: string;
  targetEntityId?: string;
  requiredPermissions: (keyof StaffPermissions)[];
}

export type MissingProductMode = 'order_only' | 'suggest_only' | 'both';

export type MissingProductStatus =
  | 'جديد'
  | 'قيد المراجعة'
  | 'تم التوفير بالمحل'
  | 'تمت الإضافة للموقع'
  | 'مرفوض';

export interface MissingProductRequest {
  id: string;
  productName: string;
  normalizedName: string;
  mode: MissingProductMode;
  unitOrSize?: string;
  customerName?: string;
  customerPhone?: string;
  notes: string;
  imageUrl?: string;
  status: MissingProductStatus;
  adminReply?: string;
  linkedProductId?: string;
  occurrenceCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface StockAlertSubscription {
  id: string;
  productId: string;
  productName: string;
  customerName: string;
  customerPhone: string;
  status: 'pending' | 'notified';
  createdAt: string;
  notifiedAt?: string;
}

export interface SiteExperienceFeedback {
  id: string;
  customerName: string;
  customerPhone?: string;
  rating: number;
  easeOfUseRating: number;
  comment: string;
  status: 'new' | 'reviewed';
  adminNote?: string;
  createdAt: string;
}

export interface PriceStockLogEntry {
  id: string;
  productId: string;
  productName: string;
  oldPrice: number;
  newPrice: number;
  oldStock: number;
  newStock: number;
  oldAvailability: AvailabilityStatus;
  newAvailability: AvailabilityStatus;
  changedBy: string;
  changedAt: string;
  reason?: string;
}

export interface OrderStatusAlert {
  id: string;
  orderNumber: string;
  phone: string;
  oldStatus: OrderStatus;
  newStatus: OrderStatus;
  detectedAt: string;
}

export interface BackupSnapshot {
  id: string;
  label: string;
  kind: 'auto' | 'manual';
  createdAt: string;
  createdBy: string;
  stats: {
    products: number;
    categories: number;
    orders: number;
    returns: number;
    complaints: number;
    staff: number;
  };
  payloadJson: string;
}

export interface BackupVerificationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  summary: {
    products: number;
    categories: number;
    orders: number;
    returns: number;
    complaints: number;
    coupons: number;
    zones: number;
    staff: number;
    hasSettings: boolean;
  };
  checkedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  details: string;
  timestamp: string;
  isSecurityEvent?: boolean;
}

export interface SocialLinks {
  websiteUrl: string;
  facebookUrl: string;
  messengerUrl: string;
  instagramUrl: string;
  tiktokUrl: string;
  googleMapsUrl: string;
}

export type SiteThemePreset =
  | 'royal-blue'
  | 'deep-navy'
  | 'ocean-blue'
  | 'crimson-blue'
  | 'black-white';

export type BannerDisplayMode = 'carousel-only' | 'single-banner' | 'three-blocks';

export interface SiteThemeConfig {
  colorPreset: SiteThemePreset;
  cardRadius: 'soft' | 'rounded' | 'sharp';
  desktopColumns: 3 | 4 | 5;
  headerStyle: 'curved-arch' | 'compact-bar';
  bannerDisplayMode?: BannerDisplayMode;
  showTopNoticeBar: boolean;
  topNoticeText: string;
  showHeaderSocials: boolean;
  showSearchBar: boolean;
  showBanners: boolean;
  showCategoriesStrip: boolean;
  showSpecialOffersTile: boolean;
  showNewestSection: boolean;
  showMostRequestedSection: boolean;
  showFeaturedSection: boolean;
  showDeliverySection: boolean;
  showSupportHub: boolean;
  showFavoritesButton: boolean;
  showCartButton: boolean;
  showDarkModeToggle: boolean;
  showAdminLinkToCustomers: boolean;
  showPricesOnStore: boolean;
}

export interface StorefrontCopyConfig {
  headerMotto: string;
  footerMotto: string;
  copyrightText: string;
  searchPlaceholder: string;
  allCategoryLabel: string;
  specialOffersTileLabel: string;
  categoriesSectionTitle: string;
  newestSectionTitle: string;
  mostRequestedSectionTitle: string;
  featuredSectionTitle: string;
  deliverySectionTitle: string;
  supportSectionTitle: string;
  cartNoticeText: string;
  orderSuccessTitle: string;
  orderSuccessSubtitle: string;
  orderWhatsappCtaText: string;
}

export interface BusinessHoursConfig {
  enabled: boolean;
  openTime: string;
  closeTime: string;
  closedWeekDays: number[];
  outsideHoursAlertText: string;
}

export interface StoreSettings {
  isAcceptingOrders: boolean;
  pauseMessage: string;
  isMaintenanceMode: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  maintenanceExpectedReturn: string;
  maintenanceAllowTracking: boolean;
  maintenanceAllowWhatsApp: boolean;
  delayedOrderThresholdMinutes: number;
  autoBackupEnabled: boolean;
  autoBackupIntervalHours: number;
  lastAutoBackupAt?: string;
  catalogUpdatedAt?: string;
  dailyOrderHours: string;
  holidaysNote: string;
  businessHours: BusinessHoursConfig;
  whatsappNumber: string;
  storeTagline: string;
  storeLocation: string;
  brandLogoUrl: string;
  aboutUsText: string;
  homeSectionOrder: ('newest' | 'mostRequested' | 'featured')[];
  allowCustomerOrderEdit: boolean;
  allowCustomerOrderCancel: boolean;
  allowProductReviews: boolean;
  splashEnabled: boolean;
  splashTitle: string;
  splashSubtitle: string;
  splashButtonText: string;
  socialLinks: SocialLinks;
  theme: SiteThemeConfig;
  copy: StorefrontCopyConfig;
  returnPolicyText: string;
  privacyPolicyText: string;
}

export interface ProductPriceEntry {
  id: string;
  internalPrice: number;
  updatedAt: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}
