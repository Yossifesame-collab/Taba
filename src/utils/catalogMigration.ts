import { INITIAL_SETTINGS } from '../data/tabaSeed';
import {
  BackupVerificationReport,
  Banner,
  Product,
  StoreSettings,
} from '../types/taba';
import { sanitizeImageForFirestore } from './imageProcessor';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export function normalizeTimeHHMM(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

const LEGACY_YEAR_STR = String.fromCharCode(50, 48, 48, 55);
const LEGACY_FOUNDING_CONTEXT_RE = new RegExp(
  '((?:منذ|عام|سنة|تأسس|تاسس|since|©)\\s*(?:عام\\s*)?)' + LEGACY_YEAR_STR + '([^0-9]|$)',
  'gi'
);
const LEGACY_FOUNDING_AR_CONTEXT_RE =
  /((?:منذ|عام|سنة|تأسس|تاسس)\s*(?:عام\s*)?)٢٠٠٧([^٠-٩]|$)/g;

export function upgradeAnniversary18To19(text?: string): string | undefined {
  if (typeof text !== 'string') return text;
  return text
    .replace(/18(\s*(?:سنة|سنه|سنين|عامًا|عاما|عاماً|عام))/g, '19$1')
    .replace(/١٨(\s*(?:سنة|سنه|سنين|عامًا|عاما|عاماً|عام))/g, '١٩$1')
    .replace(LEGACY_FOUNDING_CONTEXT_RE, '$12008$2')
    .replace(LEGACY_FOUNDING_AR_CONTEXT_RE, '$1٢٠٠٨$2');
}

export function normalizeBannerCopy(banner: Banner): Banner {
  return {
    ...banner,
    title: upgradeAnniversary18To19(banner.title) ?? banner.title,
    subtitle: upgradeAnniversary18To19(banner.subtitle) ?? banner.subtitle,
    badgeText:
      banner.badgeText !== undefined ? upgradeAnniversary18To19(banner.badgeText) : undefined,
  };
}

export function mergeSettingsWithDefaults(raw?: Partial<StoreSettings> | null): StoreSettings {
  if (!raw) return INITIAL_SETTINGS;
  const rawBh = raw.businessHours;
  const cleanClosedDays = Array.isArray(rawBh?.closedWeekDays)
    ? Array.from(
        new Set(
          rawBh.closedWeekDays
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
        )
      ).sort((a, b) => a - b)
    : INITIAL_SETTINGS.businessHours.closedWeekDays;

  const mergedTheme = {
    ...INITIAL_SETTINGS.theme,
    ...(raw.theme ?? {}),
  };
  if (mergedTheme.topNoticeText) {
    mergedTheme.topNoticeText =
      upgradeAnniversary18To19(mergedTheme.topNoticeText) ?? mergedTheme.topNoticeText;
  }

  const mergedCopy = {
    ...INITIAL_SETTINGS.copy,
    ...(raw.copy ?? {}),
  };
  if (mergedCopy.copyrightText) {
    mergedCopy.copyrightText =
      upgradeAnniversary18To19(mergedCopy.copyrightText) ?? mergedCopy.copyrightText;
  }

  return {
    ...INITIAL_SETTINGS,
    ...raw,
    brandLogoUrl: raw.brandLogoUrl || INITIAL_SETTINGS.brandLogoUrl,
    aboutUsText: upgradeAnniversary18To19(raw.aboutUsText) ?? INITIAL_SETTINGS.aboutUsText,
    splashTitle: upgradeAnniversary18To19(raw.splashTitle) ?? INITIAL_SETTINGS.splashTitle,
    splashSubtitle:
      upgradeAnniversary18To19(raw.splashSubtitle) ?? INITIAL_SETTINGS.splashSubtitle,
    businessHours: {
      enabled:
        typeof rawBh?.enabled === 'boolean'
          ? rawBh.enabled
          : INITIAL_SETTINGS.businessHours.enabled,
      openTime: normalizeTimeHHMM(rawBh?.openTime, INITIAL_SETTINGS.businessHours.openTime),
      closeTime: normalizeTimeHHMM(rawBh?.closeTime, INITIAL_SETTINGS.businessHours.closeTime),
      closedWeekDays: cleanClosedDays,
      outsideHoursAlertText:
        typeof rawBh?.outsideHoursAlertText === 'string' && rawBh.outsideHoursAlertText.trim()
          ? rawBh.outsideHoursAlertText.slice(0, 400)
          : INITIAL_SETTINGS.businessHours.outsideHoursAlertText,
    },
    socialLinks: {
      ...INITIAL_SETTINGS.socialLinks,
      ...(raw.socialLinks ?? {}),
    },
    theme: mergedTheme,
    copy: mergedCopy,
    homeSectionOrder:
      raw.homeSectionOrder && raw.homeSectionOrder.length === 3
        ? raw.homeSectionOrder
        : INITIAL_SETTINGS.homeSectionOrder,
  };
}

export interface CatalogMigrationPlan {
  bannersToUpsert: Banner[];
  nextSettings: StoreSettings | null;
  settingsCopyMigrated: boolean;
  shouldWriteSettings: boolean;
  pricingToCreate: Array<{ id: string; internalPrice: number; updatedAt: string }>;
  productIdsToScrubPrice: string[];
  hasUpdates: boolean;
}

export function planCatalogMigration(params: {
  banners: Banner[];
  rawSettings: Partial<StoreSettings> | null;
  products: Product[];
  existingPricingIds: Set<string>;
  canEditHomepage: boolean;
  canEditProducts: boolean;
  fallbackShowPrices?: boolean;
  nowIso: string;
}): CatalogMigrationPlan {
  const {
    banners,
    rawSettings,
    products,
    existingPricingIds,
    canEditHomepage,
    canEditProducts,
    fallbackShowPrices = false,
    nowIso,
  } = params;

  const bannersToUpsert: Banner[] = [];
  let hasUpdates = false;

  if (canEditHomepage) {
    for (const raw of banners) {
      const next = normalizeBannerCopy(raw);
      if (
        next.title !== raw.title ||
        next.subtitle !== raw.subtitle ||
        next.badgeText !== raw.badgeText
      ) {
        bannersToUpsert.push(
          stripUndefined({
            ...next,
            imageUrl: sanitizeImageForFirestore(next.imageUrl),
          })
        );
        hasUpdates = true;
      }
    }
  }

  const nextSettings = rawSettings
    ? stripUndefined(
        mergeSettingsWithDefaults({
          ...rawSettings,
          catalogUpdatedAt: nowIso,
        })
      )
    : null;

  let settingsCopyMigrated = false;
  if (canEditHomepage && rawSettings && nextSettings) {
    const rawCopyright = rawSettings.copy?.copyrightText;
    const rawAbout = rawSettings.aboutUsText;
    const rawSplashSub = rawSettings.splashSubtitle;
    const rawSplashTitle = rawSettings.splashTitle;
    const rawNotice = rawSettings.theme?.topNoticeText;
    if (
      (rawCopyright && rawCopyright !== nextSettings.copy.copyrightText) ||
      (rawAbout && rawAbout !== nextSettings.aboutUsText) ||
      (rawSplashSub && rawSplashSub !== nextSettings.splashSubtitle) ||
      (rawSplashTitle && rawSplashTitle !== nextSettings.splashTitle) ||
      (rawNotice && rawNotice !== nextSettings.theme.topNoticeText)
    ) {
      settingsCopyMigrated = true;
      hasUpdates = true;
    }
  }

  const showPrices = Boolean(nextSettings?.theme.showPricesOnStore ?? fallbackShowPrices);
  const pricingToCreate: Array<{ id: string; internalPrice: number; updatedAt: string }> = [];
  const productIdsToScrubPrice: string[] = [];

  if (canEditProducts && !showPrices) {
    for (const p of products) {
      const pid = p.id;
      if (pid && typeof p.internalPrice === 'number' && p.internalPrice > 0) {
        if (!existingPricingIds.has(pid)) {
          pricingToCreate.push({
            id: pid,
            internalPrice: p.internalPrice,
            updatedAt: nowIso,
          });
        }
        productIdsToScrubPrice.push(pid);
        hasUpdates = true;
      }
    }
  }

  const shouldWriteSettings = Boolean(
    hasUpdates && canEditHomepage && nextSettings
  );

  return {
    bannersToUpsert,
    nextSettings,
    settingsCopyMigrated,
    shouldWriteSettings,
    pricingToCreate,
    productIdsToScrubPrice,
    hasUpdates,
  };
}

export function verifyBackupPayload(
  jsonString: string,
  currentProducts: Array<{ imageUrl?: string }> = []
): BackupVerificationReport {
  const checkedAt = new Date().toISOString();
  const errors: string[] = [];
  const warnings: string[] = [];
  const emptySummary = {
    products: 0,
    categories: 0,
    orders: 0,
    returns: 0,
    complaints: 0,
    coupons: 0,
    zones: 0,
    staff: 0,
    hasSettings: false,
  };

  try {
    const parsed = JSON.parse(jsonString) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        valid: false,
        errors: ['محتوى الملف ليس كائن JSON صالحًا.'],
        warnings: [],
        summary: emptySummary,
        checkedAt,
      };
    }
    if (!Array.isArray(parsed.categories)) {
      errors.push('بيانات الأقسام (categories) مفقودة أو غير صالحة.');
    }
    if (!Array.isArray(parsed.products)) {
      errors.push('بيانات المنتجات (products) مفقودة أو غير صالحة.');
    }
    if (!Array.isArray(parsed.orders)) {
      warnings.push('سجل الطلبات غير موجود وسيتم الإبقاء على الطلبات الحالية.');
    }
    if (!parsed.settings || typeof parsed.settings !== 'object') {
      warnings.push('إعدادات المتجر غير موجودة في النسخة وسيتم الإبقاء على الإعدادات الحالية.');
    }
    if (
      Array.isArray(parsed.products) &&
      parsed.products.some((p) => !(p as { imageUrl?: string })?.imageUrl) &&
      currentProducts.some((p) => Boolean(p.imageUrl))
    ) {
      warnings.push(
        'تم ضغط النسخة السحابية بحذف بعض الصور الكبيرة؛ عند الاستعادة سيتم الحفاظ على صور المنتجات الحالية.'
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      summary: {
        products: Array.isArray(parsed.products) ? parsed.products.length : 0,
        categories: Array.isArray(parsed.categories) ? parsed.categories.length : 0,
        orders: Array.isArray(parsed.orders) ? parsed.orders.length : 0,
        returns: Array.isArray(parsed.returnRequests) ? parsed.returnRequests.length : 0,
        complaints: Array.isArray(parsed.complaints) ? parsed.complaints.length : 0,
        coupons: Array.isArray(parsed.coupons) ? parsed.coupons.length : 0,
        zones: Array.isArray(parsed.zones) ? parsed.zones.length : 0,
        staff: Array.isArray(parsed.staffUsers) ? parsed.staffUsers.length : 0,
        hasSettings: Boolean(parsed.settings),
      },
      checkedAt,
    };
  } catch {
    return {
      valid: false,
      errors: ['تعذر قراءة ملف JSON — الملف تالف أو صيغته غير صحيحة.'],
      warnings: [],
      summary: emptySummary,
      checkedAt,
    };
  }
}
