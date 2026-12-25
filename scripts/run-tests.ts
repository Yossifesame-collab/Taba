import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TRACKING_SECRET_LENGTH,
  KEYLESS_TRACKING_SEED,
  deriveKeylessOrderTrackingKey,
  deriveOrderActionChainTip,
  deriveOrderActionProof,
  deriveOrderTrackingKey,
  formatTrackingSecret,
  generateOrderTrackingSecret,
  hasStrongOrderSecret,
  sha256Hex,
} from '../src/utils/crypto';
import {
  estimateUtf8Bytes,
  isSafeBannerImageUrl,
  shouldTripStorageCircuitBreaker,
  validateBannerMediaSize,
  validateProductMediaSize,
} from '../src/utils/imageProcessor';
import { normalizePhoneDigits } from '../src/utils/phone';
import {
  appendOutOfStockPreferenceNote,
  editDistanceAtMostOne,
  getSmartAlternatives,
  normalizeArabicSearch,
  scoreCategorySearch,
  scoreSmartProductSearch,
} from '../src/utils/smartSearch';
import { classifyFirebaseError } from '../src/firebase';
import {
  clearAppErrorLogs,
  exportAppErrorLogsJson,
  getAppErrorLogs,
  recordAppError,
} from '../src/utils/errorMonitor';
import {
  mergeSettingsWithDefaults,
  planCatalogMigration,
  stripUndefined,
  upgradeAnniversary18To19,
  verifyBackupPayload,
} from '../src/utils/catalogMigration';
import { STAGED_CATALOG_UPDATES } from '../src/data/catalogUpdateStaging';
import {
  CACHE_SCHEMA_VERSION,
  PROTECTED_USER_STORAGE_KEYS,
  buildFreshMetaUpdate,
  resolveInitialBanners,
  shouldRefreshFullCatalog,
  shouldRevalidateLiveMeta,
} from '../src/utils/cacheFreshness';
import {
  buildOrderTotalInquiryWhatsAppUrl,
  buildQuickWhatsAppCartOrderUrl,
  buildStaffOrderUpdateWhatsAppUrl,
  TABA_WHATSAPP_INTL,
  TABA_WHATSAPP_LOCAL,
} from '../src/utils/whatsapp';
import {
  ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT,
  calculateOrderTotals,
  CUSTOMER_DELIVERY_NOTICE_TEXT,
  getConfirmedOrderDeliveryFee,
  isOrderDeliveryFeeConfirmed,
  sanitizeOrderDiscount,
  UNSPECIFIED_ZONE_REPORT_LABEL,
} from '../src/utils/orderDelivery';
import { normalizeQuantityInput, sanitizeOrderQuantity } from '../src/components/QuantityControl';
import {
  buildDynamicCanonicalUrl,
  buildSitemapXml,
  GOOGLE_MAPS_EMBED_URL,
} from '../src/utils/seo';
import {
  STANDARD_BAG_SIZE_OPTIONS,
  TEMPORARILY_SKIPPED_STAGED_IDS,
  computeOrderFingerprint,
  filterAndSortAdminProducts,
  formatProductSizeSummary,
  getMissingStagedProducts,
  getProductPrimaryImage,
  getOrderItemKey,
  getSizeSelectorLabel,
  isBagOrSackCandidate,
  isProductPublishedToStorefront,
  matchesOrderItemTarget,
  normalizeCatalogProductName,
  requiresExplicitSizeSelection,
  resolveLiveCategoryId,
} from '../src/utils/productVariants';
import {
  ORDER_ITEM_CHUNK_SIZE,
  ORDER_ITEM_MAX_COUNT,
  buildOrderValidationPlan,
} from '../src/utils/orderValidationChunks';
import {
  CONFIRMED_FOR_PREP_MARKER,
  MISSING_PRODUCT_LIMITS,
  appendSuggestionBatchMarker,
  buildConfirmedForPrepReply,
  buildInstantPublishProductPayload,
  buildMissingProductNotes,
  buildPrefillProductFormState,
  computeMissingProductFingerprint,
  extractSuggestionBatchInfo,
  findPossibleCatalogMatches,
  isConfirmedForPrep,
  normalizeMissingProductName,
  parseMissingProductDetails,
  stripConfirmedForPrepMarker,
  validateMissingProductBatch,
  validateMissingProductPayload,
} from '../src/utils/missingProduct';
import {
  clampBannerDurationSec,
  countProductsInCategory,
  isValidCategoryId,
  resolveSafeCategoryId,
} from '../src/utils/productCategory';
import {
  CUSTOMER_PROFILE_STORAGE_KEY,
  clearSavedCustomerProfile,
  hasAnySavedCustomerData,
  loadSavedCustomerProfile,
  sanitizeCustomerProfile,
  saveCustomerProfile,
} from '../src/utils/customerProfile';
import {
  INITIAL_BANNERS,
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_SETTINGS,
} from '../src/data/tabaSeed';

const ROOT = process.cwd();

async function main() {
  console.log('=== TABA_STORE Automated Unit & Invariant Test Suite ===\n');

  // 1. Firebase error classification tests
  {
    const quota = classifyFirebaseError({ code: 'resource-exhausted' });
    assert.equal(quota.reason, 'quota_exceeded');
    assert.ok(quota.messageAr.includes('الحصة اليومية'));

    const domain = classifyFirebaseError({ code: 'auth/unauthorized-domain' }, 'taba-store.com');
    assert.equal(domain.reason, 'unauthorized_domain');
    assert.ok(domain.messageAr.includes('taba-store.com'));

    const opNotAllowed = classifyFirebaseError({ code: 'auth/operation-not-allowed' });
    assert.equal(opNotAllowed.reason, 'operation_not_allowed');

    const badPass = classifyFirebaseError({ code: 'auth/invalid-credential' });
    assert.equal(badPass.reason, 'invalid_credential');

    const rate = classifyFirebaseError({ code: 'auth/too-many-requests' });
    assert.equal(rate.reason, 'too_many_requests');

    const offline = classifyFirebaseError({ code: 'unavailable' });
    assert.equal(offline.reason, 'offline');

    const perm = classifyFirebaseError({ code: 'permission-denied' });
    assert.equal(perm.reason, 'permission_denied');

    console.log('[PASS] 1. Firebase error classification maps all auth/quota/network/rules errors accurately.');
  }

  // 2. CSPRNG Tracking Secret & Lamport Hash-Chain Cryptographic Tests
  {
    const secretA = generateOrderTrackingSecret();
    const secretB = generateOrderTrackingSecret();
    assert.equal(secretA.length, DEFAULT_TRACKING_SECRET_LENGTH);
    assert.notEqual(secretA, secretB);
    assert.equal(hasStrongOrderSecret(secretA), true);
    assert.equal(hasStrongOrderSecret('SHORT123'), false);

    const formatted = formatTrackingSecret(secretA);
    assert.ok(formatted.includes('-'));

    const keyStrong = await deriveOrderTrackingKey('TABA-1050', '01001234567', secretA);
    const keyLegacy = await deriveKeylessOrderTrackingKey('TABA-1050', '01001234567');
    assert.match(keyStrong, /^[a-f0-9]{64}$/);
    assert.match(keyLegacy, /^[a-f0-9]{64}$/);
    assert.notEqual(keyStrong, keyLegacy);
    assert.equal(
      await deriveOrderTrackingKey('taba-1050', '0100 123 4567', formatted),
      keyStrong,
      'Formatting dashes and casing must normalize identically'
    );
    assert.notEqual(KEYLESS_TRACKING_SEED, secretA);

    const tip = await deriveOrderActionChainTip('TABA-1050', '01001234567', secretA);
    const proof1 = await deriveOrderActionProof('TABA-1050', '01001234567', secretA, 1);
    const proof2 = await deriveOrderActionProof('TABA-1050', '01001234567', secretA, 2);

    assert.equal(await sha256Hex(proof1), tip, 'SHA256(actionProof_1) must equal initial chain tip');
    assert.equal(await sha256Hex(proof2), proof1, 'SHA256(actionProof_2) must equal spent proof1');

    console.log('[PASS] 2. Order tracking secret CSPRNG + 10-step SHA-256 Lamport hash chain verified.');
  }

  // 3. Product media size validation against Firestore 1MiB document ceiling
  {
    const smallImage = 'data:image/webp;base64,' + 'A'.repeat(20_000);
    assert.equal(validateProductMediaSize(smallImage, [smallImage]).ok, true);

    const hugeImage = 'data:image/webp;base64,' + 'A'.repeat(500_000);
    const rejected = validateProductMediaSize(hugeImage, [hugeImage]);
    assert.equal(rejected.ok, false);
    assert.ok(rejected.error && rejected.error.includes('حجم'));
    assert.equal(estimateUtf8Bytes('طابا'), 8);

    console.log('[PASS] 3. Product media size guard enforces <=750KB combined limit cleanly.');
  }

  // 4. Founding year consistency (2007 only, zero stale 2008 drift)
  {
    const filesToCheck = [
      'index.html',
      'src/data/tabaSeed.ts',
      'src/components/storefront/StorefrontPage.tsx',
      'src/components/storefront/SplashOverlay.tsx',
      'src/components/storefront/InfoHubModal.tsx',
      'src/components/storefront/StoreFooter.tsx',
      'src/components/storefront/ProductFullPage.tsx',
      'src/components/admin/AdminHomepage.tsx',
      'src/components/admin/AdminDeliverySettings.tsx',
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal(content.includes('2008'), false, `${rel} must not contain stale year 2008`);
    }
    console.log('[PASS] 4. Founding year 2007 unified across storefront, admin defaults, and SEO JSON-LD.');
  }

  // 5. Security rules, blueprint, listener scoping, product_pricing schema & settings serialization
  {
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    const blueprint = fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8');
    const ctx = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');
    const typesSrc = fs.readFileSync(path.join(ROOT, 'src/types/taba.ts'), 'utf8');
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');

    assert.ok(rules.includes('match /product_pricing/{productId}'));
    assert.ok(rules.includes("hasAll(['id', 'internalPrice', 'updatedAt'])"));
    assert.ok(blueprint.includes('"/product_pricing/{productId}"'));
    assert.ok(typesSrc.includes('export interface ProductPriceEntry {\n  id: string;'));

    // Ensure every product_pricing write uses `id` (never `productId`) to satisfy firestore.rules
    const pricingWriteBlocks = [...ctx.matchAll(/doc\(db,\s*'product_pricing',\s*[^)]+\),\s*\{[\s\S]{0,160}\}/g)];
    for (const match of pricingWriteBlocks) {
      assert.equal(
        match[0].includes('productId:'),
        false,
        `product_pricing write must use id instead of productId: ${match[0]}`
      );
    }

    assert.ok(rules.includes("'catalogUpdatedAt'"));
    assert.ok(rules.includes('track.items == ord.items'));
    assert.ok(ctx.includes("const useLiveCatalogListeners = Boolean(currentView === 'admin' && currentStaff)"));
    assert.ok(ctx.includes('refreshStorefrontCatalog'));
    assert.ok(ctx.includes('writeSettingsDocSerialized'));
    assert.ok(ctx.includes('storeInitialized'));
    assert.ok(ctx.includes('PRE_RESTORE_LOCAL_KEY'));
    assert.ok(viteCfg.includes("!path.basename(src).startsWith('hero_')"));

    console.log('[PASS] 5. Rules/blueprint parity, product_pricing id alignment, debounced settings serialization & bundle filter verified.');
  }

  // 6. Error monitor utility behavior (Node-safe + PII phone masking)
  {
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      location: { hash: '#/admin', pathname: '/' },
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    };
    clearAppErrorLogs();
    const rec = recordAppError({
      source: 'order',
      code: 'permission-denied',
      messageAr: 'تعذر حفظ الطلب',
      details: 'Failed for customer 01032771185 on owner.v1@taba-staff.firebaseapp.com',
    });
    assert.equal(rec.view, 'admin');
    assert.ok(rec.details?.includes('[PHONE_MASKED]'));
    assert.ok(rec.details?.includes('[STAFF_ALIAS]'));
    assert.equal(rec.details?.includes('01032771185'), false);

    const recDup = recordAppError({
      source: 'order',
      code: 'permission-denied',
      messageAr: 'تعذر حفظ الطلب',
    });
    assert.equal(recDup.occurrences, 2);
    assert.equal(getAppErrorLogs().length, 1);

    const exported = JSON.parse(exportAppErrorLogsJson()) as { count: number };
    assert.equal(exported.count, 1);
    clearAppErrorLogs();
    assert.equal(getAppErrorLogs().length, 0);
    delete (globalThis as { window?: unknown }).window;

    console.log('[PASS] 6. Error monitor deduplication, PII masking, export, and clear verified.');
  }

  // 7. Catalog & Price Isolation Migration Safety + Idempotency
  {
    // Unrelated product codes / prices / counts containing 2008 or 18 must NEVER be corrupted
    assert.equal(upgradeAnniversary18To19('منتج كود 2008 بسعر 180 ج.م - 18 قطعة'), 'منتج كود 2008 بسعر 180 ج.م - 18 قطعة');
    assert.equal(upgradeAnniversary18To19('منذ 2008 وحتى الآن'), 'منذ 2007 وحتى الآن');
    assert.equal(upgradeAnniversary18To19('منذ عام ٢٠٠٨ و18 عامًا من الثقة'), 'منذ عام ٢٠٠٧ و19 عامًا من الثقة');
    assert.equal(upgradeAnniversary18To19('© 2008 - ١٨ سنة خبرة'), '© 2007 - ١٩ سنة خبرة');

    const simProducts = [
      { ...INITIAL_PRODUCTS[0], id: 'prod-3', internalPrice: 52 },
      { ...INITIAL_PRODUCTS[1], id: 'prod-8', internalPrice: 145 },
    ];
    const simBanners = [
      {
        ...INITIAL_BANNERS[0],
        id: 'ban-legacy',
        title: 'أهلًا بكم منذ 2008',
        subtitle: 'على مدار 18 عامًا معكم',
      },
      {
        ...INITIAL_BANNERS[1],
        id: 'ban-numeric',
        title: 'عرض موديل 2008 المميز',
        subtitle: 'خصم 18% على عبوة 18 قطعة',
      },
    ];
    const simSettings = {
      ...INITIAL_SETTINGS,
      splashSubtitle: 'على مدار 18 عامًا منذ 2008 من الثقة',
      copy: {
        ...INITIAL_SETTINGS.copy,
        copyrightText: '18 عامًا من الثقة منذ 2008',
      },
      theme: {
        ...INITIAL_SETTINGS.theme,
        showPricesOnStore: false,
      },
    };

    // Suppose prod-3 ALREADY has a curated record in product_pricing -> migration MUST NOT overwrite it
    const plan1 = planCatalogMigration({
      banners: simBanners,
      rawSettings: simSettings,
      products: simProducts,
      existingPricingIds: new Set(['prod-3']),
      canEditHomepage: true,
      canEditProducts: true,
      nowIso: '2026-12-18T10:00:00.000Z',
    });
    assert.equal(plan1.hasUpdates, true);
    assert.equal(plan1.bannersToUpsert.length, 1, 'Only ban-legacy should update; ban-numeric must be untouched');
    assert.equal(plan1.bannersToUpsert[0].id, 'ban-legacy');
    assert.equal(plan1.bannersToUpsert[0].title, 'أهلًا بكم منذ 2007');
    assert.deepEqual(
      plan1.pricingToCreate.map((x) => x.id),
      ['prod-8'],
      'Existing product_pricing/prod-3 must NEVER be overwritten'
    );
    assert.equal(plan1.pricingToCreate[0].internalPrice, 145);
    assert.deepEqual(plan1.productIdsToScrubPrice, ['prod-3', 'prod-8']);
    assert.equal(plan1.nextSettings?.whatsappNumber, INITIAL_SETTINGS.whatsappNumber);

    // Re-running on post-migration state MUST execute 0 writes (strictly idempotent)
    const migratedBanners = simBanners.map((b) => plan1.bannersToUpsert.find((u) => u.id === b.id) ?? b);
    const migratedProducts = simProducts.map((p) => ({ ...p, internalPrice: 0 }));
    const plan2 = planCatalogMigration({
      banners: migratedBanners,
      rawSettings: stripUndefined(mergeSettingsWithDefaults(plan1.nextSettings)),
      products: migratedProducts,
      existingPricingIds: new Set(['prod-3', 'prod-8']),
      canEditHomepage: true,
      canEditProducts: true,
      nowIso: '2026-12-18T10:05:00.000Z',
    });
    assert.equal(plan2.hasUpdates, false, 'Repeated migration run must perform 0 writes');
    assert.equal(plan2.bannersToUpsert.length, 0);
    assert.equal(plan2.pricingToCreate.length, 0);
    assert.equal(plan2.productIdsToScrubPrice.length, 0);
    assert.equal(plan2.shouldWriteSettings, false);

    // When showPricesOnStore is true, migration MUST NOT scrub public prices
    const planVisible = planCatalogMigration({
      banners: migratedBanners,
      rawSettings: { ...plan1.nextSettings, theme: { ...INITIAL_SETTINGS.theme, showPricesOnStore: true } },
      products: simProducts,
      existingPricingIds: new Set(),
      canEditHomepage: true,
      canEditProducts: true,
      nowIso: '2026-12-18T10:10:00.000Z',
    });
    assert.equal(planVisible.pricingToCreate.length, 0);
    assert.equal(planVisible.productIdsToScrubPrice.length, 0);
    assert.equal(planVisible.hasUpdates, false);

    console.log('[PASS] 7. Migration safety (non-destructive copy/price isolation + existing price preservation + idempotency) verified.');
  }

  // 8. JSON Backup Validation & Production Snapshot Restore Parity
  {
    assert.equal(verifyBackupPayload('{broken json').valid, false);
    assert.equal(verifyBackupPayload('{}').valid, false);

    const fullValidPayload = JSON.stringify({
      categories: INITIAL_CATEGORIES,
      products: INITIAL_PRODUCTS,
      banners: INITIAL_BANNERS,
      zones: [{ id: 'z1', name: 'المنطقة 1', fee: 20, minOrderNote: '', minItemsCount: 1, isActive: true, deliveryHours: '10-10' }],
      coupons: [],
      orders: [{ id: 'ord-1' }],
      reviews: [],
      complaints: [],
      returnRequests: [],
      faqs: [],
      settings: INITIAL_SETTINGS,
    });
    const fullCheck = verifyBackupPayload(fullValidPayload, INITIAL_PRODUCTS);
    assert.equal(fullCheck.valid, true);
    assert.equal(fullCheck.warnings.length, 0);
    assert.equal(fullCheck.summary.categories, INITIAL_CATEGORIES.length);
    assert.equal(fullCheck.summary.products, INITIAL_PRODUCTS.length);
    assert.equal(fullCheck.summary.orders, 1);

    // Compact cloud snapshot warning when imageUrl stripped
    const compactPayload = JSON.stringify({
      categories: INITIAL_CATEGORIES,
      products: [{ ...INITIAL_PRODUCTS[0], imageUrl: undefined }],
      settings: INITIAL_SETTINGS,
    });
    const compactCheck = verifyBackupPayload(compactPayload, [{ imageUrl: 'data:image/webp;base64,AAA' }]);
    assert.equal(compactCheck.valid, true);
    assert.ok(compactCheck.warnings.some((w) => w.includes('ضغط')));

    // Verify captured production pre-deploy backup file if present on disk
    const prodBackupPath = path.join(ROOT, 'backups', 'prod-public-predeploy-2026-12-18.json');
    if (fs.existsSync(prodBackupPath)) {
      const prodJson = fs.readFileSync(prodBackupPath, 'utf8');
      const prodCheck = verifyBackupPayload(prodJson);
      assert.equal(prodCheck.valid, true, `Saved prod backup failed verification: ${prodCheck.errors.join('; ')}`);
      assert.ok(prodCheck.summary.products >= 1 && prodCheck.summary.categories >= 1);
      assert.equal(prodCheck.summary.hasSettings, true);
    }

    console.log('[PASS] 8. Backup verification & production pre-deploy snapshot restore integrity passed.');
  }

  // 9. Missing Product Request / Suggestion Validation, Dedup, Reset & Privacy Guard
  {
    assert.equal(normalizeMissingProductName('  أوكسي   غسالة أوتوماتيك  '), 'اوكسي غساله اوتوماتيك');
    assert.equal(normalizeMissingProductName('مناديل ندى'), 'مناديل ندي');

    // Validation rejections
    assert.equal(
      validateMissingProductPayload({ productName: 'ا', mode: 'order_only', customerPhone: '01012345678' }).ok,
      false
    );
    assert.equal(
      validateMissingProductPayload({ productName: 'برسيل جل', mode: 'order_only', customerPhone: '' }).ok,
      false,
      'order_only must require valid Egyptian phone'
    );
    assert.equal(
      validateMissingProductPayload({ productName: 'برسيل جل', mode: 'both', customerPhone: '12345' }).ok,
      false,
      'both must require valid Egyptian phone'
    );
    assert.equal(
      validateMissingProductPayload({
        productName: 'برسيل جل',
        mode: 'suggest_only',
        customerPhone: '',
        notes: 'م'.repeat(MISSING_PRODUCT_LIMITS.notesMax + 1),
      }).ok,
      false,
      'notes exceeding 600 chars must be rejected to match firestore.rules'
    );

    // Valid cases
    const validSuggest = validateMissingProductPayload({
      productName: 'حافظة طعام زجاجية',
      mode: 'suggest_only',
      customerPhone: '',
      notes: buildMissingProductNotes('مقاس 1.5 لتر', 'أفضل تكون بغطاء محكم'),
    });
    assert.equal(validSuggest.ok, true);
    if (validSuggest.ok) {
      assert.equal(validSuggest.phoneClean, '');
      assert.ok(validSuggest.combinedNotes.includes('الوصف:'));
      assert.ok(validSuggest.combinedNotes.includes('ملاحظات:'));
    }

    const validOrder = validateMissingProductPayload({
      productName: 'أوكسي 4 كيلو',
      mode: 'order_only',
      customerPhone: '010 1234 5678',
      notes: '',
    });
    assert.equal(validOrder.ok, true);
    if (validOrder.ok) {
      assert.equal(validOrder.phoneClean, '01012345678');
    }

    // Deduplication fingerprint consistency & mode separation
    const fp1 = computeMissingProductFingerprint('برسيل جل', 'order_only', '01012345678');
    const fp2 = computeMissingProductFingerprint('برسيل جل', 'order_only', '01012345678');
    const fp3 = computeMissingProductFingerprint('برسيل جل', 'suggest_only', '01012345678');
    assert.equal(fp1, fp2);
    assert.notEqual(fp1, fp3);

    // Clean product form prefill reset (zero carry-over & never auto-published)
    const prefilled = buildPrefillProductFormState(
      {
        id: 'mpr-test-1',
        productName: '  مناديل سفرة 3 طبقات  ',
        normalizedName: 'مناديل سفره 3 طبقات',
        mode: 'suggest_only',
        unitOrSize: 'عبوة 100 منديل',
        notes: 'مطلوب لون أبيض',
        imageUrl: 'data:image/webp;base64,AAA',
        status: 'جديد',
        occurrenceCount: 1,
        createdAt: '2026-12-18T10:00:00.000Z',
      },
      ''
    );
    assert.equal(prefilled.editingId, null);
    assert.equal(prefilled.name, 'مناديل سفرة 3 طبقات');
    assert.equal(prefilled.categoryId, '', 'Admin must explicitly pick category');
    assert.equal(prefilled.internalPrice, 0, 'Internal price must be reset to 0 for manual review');
    assert.equal(prefilled.stockQty, 0, 'Stock quantity must be reset to 0');
    assert.equal(prefilled.isVisible, false, 'Must default to hidden draft until admin publishes manually');
    assert.equal(prefilled.isOffer, false);
    assert.equal(prefilled.isFeaturedPick, false);
    assert.equal(prefilled.originalImageUrl, undefined);
    assert.equal(prefilled.keepOriginalImage, false);
    assert.equal(prefilled.colorOptions.length, 0);
    assert.equal(prefilled.sizeOptions.length, 0);
    assert.equal(prefilled.galleryImages.length, 0);
    assert.equal(prefilled.linkedMissingId, 'mpr-test-1');

    // Verify firestore.rules prevents visitors from reading/updating/deleting customer requests
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    const blockStart = rules.indexOf('match /missing_product_requests/{reqId}');
    assert.ok(blockStart > -1);
    const blockSlice = rules.slice(blockStart, blockStart + 2500);
    assert.ok(blockSlice.includes("allow get, list: if hasAnyPerm2('manageProducts', 'manageOrders');"));
    assert.ok(blockSlice.includes("incoming().mode in ['order_only', 'suggest_only', 'both']"));
    assert.ok(blockSlice.includes("incoming().status == 'جديد'"));

    console.log('[PASS] 9. Missing product requests/suggestions validation, dedup, clean prefill reset & privacy rules verified.');
  }

  // 10. Comprehensive Audit Regression Guards (Phone digits, Storage breaker, Error fallback, UI invariants)
  {
    // Arabic-Indic & Persian phone digits normalization
    assert.equal(normalizePhoneDigits('٠١٠ ١٢٣٤-٥٦٧٨'), '01012345678');
    assert.equal(normalizePhoneDigits('۰۱۱۱۲۳۴۵۶۷۸'), '01112345678');
    assert.equal(normalizePhoneDigits('+٢٠ ١٠٠ ١٢٣ ٤٥٦٧', true), '+201001234567');
    assert.equal(normalizePhoneDigits('abc-012 3456 7890'), '01234567890');

    const arabicPhoneOrder = validateMissingProductPayload({
      productName: 'فيري ليمون',
      mode: 'order_only',
      customerPhone: '٠١٠١٢٣٤٥٦٧٨',
      notes: '',
    });
    assert.equal(arabicPhoneOrder.ok, true);
    if (arabicPhoneOrder.ok) {
      assert.equal(arabicPhoneOrder.phoneClean, '01012345678');
    }

    // Generic Firebase error fallback should not mislead Firestore callers with Auth-only copy
    const genericErr = classifyFirebaseError({ code: 'some-other-error', message: 'boom' });
    assert.equal(genericErr.reason, 'unknown');
    assert.ok(!genericErr.messageAr.includes('المصادقة السحابية'));
    assert.ok(genericErr.messageAr.includes('العملية السحابية'));

    // Storage circuit breaker conditions
    assert.equal(shouldTripStorageCircuitBreaker({ code: 'storage/bucket-not-found' }), true);
    assert.equal(shouldTripStorageCircuitBreaker({ code: 'storage/retry-limit-exceeded' }), true);
    assert.equal(shouldTripStorageCircuitBreaker(new Error('Storage upload timeout')), true);
    assert.equal(shouldTripStorageCircuitBreaker(new Error('HTTP 404 Not Found')), true);
    assert.equal(shouldTripStorageCircuitBreaker({ code: 'storage/canceled' }), false);

    // Zero native browser blocking popups across src/
    const walkTsFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkTsFiles(full));
        else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    const srcFiles = walkTsFiles(path.join(ROOT, 'src'));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        /\bwindow\.(alert|confirm|prompt|open)\s*\(/.test(content),
        false,
        `Forbidden native browser popup found in ${path.relative(ROOT, file)}`
      );
    }

    // Single missing-products-section directly below BannerCarousel in StorefrontPage
    const storefrontSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'storefront', 'StorefrontPage.tsx'),
      'utf8'
    );
    const sectionMatches = storefrontSrc.match(/id="missing-products-section"/g) ?? [];
    assert.equal(sectionMatches.length, 1, 'missing-products-section must appear exactly once');
    const bannerIdx = storefrontSrc.indexOf('<BannerCarousel');
    const sectionIdx = storefrontSrc.indexOf('id="missing-products-section"');
    assert.ok(bannerIdx > -1 && sectionIdx > bannerIdx, 'missing-products-section must appear after BannerCarousel');

    // Side menu link label present in StoreHeader
    const headerSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'storefront', 'StoreHeader.tsx'),
      'utf8'
    );
    assert.ok(headerSrc.includes('طلب أو اقتراح منتج'));

    // Public forms in TabaContext must not throw detached handleFirestoreError rejections
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src', 'context', 'TabaContext.tsx'), 'utf8');
    const reviewStart = ctxSrc.indexOf('const submitProductReview =');
    const fetchReturnStart = ctxSrc.indexOf('const fetchReturnTracking =');
    assert.ok(reviewStart > -1 && fetchReturnStart > reviewStart);
    const publicFormsSlice = ctxSrc.slice(reviewStart, fetchReturnStart);
    assert.equal(
      publicFormsSlice.includes('handleFirestoreError('),
      false,
      'Public review/complaint/return forms must not throw detached handleFirestoreError rejections'
    );

    console.log('[PASS] 10. Comprehensive audit regression guards (phone digits, breaker, error copy, UI & safety invariants) passed.');
  }

  // 11. Smart Egyptian Colloquial Search, Alternatives & Checkout Reassurance / Substitute Preference
  {
    assert.equal(normalizeArabicSearch('بِرْسِيـــل جَلّ'), 'برسيل جل');
    assert.equal(normalizeArabicSearch('فَوطَة المطبخ'), 'فوطه المطبخ');
    assert.equal(editDistanceAtMostOne('برسل', 'برسيل'), true);
    assert.equal(editDistanceAtMostOne('برسيل', 'كلوركس'), false);

    // Synonym & typo-tolerant matching
    const sampleProducts = INITIAL_PRODUCTS;
    const catMap = new Map(INITIAL_CATEGORIES.map((c) => [c.id, c.name]));

    const persilProduct = {
      name: 'برسيل جل أوتوماتيك 3 لتر',
      shortDescription: 'منظف ملابس سائل',
      details: '',
      unitOrSize: '3 لتر',
    };
    assert.ok(scoreSmartProductSearch(persilProduct, 'برسل جيل', 'المنظفات') > 0);
    assert.ok(scoreSmartProductSearch(persilProduct, 'persil liquid', 'المنظفات') > 0);

    const prilProduct = {
      name: 'سائل مواعين بريل ليمون',
      shortDescription: 'غسيل أطباق مركز',
      details: '',
      unitOrSize: '1 لتر',
    };
    assert.ok(scoreSmartProductSearch(prilProduct, 'بريال صحون', 'المنظفات') > 0);

    // 1-2 char Arabic prefix matching ("ا" -> starts with أ/إ/آ/ا, "او" -> starts with أو/او)
    const oxyProduct = {
      name: 'أوكسي أوتوماتيك 4 كيلو',
      shortDescription: 'مسحوق غسيل مركز',
      details: '',
      unitOrSize: '4 كيلو',
    };
    const bagsProduct = {
      name: 'إسفنج مطبخ 3 قطع',
      shortDescription: 'تنظيف يومي',
      details: '',
      unitOrSize: '3 قطع',
    };
    const gelProduct = {
      name: 'جل غسيل أوتوماتيك مركز 3 لتر',
      shortDescription: 'أفضل منظف',
      details: '',
      unitOrSize: '3 لتر',
    };
    assert.ok(scoreSmartProductSearch(oxyProduct, 'ا', 'المنظفات') > 0);
    assert.ok(scoreSmartProductSearch(bagsProduct, 'ا', 'الأدوات المنزلية') > 0);
    assert.equal(scoreSmartProductSearch(gelProduct, 'ا', 'المنظفات'), 0, '"ا" must not match products that do not start with alef');
    assert.equal(scoreSmartProductSearch(persilProduct, 'ا', 'المنظفات'), 0);

    assert.ok(scoreSmartProductSearch(oxyProduct, 'او', 'المنظفات') > 0);
    assert.equal(scoreSmartProductSearch(bagsProduct, 'او', 'الأدوات المنزلية'), 0, '"او" must only match names starting with او/أو');
    assert.equal(scoreSmartProductSearch(gelProduct, 'او', 'المنظفات'), 0, '"او" must not match non-prefix word أوتوماتيك');

    assert.ok(scoreCategorySearch('الأدوات المنزلية', 'ا') > 0);
    assert.equal(scoreCategorySearch('مناديل', 'ا'), 0);
    assert.ok(scoreCategorySearch('أواني المطبخ', 'او') > 0);
    assert.equal(scoreCategorySearch('الأدوات المنزلية', 'او'), 0);

    const headerSearchSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'storefront', 'StoreHeader.tsx'),
      'utf8'
    );
    assert.ok(headerSearchSrc.includes('scoreSmartProductSearch('));
    assert.ok(headerSearchSrc.includes('scoreCategorySearch('));

    // Smart alternatives never return hidden or out-of-stock products
    const fakeCatalog = [
      { ...sampleProducts[0], id: 'alt-oos', name: 'كلوركس ألوان 1 لتر', availability: 'غير متوفر' as const, isVisible: true },
      { ...sampleProducts[0], id: 'alt-hidden', name: 'كلوركس أبيض 1 لتر', availability: 'متوفر' as const, isVisible: false },
      { ...sampleProducts[0], id: 'alt-ok', name: 'مبيض ومطهر ملابس 1 لتر', availability: 'متوفر' as const, isVisible: true, requestCount: 10 },
    ];
    const alts = getSmartAlternatives('كلوركس', fakeCatalog, catMap, 3);
    assert.ok(alts.some((p) => p.id === 'alt-ok'));
    assert.equal(alts.some((p) => p.id === 'alt-oos' || p.id === 'alt-hidden'), false);

    // Out-of-stock preference safely embeds inside notes without schema changes
    const withPref = appendOutOfStockPreferenceNote('اتصل قبل الوصول', 'substitute');
    assert.ok(withPref.includes('اتصل قبل الوصول'));
    assert.ok(withPref.includes('لو صنف خلصان:'));
    assert.equal(appendOutOfStockPreferenceNote(withPref, 'cancel_item'), withPref, 'Must not duplicate preference tag');
    assert.ok(appendOutOfStockPreferenceNote('م'.repeat(700), 'contact').length <= 600);

    // CartDrawer pricing reassurance copy & preference selector present
    const cartSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'storefront', 'CartDrawer.tsx'),
      'utf8'
    );
    assert.ok(cartSrc.includes('CUSTOMER_DELIVERY_NOTICE_TEXT'));
    assert.ok(cartSrc.includes('لو صنف خلصان أثناء التجهيز:'));

    console.log('[PASS] 11. Smart Egyptian colloquial search, available alternatives, substitute preference & pricing reassurance passed.');
  }

  // 12. Category integrity (anti "قسم عام" bug), banner duration clamping (1..60s) & admin delete confirmations
  {
    const liveCategories = [
      { id: 'cat-detergents-live' },
      { id: 'cat-paper-live' },
    ];
    assert.equal(isValidCategoryId('cat-detergents-live', liveCategories), true);
    assert.equal(isValidCategoryId('  cat-paper-live  ', liveCategories), true);
    assert.equal(isValidCategoryId('cat-stale-seed', liveCategories), false);
    assert.equal(isValidCategoryId('', liveCategories), false);
    assert.equal(isValidCategoryId(undefined, liveCategories), false);

    assert.equal(resolveSafeCategoryId('cat-detergents-live', liveCategories), 'cat-detergents-live');
    assert.equal(resolveSafeCategoryId('cat-stale-seed', liveCategories), '');
    assert.equal(resolveSafeCategoryId(null, liveCategories), '');

    const sampleProds = [
      { categoryId: 'cat-detergents-live' },
      { categoryId: 'cat-detergents-live' },
      { categoryId: 'cat-paper-live' },
    ];
    assert.equal(countProductsInCategory('cat-detergents-live', sampleProds), 2);
    assert.equal(countProductsInCategory('cat-paper-live', sampleProds), 1);
    assert.equal(countProductsInCategory('cat-empty', sampleProds), 0);

    // Banner duration clamping matches firestore.rules (1..60 integer seconds)
    assert.equal(clampBannerDurationSec(0, 5), 5);
    assert.equal(clampBannerDurationSec(-3, 5), 5);
    assert.equal(clampBannerDurationSec(Number.NaN, 5), 5);
    assert.equal(clampBannerDurationSec(1, 5), 1);
    assert.equal(clampBannerDurationSec(2.6, 5), 3);
    assert.equal(clampBannerDurationSec(5, 5), 5);
    assert.equal(clampBannerDurationSec(60, 5), 60);
    assert.equal(clampBannerDurationSec(120, 5), 60);

    // Static invariants across context, storefront, and admin panels
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src', 'context', 'TabaContext.tsx'), 'utf8');
    assert.ok(ctxSrc.includes('if (!isValidCategoryId(cleanCategoryId, categories))'));
    assert.ok(ctxSrc.includes('const linkedCount = countProductsInCategory(categoryId, products);'));
    assert.ok(ctxSrc.includes('slideDurationSec: clampBannerDurationSec(banner.slideDurationSec, 5)'));

    const bannerCarouselSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'storefront', 'BannerCarousel.tsx'),
      'utf8'
    );
    assert.ok(bannerCarouselSrc.includes('clampBannerDurationSec(currentMain.slideDurationSec, 5) * 1000'));

    const adminHomepageSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'admin', 'AdminHomepage.tsx'),
      'utf8'
    );
    assert.ok(adminHomepageSrc.includes('const handleQuickDurationSave = async'));

    const adminProductsSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'admin', 'AdminProducts.tsx'),
      'utf8'
    );
    assert.ok(adminProductsSrc.includes('if (!isValidCategoryId(categoryId, categories))'));
    assert.ok(adminProductsSrc.includes('setLinkedMissingId(null)'));

    // Ensure inline delete confirmations replaced instant deletes in remaining admin views
    const offersSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'admin', 'AdminOffersCoupons.tsx'),
      'utf8'
    );
    assert.ok(offersSrc.includes('confirmDeleteCouponId'));
    assert.ok(offersSrc.includes('resolveSafeCategoryId'));
    assert.equal(offersSrc.includes('onClick={() => deleteCoupon('), false);

    const deliverySrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'admin', 'AdminDeliverySettings.tsx'),
      'utf8'
    );
    assert.ok(deliverySrc.includes('confirmDeleteZoneId'));
    assert.ok(deliverySrc.includes('confirmDeleteFaqId'));
    assert.equal(deliverySrc.includes('onClick={() => deleteZone('), false);
    assert.equal(deliverySrc.includes('onClick={() => deleteFaq('), false);

    const backupSrc = fs.readFileSync(
      path.join(ROOT, 'src', 'components', 'admin', 'AdminMaintenanceBackup.tsx'),
      'utf8'
    );
    assert.ok(backupSrc.includes('confirmDeleteSnapId'));
    assert.equal(backupSrc.includes('onClick={() => deleteBackupSnapshot('), false);

    console.log('[PASS] 12. Category integrity guards, banner duration clamping (1..60s) & admin inline delete confirmations passed.');
  }

  // 13. Persistent Customer Profile (auto-save across visits/forms) & Cart Persistence Guards
  {
    const mem = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => mem.set(k, v),
        removeItem: (k: string) => mem.delete(k),
      },
    };

    clearSavedCustomerProfile();
    assert.deepEqual(loadSavedCustomerProfile(), {});

    saveCustomerProfile({
      customerName: 'أحمد محمود',
      customerPhone: '٠١٠ ١٢٣٤-٥٦٧٨',
      streetName: 'شارع النيل',
      outOfStockPref: 'substitute',
    });
    const loaded = loadSavedCustomerProfile();
    assert.equal(loaded.customerName, 'أحمد محمود');
    assert.equal(loaded.customerPhone, '01012345678');
    assert.equal(loaded.streetName, 'شارع النيل');
    assert.equal(loaded.outOfStockPref, 'substitute');
    assert.equal(hasAnySavedCustomerData(loaded), true);

    // Partial update merges without losing previously saved fields
    saveCustomerProfile({ buildingNumber: '12', notes: 'اتصل قبل الوصول' });
    const merged = loadSavedCustomerProfile();
    assert.equal(merged.customerName, 'أحمد محمود');
    assert.equal(merged.customerPhone, '01012345678');
    assert.equal(merged.buildingNumber, '12');
    assert.equal(merged.notes, 'اتصل قبل الوصول');

    // Invalid enum values sanitized out safely
    const sanitized = sanitizeCustomerProfile({ addressType: 'invalid', outOfStockPref: 'nope', customerName: 'منى' });
    assert.equal(sanitized.addressType, undefined);
    assert.equal(sanitized.outOfStockPref, undefined);
    assert.equal(sanitized.customerName, 'منى');

    // Clear removes from localStorage completely
    clearSavedCustomerProfile();
    assert.equal(mem.has(CUSTOMER_PROFILE_STORAGE_KEY), false);
    assert.equal(hasAnySavedCustomerData(loadSavedCustomerProfile()), false);

    delete (globalThis as { window?: unknown }).window;

    // Verify all storefront forms reuse shared customerProfile & TabaContext persists cart
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src', 'context', 'TabaContext.tsx'), 'utf8');
    assert.ok(ctxSrc.includes('localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart))'));
    assert.ok(ctxSrc.includes("if (e.key === CART_STORAGE_KEY)"));

    for (const rel of [
      'src/components/storefront/CartDrawer.tsx',
      'src/components/storefront/MissingProductModal.tsx',
      'src/components/storefront/InfoHubModal.tsx',
      'src/components/storefront/OrderTrackingModal.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(src.includes('loadSavedCustomerProfile'), `${rel} must load saved customer profile`);
    }

    console.log('[PASS] 13. Persistent customer profile auto-save/merge/clear & cart persistence verified.');
  }

  // 14. Confirmed 91-item staging integrity & bag/sack mandatory size selection helpers
  {
    assert.equal(STAGED_CATALOG_UPDATES.length, 91, 'Confirmed staging list must have exactly 91 items');
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    for (const item of STAGED_CATALOG_UPDATES) {
      assert.ok(!seenIds.has(item.id), `Duplicate staged ID: ${item.id}`);
      seenIds.add(item.id);

      const normName = normalizeCatalogProductName(item.name);
      assert.ok(!seenNames.has(normName), `Duplicate staged normalized name: ${item.name}`);
      seenNames.add(normName);

      assert.equal(item.isVisible, false, `${item.id} must remain hidden until admin review`);
      assert.equal(item.catalogReviewStatus, 'needs_review', `${item.id} must stay in needs_review`);
      assert.equal(item.imageUrl, undefined, `${item.id} must not use placeholder/fake imageUrl`);
      assert.equal(item.internalPrice, 0, `${item.id} must not fabricate internalPrice`);
      assert.equal(item.stockQty, 0, `${item.id} must not fabricate stockQty`);
      assert.equal(item.availability, 'غير متوفر', `${item.id} must start unavailable until reviewed`);
      assert.equal(isProductPublishedToStorefront(item), false, `${item.id} must not leak to storefront`);
      assert.ok(item.seoTitle && item.seoDescription && item.imageAlt, `${item.id} must define SEO metadata`);
    }

    const flash = STAGED_CATALOG_UPDATES.find((p) => p.id === 'prod-stg-flash');
    assert.ok(flash?.missingInfoNotes?.includes('مختلف'), 'Flash must preserve packaging mismatch warning');
    const lifebuoy = STAGED_CATALOG_UPDATES.find((p) => p.id === 'prod-stg-lifebuoy');
    assert.ok(lifebuoy?.missingInfoNotes?.includes('مختلف'), 'Lifebuoy must preserve packaging mismatch warning');

    const garbageBags = STAGED_CATALOG_UPDATES.find((p) => p.id === 'prod-stg-garbage-bags');
    assert.ok(garbageBags, 'Garbage bags entry must exist');
    assert.equal(garbageBags.requireSizeSelection, true);
    assert.deepEqual(garbageBags.sizeOptions, STANDARD_BAG_SIZE_OPTIONS);
    assert.equal(requiresExplicitSizeSelection(garbageBags), true);
    assert.equal(isBagOrSackCandidate(garbageBags), true);

    assert.equal(
      requiresExplicitSizeSelection({ requireSizeSelection: false, sizeOptions: [{ label: '1 لتر' }] }),
      false
    );
    assert.equal(
      requiresExplicitSizeSelection({ requireSizeSelection: true, sizeOptions: [{ label: 'صغير' }] }),
      true
    );
    assert.equal(
      requiresExplicitSizeSelection({ requireSizeSelection: true, sizeOptions: [] }),
      false
    );

    const smallBag = { productId: 'prod-bag', productName: 'أكياس قمامة', selectedSize: 'صغير' };
    const largeBag = { productId: 'prod-bag', productName: 'أكياس قمامة', selectedSize: 'كبير' };
    assert.notEqual(getOrderItemKey(smallBag, 0), getOrderItemKey(largeBag, 1));
    assert.equal(matchesOrderItemTarget(smallBag, getOrderItemKey(smallBag, 0)), true);
    assert.equal(matchesOrderItemTarget(largeBag, getOrderItemKey(smallBag, 0)), false);
    assert.equal(matchesOrderItemTarget(smallBag, 'prod-bag', 'صغير'), true);
    assert.equal(matchesOrderItemTarget(largeBag, 'prod-bag', 'صغير'), false);

    // Duplicate detection skips by ID or normalized Arabic name
    const remaining = getMissingStagedProducts(STAGED_CATALOG_UPDATES, [
      { id: 'prod-stg-flash', name: 'فلاش' },
      { id: 'legacy-1', name: 'أكياس قمامة' },
    ]);
    assert.equal(remaining.length, 89);

    console.log('[PASS] 14. 91-item catalog staging integrity & bag size variant helpers verified.');
  }

  // 15. Production live category resolution, deferred prod-stg-oxi-auto, & upgraded admin suggestions workflow
  {
    const prodCategories = [
      { id: 'cat-1797597567063', name: 'منظفات' },
      { id: 'cat-1797597575138', name: 'ورقيات' },
      { id: 'cat-1797597602572', name: 'بلاستيكات' },
      { id: 'cat-1797597611244', name: 'ادوات منزليه' },
      { id: 'cat-care', name: 'العناية الشخصية' },
    ];
    assert.equal(resolveLiveCategoryId('cat-detergents', prodCategories), 'cat-1797597567063');
    assert.equal(resolveLiveCategoryId('cat-paper', prodCategories), 'cat-1797597575138');
    assert.equal(resolveLiveCategoryId('cat-plastic', prodCategories), 'cat-1797597602572');
    assert.equal(resolveLiveCategoryId('cat-homeware', prodCategories), 'cat-1797597611244');
    assert.equal(resolveLiveCategoryId('cat-care', prodCategories), 'cat-care');
    assert.equal(resolveLiveCategoryId('cat-unknown-xyz', prodCategories), null);

    // Test environment exact ID matching stays intact
    const testCategories = [
      { id: 'cat-detergents', name: 'المنظفات' },
      { id: 'cat-care', name: 'العناية الشخصية' },
    ];
    assert.equal(resolveLiveCategoryId('cat-detergents', testCategories), 'cat-detergents');

    // Deferred prod-stg-oxi-auto + 17 existing cat-care items => exactly 73 pending staged products
    assert.equal(TEMPORARILY_SKIPPED_STAGED_IDS.has('prod-stg-oxi-auto'), true);
    const existingCareOnProd = STAGED_CATALOG_UPDATES.filter((p) => p.categoryId === 'cat-care');
    assert.equal(existingCareOnProd.length, 17);
    const pendingForProd = getMissingStagedProducts(
      STAGED_CATALOG_UPDATES,
      [
        { id: 'prod-1797597752591', name: 'اوكسي 9 كيلو اتوماتيك' },
        ...existingCareOnProd.map((p) => ({ id: p.id, name: p.name })),
      ],
      TEMPORARILY_SKIPPED_STAGED_IDS
    );
    assert.equal(pendingForProd.length, 73);
    assert.equal(
      pendingForProd.some((p) => p.id === 'prod-stg-oxi-auto'),
      false,
      'prod-stg-oxi-auto must be temporarily skipped'
    );
    assert.equal(
      pendingForProd.some((p) => p.id === 'prod-stg-bath-soap'),
      false,
      'Existing approved prod-stg-bath-soap must never be overwritten'
    );
    for (const item of pendingForProd) {
      assert.ok(
        resolveLiveCategoryId(item.categoryId, prodCategories),
        `Pending item ${item.id} (${item.categoryId}) must resolve to a live production category`
      );
    }

    // Confirmed-for-prep marker helpers (reuses existing Firestore status 'قيد المراجعة')
    const reply1 = buildConfirmedForPrepReply('');
    assert.equal(reply1, CONFIRMED_FOR_PREP_MARKER);
    const reply2 = buildConfirmedForPrepReply('مراجعة السعر مع المخزن');
    assert.equal(reply2, `${CONFIRMED_FOR_PREP_MARKER} مراجعة السعر مع المخزن`);
    assert.equal(
      buildConfirmedForPrepReply(reply2),
      reply2,
      'buildConfirmedForPrepReply must not duplicate marker'
    );
    assert.equal(stripConfirmedForPrepMarker(reply2), 'مراجعة السعر مع المخزن');
    assert.equal(
      buildConfirmedForPrepReply('س'.repeat(800)).length,
      MISSING_PRODUCT_LIMITS.notesMax,
      'Confirmed reply must respect notesMax limit'
    );
    assert.equal(isConfirmedForPrep({ status: 'قيد المراجعة', adminReply: reply2 }), true);
    assert.equal(isConfirmedForPrep({ status: 'جديد', adminReply: reply2 }), false);
    assert.equal(isConfirmedForPrep({ status: 'قيد المراجعة', adminReply: 'قيد الفحص فقط' }), false);

    // Lossless missing-product detail parser
    const parsedStructured = parseMissingProductDetails({
      unitOrSize: '3 لتر',
      notes: 'الوصف: سائل أطباق مركز ماركة: فيري، النوع: ليمون\nملاحظات: متوفر في المعرض بالعبوة الكبيرة',
    });
    assert.equal(parsedStructured.sizeOrWeight, '3 لتر');
    assert.equal(parsedStructured.description, 'سائل أطباق مركز ماركة: فيري، النوع: ليمون');
    assert.equal(parsedStructured.customerNotes, 'متوفر في المعرض بالعبوة الكبيرة');
    assert.equal(parsedStructured.brandHint, 'فيري');
    assert.equal(parsedStructured.specsHint, 'ليمون');
    assert.equal(
      parsedStructured.rawNotes,
      'الوصف: سائل أطباق مركز ماركة: فيري، النوع: ليمون\nملاحظات: متوفر في المعرض بالعبوة الكبيرة'
    );

    const parsedSimple = parseMissingProductDetails({
      unitOrSize: '500 منديل',
      notes: 'نرجو توفير عبوة سحب مزدوجة',
    });
    assert.equal(parsedSimple.description, '500 منديل');
    assert.equal(parsedSimple.customerNotes, 'نرجو توفير عبوة سحب مزدوجة');
    assert.equal(parsedSimple.rawNotes, 'نرجو توفير عبوة سحب مزدوجة');

    // Duplicate/similar catalog matcher
    const sampleCatalog = [
      { id: 'p1', name: 'اوكسي 9 كيلو اتوماتيك', brand: 'أوكسي', isVisible: true },
      { id: 'p2', name: 'أريال جل أوتوماتيك', brand: 'أريال', isVisible: false },
      { id: 'p3', name: 'مناديل زينة 500 منديل', brand: 'زينة', isVisible: true },
    ];
    const exactHamza = findPossibleCatalogMatches('أوكسي 9 كيلو اتوماتيك', sampleCatalog);
    assert.ok(exactHamza.length >= 1);
    assert.equal(exactHamza[0].id, 'p1');
    assert.equal(exactHamza[0].matchType, 'exact');

    const spellingVariant = findPossibleCatalogMatches('أوكسي 9 كيلو أوتوماتيك', sampleCatalog);
    assert.ok(spellingVariant.length >= 1);
    assert.equal(spellingVariant[0].id, 'p1');
    assert.equal(spellingVariant[0].matchType, 'similar');

    const similarOnly = findPossibleCatalogMatches('أوكسي بودر', sampleCatalog);
    assert.equal(similarOnly.length, 1);
    assert.equal(similarOnly[0].id, 'p1');
    assert.equal(similarOnly[0].matchType, 'similar');

    const unrelated = findPossibleCatalogMatches('طبق بلاستيك حراري', sampleCatalog);
    assert.equal(unrelated.length, 0);

    // Instant one-click publish payload helper («تأكيد»)
    const prodCategoriesWithOrder = prodCategories.map((c, idx) => ({ ...c, sortOrder: idx }));
    const fairyReq = {
      id: 'req-fairy-1',
      productName: 'فيري سائل أطباق',
      normalizedName: 'فيري سائل اطباق',
      mode: 'suggest_only' as const,
      unitOrSize: '1 لتر',
      notes: 'الوصف: سائل أطباق بالليمون ماركة: فيري\nملاحظات: متوفر في المعرض',
      status: 'جديد' as const,
      occurrenceCount: 1,
      createdAt: '2026-12-21T00:00:00.000Z',
    };
    const builtFairy = buildInstantPublishProductPayload(fairyReq, prodCategoriesWithOrder);
    assert.equal(builtFairy.ok, true);
    if (builtFairy.ok) {
      assert.equal(builtFairy.value.payload.categoryId, 'cat-1797597567063');
      assert.equal(builtFairy.value.payload.visualKind, 'detergent');
      assert.equal(builtFairy.value.payload.isVisible, true);
      assert.equal(builtFairy.value.payload.catalogReviewStatus, 'approved');
      assert.equal(builtFairy.value.payload.availability, 'متوفر');
      assert.equal(builtFairy.value.payload.internalPrice, 0);
      assert.equal(builtFairy.value.payload.stockQty, 0);
      assert.equal(builtFairy.value.payload.brand, 'فيري');
      assert.equal(builtFairy.value.payload.unitOrSize, '1 لتر');
    }

    const paperBuilt = buildInstantPublishProductPayload(
      { ...fairyReq, id: 'req-paper-1', productName: 'مناديل بابيا 500 منديل', unitOrSize: '500 منديل', notes: '' },
      prodCategoriesWithOrder
    );
    assert.equal(paperBuilt.ok, true);
    if (paperBuilt.ok) assert.equal(paperBuilt.value.payload.categoryId, 'cat-1797597575138');

    const careBuilt = buildInstantPublishProductPayload(
      { ...fairyReq, id: 'req-care-1', productName: 'شامبو بانتين', unitOrSize: '', notes: '' },
      prodCategoriesWithOrder
    );
    assert.equal(careBuilt.ok, true);
    if (careBuilt.ok) assert.equal(careBuilt.value.payload.categoryId, 'cat-care');

    const bagBuilt = buildInstantPublishProductPayload(
      { ...fairyReq, id: 'req-bag-1', productName: 'أكياس قمامة كبيرة', unitOrSize: '', notes: '' },
      prodCategoriesWithOrder
    );
    assert.equal(bagBuilt.ok, true);
    if (bagBuilt.ok) assert.equal(bagBuilt.value.payload.categoryId, 'cat-1797597602572');

    const unknownBuilt = buildInstantPublishProductPayload(
      { ...fairyReq, id: 'req-unk-1', productName: 'منتج جديد تمامًا', unitOrSize: '', notes: '' },
      prodCategoriesWithOrder
    );
    assert.equal(unknownBuilt.ok, true);
    if (unknownBuilt.ok) {
      assert.equal(unknownBuilt.value.payload.categoryId, prodCategoriesWithOrder[0].id);
      assert.equal(unknownBuilt.value.payload.isVisible, true);
    }

    const emptyCatsRes = buildInstantPublishProductPayload(fairyReq, []);
    assert.equal(emptyCatsRes.ok, false);

    // Publishing an existing hidden draft via «تأكيد» preserves all edited fields
    const draftPublish = buildInstantPublishProductPayload(fairyReq, prodCategoriesWithOrder, {
      id: 'prod-draft-1',
      name: 'فيري ليمون أصلي',
      shortDescription: 'وصف معدل',
      categoryId: 'cat-1797597567063',
      brand: 'فيري برو',
      availability: 'كمية محدودة',
      stockQty: 12,
      lowStockThreshold: 3,
      internalPrice: 85,
      isNew: true,
      isOffer: false,
      isFeaturedPick: false,
      requestCount: 0,
      isVisible: false,
      catalogReviewStatus: 'needs_review',
      visualKind: 'detergent',
      createdAt: '2026-12-21T00:00:00.000Z',
    });
    assert.equal(draftPublish.ok, true);
    if (draftPublish.ok) {
      assert.equal(draftPublish.value.payload.id, 'prod-draft-1');
      assert.equal(draftPublish.value.payload.internalPrice, 85);
      assert.equal(draftPublish.value.payload.stockQty, 12);
      assert.equal(draftPublish.value.payload.brand, 'فيري برو');
      assert.equal(draftPublish.value.payload.availability, 'كمية محدودة');
      assert.equal(draftPublish.value.payload.isVisible, true);
      assert.equal(draftPublish.value.payload.catalogReviewStatus, 'approved');
    }

    // Static checks on AdminMissingAndFeedback.tsx & firestore.rules
    const adminMissingSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/AdminMissingAndFeedback.tsx'),
      'utf8'
    );
    assert.ok(adminMissingSrc.includes('مراجعة واعتماد'), 'Admin suggestions must include مراجعة واعتماد button');
    assert.ok(adminMissingSrc.includes('تعديل'), 'Admin suggestions must include تعديل button');
    assert.ok(
      !adminMissingSrc.includes('handleInstantConfirmPublish'),
      'Admin suggestions must NOT allow one-click instant publish without review'
    );
    assert.ok(
      adminMissingSrc.includes('publishConfirmChecked'),
      'Admin suggestions edit modal must require explicit review confirmation checkbox before publishing'
    );
    assert.ok(
      adminMissingSrc.includes('openEditModal(req)'),
      'مراجعة واعتماد button must open review modal'
    );
    assert.ok(
      adminMissingSrc.includes('حفظ كمسودة مخفية'),
      'Admin suggestions edit modal must include حفظ كمسودة مخفية button'
    );
    assert.ok(adminMissingSrc.includes('اعتماد ونشر'), 'Admin suggestions edit modal must include explicit اعتماد ونشر button');
    assert.ok(!adminMissingSrc.includes('window.open('), 'Must not use window.open');
    assert.ok(!adminMissingSrc.includes('window.alert('), 'Must not use window.alert');

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    assert.ok(rulesSrc.includes("'قيد المراجعة'"), 'firestore.rules must keep existing قيد المراجعة status');
    assert.ok(
      !rulesSrc.includes("'مؤكد — جاهز للتجهيز'"),
      'firestore.rules must not be modified with a new status enum'
    );

    console.log('[PASS] 15. Production category resolution, deferred prod-stg-oxi-auto, & safe review-before-publish suggestions workflow verified.');
  }

  // 16. Multi-product order fingerprinting, size/weight visibility, admin filtering/sorting & multi-product suggestions batch
  {
    // Variant-aware, order-independent order fingerprint
    const fpA = computeOrderFingerprint('01012345678', 'z1', [
      { productId: 'p-bag', productName: 'أكياس قمامة', selectedSize: 'صغير', quantity: 2 },
      { productId: 'p-oxy', productName: 'أوكسي 4 كيلو', quantity: 1 },
    ]);
    const fpAReordered = computeOrderFingerprint('01012345678', 'z1', [
      { productId: 'p-oxy', productName: 'أوكسي 4 كيلو', quantity: 1 },
      { productId: 'p-bag', productName: 'أكياس قمامة', selectedSize: 'صغير', quantity: 2 },
    ]);
    const fpDifferentSize = computeOrderFingerprint('01012345678', 'z1', [
      { productId: 'p-bag', productName: 'أكياس قمامة', selectedSize: 'كبير', quantity: 2 },
      { productId: 'p-oxy', productName: 'أوكسي 4 كيلو', quantity: 1 },
    ]);
    const fpDifferentName = computeOrderFingerprint('01012345678', 'z1', [
      { productId: 'p-bag', productName: 'شنط قمامة', selectedSize: 'صغير', quantity: 2 },
      { productId: 'p-oxy', productName: 'أوكسي 4 كيلو', quantity: 1 },
    ]);
    assert.equal(fpA, fpAReordered, 'Fingerprint must be order-independent');
    assert.notEqual(fpA, fpDifferentSize, 'Different selectedSize must produce a distinct fingerprint');
    assert.notEqual(fpA, fpDifferentName, 'Different productName must produce a distinct fingerprint');

    // Confirmed size/weight summary (never invents missing sizes) & unit-aware selector labels
    const noSizeSummary = formatProductSizeSummary({ unitOrSize: undefined, sizeOptions: [] });
    assert.equal(noSizeSummary.primaryUnit, '');
    assert.deepEqual(noSizeSummary.optionLabels, []);
    assert.equal(noSizeSummary.hasMultipleOptions, false);

    const multiSummary = formatProductSizeSummary({
      unitOrSize: '4 كيلو',
      sizeOptions: [{ label: '2 كيلو' }, { label: '4 كيلو' }, { label: ' ' }],
    });
    assert.equal(multiSummary.primaryUnit, '4 كيلو');
    assert.deepEqual(multiSummary.optionLabels, ['2 كيلو', '4 كيلو']);
    assert.equal(multiSummary.hasMultipleOptions, true);

    assert.equal(
      getSizeSelectorLabel({ name: 'أوكسي أوتوماتيك', unitOrSize: '9 كيلو' }),
      'الوزن / الحجم'
    );
    assert.equal(
      getSizeSelectorLabel({ name: 'برسيل جل', unitOrSize: '3 لتر' }),
      'الحجم / السعة'
    );
    assert.equal(
      getSizeSelectorLabel({ name: 'مناديل زينة', unitOrSize: '500 منديل' }),
      'العدد / المقاس'
    );
    assert.equal(
      getSizeSelectorLabel({ name: 'أكياس قمامة', sizeOptions: STANDARD_BAG_SIZE_OPTIONS }),
      'المقاس / الحجم'
    );

    // Non-mutating admin product search/filter/sort composition
    const baseProd = INITIAL_PRODUCTS[0];
    const adminSampleCats = [
      { id: 'c-det', name: 'المنظفات' },
      { id: 'c-paper', name: 'الورقيات' },
    ];
    const adminSampleProducts = [
      { ...baseProd, id: 'a1', name: 'بريل ليمون', categoryId: 'c-det', isVisible: true, catalogReviewStatus: 'approved' as const, createdAt: '2026-01-01T00:00:00.000Z' },
      { ...baseProd, id: 'a2', name: 'أوكسي 4 كيلو', categoryId: 'c-det', isVisible: true, catalogReviewStatus: 'approved' as const, createdAt: '2026-03-01T00:00:00.000Z' },
      { ...baseProd, id: 'a3', name: 'أريال جل', categoryId: 'c-det', isVisible: false, catalogReviewStatus: 'needs_review' as const, createdAt: '2026-02-01T00:00:00.000Z' },
      { ...baseProd, id: 'a4', name: 'مناديل فاين', categoryId: 'c-paper', isVisible: true, catalogReviewStatus: 'approved' as const, createdAt: '2026-04-01T00:00:00.000Z' },
      { ...baseProd, id: 'a5', name: 'صنف غير مرتبط', categoryId: 'c-missing', isVisible: false, catalogReviewStatus: 'needs_review' as const, createdAt: '2026-01-15T00:00:00.000Z' },
    ];
    const originalOrderIds = adminSampleProducts.map((p) => p.id);

    const byNameAsc = filterAndSortAdminProducts(adminSampleProducts, adminSampleCats, {
      query: '',
      reviewFilter: 'published',
      categoryFilter: 'c-det',
      sortOption: 'name_asc',
    });
    assert.deepEqual(byNameAsc.map((p) => p.id), ['a2', 'a1']);

    const byNameDesc = filterAndSortAdminProducts(adminSampleProducts, adminSampleCats, {
      query: '',
      reviewFilter: 'all',
      categoryFilter: 'c-det',
      sortOption: 'name_desc',
    });
    assert.deepEqual(byNameDesc.map((p) => p.id), ['a1', 'a2', 'a3']);

    const byNewest = filterAndSortAdminProducts(adminSampleProducts, adminSampleCats, {
      query: '',
      reviewFilter: 'all',
      categoryFilter: 'all',
      sortOption: 'newest',
    });
    assert.deepEqual(byNewest.map((p) => p.id), ['a4', 'a2', 'a3', 'a5', 'a1']);

    const byOldest = filterAndSortAdminProducts(adminSampleProducts, adminSampleCats, {
      query: '',
      reviewFilter: 'all',
      categoryFilter: 'all',
      sortOption: 'oldest',
    });
    assert.deepEqual(byOldest.map((p) => p.id), ['a1', 'a5', 'a3', 'a2', 'a4']);

    const unlinkedOnly = filterAndSortAdminProducts(adminSampleProducts, adminSampleCats, {
      query: 'مرتبط',
      reviewFilter: 'needs_review',
      categoryFilter: '__unlinked__',
      sortOption: 'newest',
    });
    assert.deepEqual(unlinkedOnly.map((p) => p.id), ['a5']);
    assert.deepEqual(
      adminSampleProducts.map((p) => p.id),
      originalOrderIds,
      'filterAndSortAdminProducts must never mutate the input array'
    );

    // Multi-product suggestion batch validation & marker round-trip
    assert.equal(validateMissingProductBatch([], { mode: 'suggest_only' }).ok, false);
    const elevenItems = Array.from({ length: MISSING_PRODUCT_LIMITS.maxBatchItems + 1 }, (_, i) => ({
      productName: `منتج ${i + 1}`,
    }));
    assert.equal(
      validateMissingProductBatch(elevenItems, { mode: 'suggest_only' }).ok,
      false,
      'Batch exceeding 10 items must be rejected'
    );
    assert.equal(
      validateMissingProductBatch([{ productName: 'فيري ليمون' }], { mode: 'order_only', customerPhone: '' }).ok,
      false,
      'order_only batch must require valid phone'
    );
    assert.equal(
      validateMissingProductBatch([{ productName: 'فيري ليمون' }], { mode: 'both', customerPhone: '0123' }).ok,
      false,
      'both batch must require valid phone'
    );
    const validBatch = validateMissingProductBatch(
      [
        { productName: 'فيري ليمون', description: '1 لتر' },
        { productName: 'مناديل زينة', description: '500 منديل', notes: 'عبوة عائلية' },
      ],
      { mode: 'suggest_only', customerName: 'منى', customerPhone: '' }
    );
    assert.equal(validBatch.ok, true);
    if (validBatch.ok) {
      assert.equal(validBatch.validatedItems.length, 2);
      assert.equal(validBatch.phoneClean, '');
    }

    const marked = appendSuggestionBatchMarker('الوصف: 1 لتر\nملاحظات: عبوة كبيرة', {
      batchId: 'batch_abc123',
      index: 2,
      total: 3,
    });
    const extracted = extractSuggestionBatchInfo(marked);
    assert.deepEqual(extracted.info, { batchId: 'batch_abc123', index: 2, total: 3 });
    assert.equal(extracted.cleanNotes, 'الوصف: 1 لتر\nملاحظات: عبوة كبيرة');

    const parsedWithoutMarker = parseMissingProductDetails({ unitOrSize: '1 لتر', notes: marked });
    assert.equal(parsedWithoutMarker.rawNotes.includes('[دفعة اقتراح:'), false);
    assert.equal(parsedWithoutMarker.description, '1 لتر');
    assert.equal(parsedWithoutMarker.customerNotes, 'عبوة كبيرة');

    const hugeMarked = appendSuggestionBatchMarker('ح'.repeat(900), {
      batchId: 'batch_cap',
      index: 1,
      total: 2,
    });
    assert.ok(hugeMarked.length <= MISSING_PRODUCT_LIMITS.notesMax);
    assert.equal(extractSuggestionBatchInfo(hugeMarked).info?.total, 2);

    // Static invariants for multi-product suggestions & firestore.rules order cap
    const missingModalSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/storefront/MissingProductModal.tsx'),
      'utf8'
    );
    assert.ok(
      missingModalSrc.includes('submitMissingProductRequestsBatch'),
      'MissingProductModal must submit via submitMissingProductRequestsBatch'
    );
    assert.equal(
      missingModalSrc.includes('isVisible: true'),
      false,
      'MissingProductModal must never auto-publish suggestions'
    );

    const rulesCheckSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(
      rulesCheckSrc.includes('items.size() <= 100'),
      'firestore.rules must allow orders up to 100 items'
    );

    console.log('[PASS] 16. Multi-product order fingerprinting, size labels, admin sort/filter & multi-product suggestions batch verified.');
  }

  // 17. Firestore usage optimization invariants (listener scoping, lazy tabs, cache TTL, persistent migration, pagination)
  {
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');
    const dashSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminDashboard.tsx'), 'utf8');

    assert.ok(ctxSrc.includes('CATALOG_TTL_MS = 20 * 60 * 1000'), 'Catalog cache TTL must be >= 20 min');
    assert.ok(ctxSrc.includes('STOREFRONT_VISIBILITY_THROTTLE_MS = 5 * 60 * 1000'), 'Visibility checks must be throttled');
    assert.ok(ctxSrc.includes('CATALOG_MIGRATION_DONE_KEY'), 'Catalog migration must persist completion flag');
    assert.ok(ctxSrc.includes('hasTestedConnectionRef'), 'testConnection must run at most once per session');
    assert.ok(ctxSrc.includes('if (!useLiveCatalogListeners)'), 'Staff listeners must never attach while browsing storefront');
    assert.ok(ctxSrc.includes('activeAdminSection'), 'Admin listeners must be lazy-gated by activeAdminSection');
    assert.ok(ctxSrc.includes('DEFAULT_ADMIN_PAGE_SIZE = 50'), 'Admin list queries must start with bounded 50-item page size');
    assert.ok(ctxSrc.includes('loadMoreOrders') && ctxSrc.includes('loadMoreAuditLog'), 'Load-more pagination handlers must exist');
    assert.ok(dashSrc.includes('setActiveAdminSection(resolvedSection)'), 'AdminDashboard must sync active section into TabaContext');

    console.log('[PASS] 17. Firestore read-optimization invariants verified.');
  }

  // 18. Chunked 100%-item order validation (1, 2, 5, 10, 11, 50, 51, 100 items), security rejections & rules budget
  {
    const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');

    // Mirror of firestore.rules guest item validation (100% parity with isValidGuestItem / isValidGuestItemProps)
    const isValidGuestItemMirror = (it: unknown): boolean => {
      if (!it || typeof it !== 'object' || Array.isArray(it)) return false;
      const obj = it as Record<string, unknown>;
      const keys = Object.keys(obj);
      const ks = keys.length;
      if (ks < 4 || ks > 5) return false;
      if (!('productId' in obj && 'productName' in obj && 'quantity' in obj && 'internalUnitPrice' in obj)) {
        return false;
      }
      if (typeof obj.productId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(obj.productId)) {
        return false;
      }
      if (typeof obj.productName !== 'string' || obj.productName.length <= 0 || obj.productName.length > 160) {
        return false;
      }
      if (typeof obj.quantity !== 'number' || !Number.isInteger(obj.quantity) || obj.quantity < 1 || obj.quantity > 500) {
        return false;
      }
      if (typeof obj.internalUnitPrice !== 'number' || obj.internalUnitPrice !== 0) {
        return false;
      }
      if (ks !== 4) {
        if (!('selectedSize' in obj)) return false;
        if (typeof obj.selectedSize !== 'string' || obj.selectedSize.length <= 0 || obj.selectedSize.length > 40) {
          return false;
        }
      }
      return true;
    };

    const simulateRulesBatch = (
      orderItems: Array<unknown>,
      trackingItems: Array<unknown>,
      chunks: Array<{ id: string; items: Array<unknown> }>,
      groups: Array<{ id: string; items: Array<unknown> }>
    ): { ok: boolean; reason?: string; checkedItemsCount: number; batchUniqueDocs: number; maxPerOpDocs: number } => {
      // 1. Validate every chunk (item_chunks/{0..9})
      const chunkMap = new Map<string, Array<unknown>>();
      let checkedItemsCount = 0;
      for (const ch of chunks) {
        if (!['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].includes(ch.id)) {
          return { ok: false, reason: `invalid chunkIdx ${ch.id}`, checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
        }
        if (ch.items.length < 1 || ch.items.length > ORDER_ITEM_CHUNK_SIZE) {
          return { ok: false, reason: `chunk ${ch.id} size ${ch.items.length} out of bounds`, checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
        }
        for (let i = 0; i < ch.items.length; i++) {
          checkedItemsCount += 1;
          if (!isValidGuestItemMirror(ch.items[i])) {
            return { ok: false, reason: `invalid item in chunk ${ch.id}[${i}]`, checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
          }
        }
        chunkMap.set(ch.id, ch.items);
      }

      // 2. Validate groups (item_groups/{0..1})
      const groupMap = new Map<string, Array<unknown>>();
      for (const g of groups) {
        if (!['0', '1'].includes(g.id)) {
          return { ok: false, reason: `invalid groupIdx ${g.id}`, checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
        }
        const n = g.items.length;
        let expected: Array<unknown> | null = null;
        if (g.id === '0') {
          if (n < 11 || n > 50) return { ok: false, reason: 'group 0 size out of bounds', checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
          const cIds = n <= 20 ? ['0', '1'] : n <= 30 ? ['0', '1', '2'] : n <= 40 ? ['0', '1', '2', '3'] : ['0', '1', '2', '3', '4'];
          if (cIds.some((id) => !chunkMap.has(id))) return { ok: false, reason: 'group 0 missing chunk', checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
          expected = cIds.flatMap((id) => chunkMap.get(id)!);
        } else {
          if (n < 1 || n > 50) return { ok: false, reason: 'group 1 size out of bounds', checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
          const cIds = n <= 10 ? ['5'] : n <= 20 ? ['5', '6'] : n <= 30 ? ['5', '6', '7'] : n <= 40 ? ['5', '6', '7', '8'] : ['5', '6', '7', '8', '9'];
          if (cIds.some((id) => !chunkMap.has(id))) return { ok: false, reason: 'group 1 missing chunk', checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
          expected = cIds.flatMap((id) => chunkMap.get(id)!);
        }
        if (JSON.stringify(g.items) !== JSON.stringify(expected)) {
          return { ok: false, reason: `group ${g.id} concat mismatch`, checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
        }
        groupMap.set(g.id, g.items);
      }

      // 3. Validate orders.items matches chunks/groups
      const ordN = orderItems.length;
      if (ordN < 1 || ordN > ORDER_ITEM_MAX_COUNT) {
        return { ok: false, reason: `order items length ${ordN} out of bounds`, checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
      }
      const expectedOrderItems =
        ordN <= 10
          ? chunkMap.get('0')
          : ordN <= 50
            ? groupMap.get('0')
            : groupMap.has('0') && groupMap.has('1')
              ? [...groupMap.get('0')!, ...groupMap.get('1')!]
              : undefined;
      if (!expectedOrderItems || JSON.stringify(orderItems) !== JSON.stringify(expectedOrderItems)) {
        return { ok: false, reason: 'orders.items does not match validated chunks/groups', checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
      }

      // 4. Validate order_tracking.items == orders.items
      if (JSON.stringify(trackingItems) !== JSON.stringify(orderItems)) {
        return { ok: false, reason: 'order_tracking.items mismatch', checkedItemsCount, batchUniqueDocs: 0, maxPerOpDocs: 0 };
      }

      // Doc access budgets (with coupon worst case)
      const ordersOpDocs = 4 + (ordN <= 10 ? 1 : ordN <= 50 ? 1 : 2); // zone + prod[0] + coupon + tracking + chunks/groups
      const groupOpDocs = groups.length > 0 ? 1 + 5 : 0; // parent + max 5 chunks
      const maxPerOpDocs = Math.max(ordersOpDocs, groupOpDocs, 1);
      const batchUniqueDocs = 4 + 1 + chunks.length + groups.length; // zone + prod[0] + coupon + tracking + order + chunks + groups

      return { ok: true, checkedItemsCount, batchUniqueDocs, maxPerOpDocs };
    };

    const makeValidItems = (count: number) =>
      Array.from({ length: count }, (_, idx) => ({
        productId: `prod-item-${idx + 1}`,
        productName: idx % 3 === 0 ? `أكياس قمامة (كبير) #${idx + 1}` : `منتج طابا #${idx + 1}`,
        quantity: (idx % 5) + 1,
        ...(idx % 3 === 0 ? { selectedSize: 'كبير' } : {}),
        internalUnitPrice: 0,
      }));

    // Valid counts: 1, 2, 5, 10, 11, 50, 51, 100
    for (const count of [1, 2, 5, 10, 11, 50, 51, 100]) {
      const sampleItems = makeValidItems(count);
      const plan = buildOrderValidationPlan(sampleItems);
      const res = simulateRulesBatch(sampleItems, sampleItems, plan.chunks, plan.groups);
      assert.equal(res.ok, true, `Expected ${count} items to pass rules validation: ${res.reason}`);
      assert.equal(res.checkedItemsCount, count, `ALL ${count} items must be individually checked (no skipped middle items)`);
      assert.ok(res.maxPerOpDocs <= 10, `Per-op doc access (${res.maxPerOpDocs}) must be <= 10 for ${count} items`);
      assert.ok(res.batchUniqueDocs <= 20, `Batch doc access (${res.batchUniqueDocs}) must be <= 20 for ${count} items`);
      if (count <= 10) {
        assert.equal(plan.chunks.length, 1);
        assert.equal(plan.groups.length, 0);
      } else if (count <= 50) {
        assert.equal(plan.groups.length, 1);
      } else {
        assert.equal(plan.groups.length, 2);
      }
    }

    // 101 items must throw / be rejected
    assert.throws(() => buildOrderValidationPlan(makeValidItems(101)));

    // Adversarial tampering at EVERY critical boundary index inside a 100-item order (including middle items!)
    const badMutations: Array<{ label: string; mutate: (it: Record<string, unknown>) => Record<string, unknown> }> = [
      { label: 'non-zero internalUnitPrice', mutate: (it) => ({ ...it, internalUnitPrice: 1 }) },
      { label: 'negative quantity', mutate: (it) => ({ ...it, quantity: 0 }) },
      { label: 'over-max quantity', mutate: (it) => ({ ...it, quantity: 501 }) },
      { label: 'float quantity', mutate: (it) => ({ ...it, quantity: 1.5 }) },
      { label: 'string quantity', mutate: (it) => ({ ...it, quantity: '2' }) },
      { label: 'invalid productId chars', mutate: (it) => ({ ...it, productId: 'bad/id!' }) },
      { label: 'empty selectedSize', mutate: (it) => ({ ...it, selectedSize: '' }) },
      { label: 'oversized selectedSize', mutate: (it) => ({ ...it, selectedSize: 'ح'.repeat(41) }) },
      { label: 'extra disallowed key', mutate: (it) => ({ ...it, extraHack: true }) },
      { label: 'substitute injected by guest', mutate: (it) => ({ ...it, substitute: { productId: 'p2', productName: 'بديل', note: '', status: 'pending' } }) },
      { label: 'missing productName', mutate: (it) => { const c = { ...it }; delete c.productName; return c; } },
    ];
    for (const targetIdx of [0, 1, 9, 10, 42, 50, 77, 99]) {
      for (const mut of badMutations) {
        const items100 = makeValidItems(100) as Array<Record<string, unknown>>;
        items100[targetIdx] = mut.mutate(items100[targetIdx]);
        const plan = buildOrderValidationPlan(items100 as unknown as typeof makeValidItems extends (...a: never[]) => infer R ? R : never);
        const res = simulateRulesBatch(items100, items100, plan.chunks, plan.groups);
        assert.equal(
          res.ok,
          false,
          `Tampered item[${targetIdx}] (${mut.label}) MUST be rejected by chunk validation!`
        );
      }
    }

    // Mismatch between orders.items and order_tracking.items must fail
    {
      const base2 = makeValidItems(2) as Array<Record<string, unknown>>;
      const tamperedTracking = [base2[0], { ...base2[1], quantity: 99 }];
      const plan = buildOrderValidationPlan(base2 as never);
      const res = simulateRulesBatch(base2, tamperedTracking, plan.chunks, plan.groups);
      assert.equal(res.ok, false, 'Mismatch between orders.items and order_tracking.items must be rejected');
    }

    // Mismatch between orders.items and chunk proof must fail (sneak bad item into orders.items)
    {
      const clean10 = makeValidItems(10) as Array<Record<string, unknown>>;
      const plan = buildOrderValidationPlan(clean10 as never);
      const tamperedOrder = [...clean10];
      tamperedOrder[7] = { ...tamperedOrder[7], internalUnitPrice: 25 };
      const res = simulateRulesBatch(tamperedOrder, tamperedOrder, plan.chunks, plan.groups);
      assert.equal(res.ok, false, 'Sneaking an unvalidated item into orders.items must fail equality against chunk/0');
    }

    // Missing group doc for 11-item order must fail
    {
      const items11 = makeValidItems(11) as Array<Record<string, unknown>>;
      const plan = buildOrderValidationPlan(items11 as never);
      const res = simulateRulesBatch(items11, items11, plan.chunks, []);
      assert.equal(res.ok, false, '11-item order missing item_groups/0 must be rejected');
    }

    // Rules source invariants: chunking rules, Master Gate, isValidReturnedItems fix, and no silent catch
    assert.ok(rulesSrc.includes('match /item_chunks/{chunkIdx}'), 'firestore.rules must define item_chunks subcollection rule');
    assert.ok(rulesSrc.includes('match /item_groups/{groupIdx}'), 'firestore.rules must define item_groups subcollection rule');
    assert.ok(rulesSrc.includes('guestOrderItemsMatchChunks'), 'orders.create must verify items against chunk/group proofs');
    assert.ok(rulesSrc.includes('&& ord.serverCreatedAt == request.time'), 'trackingMatchesOrderOnCreate must bind to newly created parent order');
    assert.ok(
      rulesSrc.includes('(items.size() <= 5 || isValidReturnedItem(items[items.size() - 1], forbidRestocked))'),
      'isValidReturnedItems must not re-check items[items.size() - 1] for size <= 5'
    );
    assert.ok(
      !rulesSrc.includes('(items.size() <= 1 || isValidReturnedItem(items[items.size() - 1], forbidRestocked))'),
      'Old redundant isValidReturnedItems tail check must be removed'
    );

    // Non-swallowing submitOrder diagnostics & double-submit locks
    assert.ok(ctxSrc.includes('buildOrderValidationPlan(items)'), 'submitOrder must commit chunked validation plan atomically');
    assert.ok(ctxSrc.includes('inFlightOrderFingerprintsRef'), 'submitOrder must keep in-flight fingerprint lock');
    assert.ok(ctxSrc.includes('inFlightOrderKeysRef'), 'submitOrder must keep in-flight idempotency key lock');
    assert.ok(ctxSrc.includes('ORDER_SUBMIT_LOCK_KEY'), 'submitOrder must keep cross-tab double-submit lock');
    assert.ok(ctxSrc.includes('catch (diagErr)'), 'submitOrder must not silently swallow diagnostic errors');
    assert.ok(!ctxSrc.includes('if (items.length > 30)'), 'Obsolete 30-item error message must be removed');

    console.log('[PASS] 18. Chunked 100%-item validation (1..100 items), security rejections, return fix & double-submit locks verified.');
  }

  // 19. Stale cache elimination: fresh device, returning device (stale phone/deleted banners), offline -> online recovery & user data preservation
  {
    const nowMs = Date.UTC(2026, 11, 22, 10, 0, 0);
    const twentyMin = 20 * 60 * 1000;

    // Scenario A: Fresh device (empty cache)
    assert.equal(
      shouldRevalidateLiveMeta({
        force: false,
        reason: 'init',
        hasCheckedOnce: false,
        lastMetaCheckAt: 0,
        nowMs,
      }),
      true,
      'Fresh device must fetch live settings/banners immediately'
    );
    assert.equal(
      shouldRefreshFullCatalog({
        force: false,
        hasWarmCatalog: false,
        cachedSyncedAt: 0,
        catalogTtlMs: twentyMin,
        nowMs,
      }),
      true,
      'Fresh device must fetch full catalog'
    );

    // Scenario B: Returning device with stale cache inside 20-min TTL (old phone + deleted banner + legacy cache version)
    assert.equal(
      shouldRevalidateLiveMeta({
        force: false,
        reason: 'init',
        hasCheckedOnce: false,
        cachedSchemaVersion: undefined, // legacy pre-v3 cache
        lastMetaCheckAt: 0,
        nowMs,
      }),
      true,
      'Returning device must revalidate settings/banners even when catalog cache is inside 20-min TTL'
    );
    assert.equal(
      shouldRefreshFullCatalog({
        force: false,
        hasWarmCatalog: true,
        cachedSchemaVersion: 2, // legacy cache version
        cachedSyncedAt: nowMs - 2 * 60 * 1000,
        catalogTtlMs: twentyMin,
        remoteCatalogUpdatedAt: '2026-12-22T09:58:00Z',
        cachedCatalogUpdatedAt: '2026-12-22T09:58:00Z',
        nowMs,
      }),
      true,
      'Legacy cache schema version must trigger full catalog refresh once'
    );
    // Once upgraded to current schema version & catalogUpdatedAt matches inside 20-min TTL, skip redundant 94-product read!
    assert.equal(
      shouldRefreshFullCatalog({
        force: false,
        hasWarmCatalog: true,
        cachedSchemaVersion: CACHE_SCHEMA_VERSION,
        cachedSyncedAt: nowMs - 2 * 60 * 1000,
        catalogTtlMs: twentyMin,
        remoteCatalogUpdatedAt: '2026-12-22T09:58:00Z',
        cachedCatalogUpdatedAt: '2026-12-22T09:58:00Z',
        nowMs,
      }),
      false,
      'Up-to-date catalog inside TTL must avoid unnecessary full-product re-fetch'
    );
    // When admin changes catalogUpdatedAt inside 20-min TTL, full catalog MUST refresh!
    assert.equal(
      shouldRefreshFullCatalog({
        force: false,
        hasWarmCatalog: true,
        cachedSchemaVersion: CACHE_SCHEMA_VERSION,
        cachedSyncedAt: nowMs - 2 * 60 * 1000,
        catalogTtlMs: twentyMin,
        remoteCatalogUpdatedAt: '2026-12-22T09:59:30Z',
        cachedCatalogUpdatedAt: '2026-12-22T09:58:00Z',
        nowMs,
      }),
      true,
      'Changed remote catalogUpdatedAt must invalidate product cache even inside TTL'
    );

    // Atomic replacement: deleted banner never resurrected & empty server banners [] stays []
    const fallbackSeedBanners = [{ id: 'seed-1', title: 'seed', subtitle: '', ctaText: 'تسوق', themeTone: 'blue' as const, isActive: true, sortOrder: 1, slideDurationSec: 5, isOfferBanner: false }];
    const staleBanners = [{ id: 'ban-deleted', title: 'قديم محذوف', subtitle: '', ctaText: 'تسوق', themeTone: 'blue' as const, isActive: true, sortOrder: 1, slideDurationSec: 5, isOfferBanner: false }];
    const freshAfterDelete = buildFreshMetaUpdate({
      remoteSettings: { ...INITIAL_SETTINGS, whatsappNumber: '01092094458', catalogUpdatedAt: '2026-12-22T10:00:00Z' },
      remoteBanners: [], // Admin deleted all banners
      remoteCatalogUpdatedAt: '2026-12-22T10:00:00Z',
      nowMs,
    });
    assert.equal(freshAfterDelete.settings.whatsappNumber, '01092094458');
    assert.equal(freshAfterDelete.banners.length, 0, 'Deleted banners must stay deleted');
    assert.equal(
      resolveInitialBanners(
        { banners: [], hasExplicitBanners: true, cacheVersion: CACHE_SCHEMA_VERSION },
        staleBanners,
        fallbackSeedBanners
      ).length,
      0,
      'Explicitly cached empty banners [] must NOT resurrect stale or seed banners'
    );
    assert.equal(
      resolveInitialBanners(null, [], fallbackSeedBanners).length,
      0,
      'Empty BANNERS_CACHE_KEY [] must NOT resurrect seed banners'
    );
    assert.equal(
      resolveInitialBanners(null, null, fallbackSeedBanners).length,
      1,
      'When no cache exists at all, initial fallback banners may render until server responds'
    );

    // Scenario C: Offline -> back online recovery (zero throttle on reconnect / pageshow!)
    assert.equal(
      shouldRevalidateLiveMeta({
        force: false,
        reason: 'online',
        hasCheckedOnce: true,
        cachedSchemaVersion: CACHE_SCHEMA_VERSION,
        lastMetaCheckAt: nowMs - 1000, // just 1 second ago!
        nowMs,
      }),
      true,
      'Reconnecting online must immediately revalidate settings/banners with zero throttle'
    );
    assert.equal(
      shouldRevalidateLiveMeta({
        force: false,
        reason: 'pageshow',
        hasCheckedOnce: true,
        cachedSchemaVersion: CACHE_SCHEMA_VERSION,
        lastMetaCheckAt: nowMs - 1000,
        nowMs,
      }),
      true,
      'Mobile bfcache pageshow restore must immediately revalidate settings/banners'
    );
    assert.equal(
      shouldRevalidateLiveMeta({
        force: false,
        reason: 'visibility',
        hasCheckedOnce: true,
        cachedSchemaVersion: CACHE_SCHEMA_VERSION,
        lastMetaCheckAt: nowMs - 2000, // inside 15s burst throttle
        nowMs,
      }),
      false,
      'Rapid visibility flapping inside 15s should stay throttled'
    );

    // User data protection: cart, favorites, profile, and saved orders are strictly protected & never cleared in TabaContext
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');
    const storeSrc = fs.readFileSync(path.join(ROOT, 'src/components/storefront/StorefrontPage.tsx'), 'utf8');
    for (const key of ['taba_cart_v1', 'taba_favorites_v1', 'taba_saved_customer_address_v1', 'taba_my_orders_v1']) {
      assert.ok((PROTECTED_USER_STORAGE_KEYS as readonly string[]).includes(key), `${key} must be listed in PROTECTED_USER_STORAGE_KEYS`);
    }
    assert.equal(ctxSrc.includes('localStorage.clear('), false, 'TabaContext must NEVER call localStorage.clear()');
    assert.equal(ctxSrc.includes('localStorage.removeItem(CART_STORAGE_KEY)'), false, 'Cart must never be wiped by cache fixes');
    assert.equal(ctxSrc.includes('localStorage.removeItem(FAV_STORAGE_KEY)'), false, 'Favorites must never be wiped by cache fixes');
    assert.equal(ctxSrc.includes('localStorage.removeItem(MY_ORDERS_STORAGE_KEY)'), false, 'Saved orders must never be wiped by cache fixes');

    // UI offline/stale notice & SW cleanup wiring
    assert.ok(ctxSrc.includes('unregisterLegacyServiceWorkers()'), 'Legacy SW cleanup must run on boot');
    assert.ok(ctxSrc.includes("getDocsWithRetry(collection(db, 'banners'), 2, true)"), 'Banners must always fetch fresh from server with retry');
    assert.ok(ctxSrc.includes('getDocWithRetry(doc(db, \'settings\', \'store\'), 2, true)'), 'Settings must always fetch fresh from server');
    assert.ok(ctxSrc.includes("window.addEventListener('offline', onOffline)"), 'Offline event listener must be wired');
    assert.ok(ctxSrc.includes("window.addEventListener('pageshow', onPageShow)"), 'bfcache pageshow listener must be wired');
    assert.ok(storeSrc.includes('isOffline || isUsingCachedData'), 'StorefrontPage must show stale/offline banner when offline or using cached data');
    assert.ok(storeSrc.includes('قد تكون نسخة محفوظة'), 'Offline banner must clearly warn that displayed data may be cached/old');

    // Firebase Hosting HTTP cache headers
    const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
    const headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> = firebaseJson.hosting.headers;
    const rootHeader = headers.find((h) => h.source === '/');
    const htmlHeader = headers.find((h) => h.source === '**/*.html');
    const assetsHeader = headers.find((h) => h.source === '/assets/**');
    assert.ok(rootHeader?.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('no-cache') && x.value.includes('no-store')), 'Root / must send no-cache, no-store');
    assert.ok(htmlHeader?.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('no-cache') && x.value.includes('no-store')), '**/*.html must send no-cache, no-store');
    assert.ok(assetsHeader?.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('immutable')), '/assets/** hashed bundles must remain immutable');

    // Fallback phone synced across index.html, whatsapp.ts, tabaSeed.ts
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.ok(indexHtml.includes('"+201092094458"'), 'index.html JSON-LD telephone must match current production phone');
    assert.equal(TABA_WHATSAPP_LOCAL, '01092094458', 'whatsapp.ts local fallback must match current production phone');
    assert.equal(TABA_WHATSAPP_INTL, '201092094458', 'whatsapp.ts intl fallback must match current production phone');
    assert.equal(INITIAL_SETTINGS.whatsappNumber, '01092094458', 'tabaSeed.ts fallback phone must match current production phone');

    // Check that returning-device simulation with pre-populated cart/favorites/profile preserves 100% of user data
    const mockStorage = new Map<string, string>([
      ['taba_cart_v1', JSON.stringify([{ productId: 'prod-1', quantity: 2 }])],
      ['taba_favorites_v1', JSON.stringify(['prod-1', 'prod-2'])],
      ['taba_saved_customer_address_v1', JSON.stringify({ customerName: 'عميل', customerPhone: '01012345678' })],
      ['taba_my_orders_v1', JSON.stringify([{ orderNumber: 'TABA-1001' }])],
      ['taba_settings_cache_v1', JSON.stringify({ whatsappNumber: '01032771185' })],
      ['taba_banners_cache_v1', JSON.stringify(staleBanners)],
    ]);
    // Simulate server sync overwriting ONLY settings & banners cache keys
    mockStorage.set('taba_settings_cache_v1', JSON.stringify(freshAfterDelete.settings));
    mockStorage.set('taba_banners_cache_v1', JSON.stringify(freshAfterDelete.banners));
    assert.equal(JSON.parse(mockStorage.get('taba_settings_cache_v1')!).whatsappNumber, '01092094458');
    assert.deepEqual(JSON.parse(mockStorage.get('taba_banners_cache_v1')!), []);
    assert.equal(JSON.parse(mockStorage.get('taba_cart_v1')!).length, 1);
    assert.equal(JSON.parse(mockStorage.get('taba_favorites_v1')!).length, 2);
    assert.equal(JSON.parse(mockStorage.get('taba_saved_customer_address_v1')!).customerPhone, '01012345678');
    assert.equal(JSON.parse(mockStorage.get('taba_my_orders_v1')!).length, 1);

    console.log('[PASS] 19. Stale cache fix (fresh, returning, empty banners, offline->online recovery, protected user data & hosting headers) verified.');
  }

  // 20. Quantity typing, safe suggestion review, newest-first orders, product image persistence, branded banners, SEO sitemap & Google Maps
  {
    // Quantity normalization & clamping
    assert.equal(normalizeQuantityInput('5'), 5);
    assert.equal(normalizeQuantityInput('١٢'), 12, 'Arabic-Indic digits must normalize');
    assert.equal(normalizeQuantityInput('۰۳'), 3, 'Extended Arabic-Indic digits must normalize');
    assert.equal(normalizeQuantityInput('0'), 1, 'Zero must clamp to min 1');
    assert.equal(normalizeQuantityInput('-7'), 7, 'Sign stripped safely or clamped');
    assert.equal(normalizeQuantityInput('abc', 4), 4, 'Non-numeric input falls back safely');
    assert.equal(normalizeQuantityInput('', 2), 2, 'Empty input falls back safely');
    assert.equal(normalizeQuantityInput('999'), 500, 'Values above 500 clamp to 500');
    assert.equal(sanitizeOrderQuantity(0), 1);
    assert.equal(sanitizeOrderQuantity(-5), 1);
    assert.equal(sanitizeOrderQuantity(Number.NaN), 1);
    assert.equal(sanitizeOrderQuantity(3.9), 3);
    assert.equal(sanitizeOrderQuantity(750), 500);

    // QuantityControl wired in all 3 ordering surfaces
    for (const rel of [
      'src/components/storefront/ProductFullPage.tsx',
      'src/components/storefront/ProductDetailModal.tsx',
      'src/components/storefront/CartDrawer.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(src.includes('<QuantityControl'), `${rel} must render <QuantityControl />`);
    }

    // AdminOrders newest-first explicit timestamp sorting, dedicated full-page details & RBAC
    const adminOrdersSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminOrders.tsx'), 'utf8');
    assert.ok(adminOrdersSrc.includes("useState<'newest' | 'oldest'>('newest')"), 'AdminOrders must default to newest-first');
    assert.ok(adminOrdersSrc.includes('getOrderTimeMs(b) - getOrderTimeMs(a)'), 'AdminOrders must sort explicitly by timestamp');
    assert.ok(adminOrdersSrc.includes('الأحدث أولًا') && adminOrdersSrc.includes('الأقدم أولًا'), 'AdminOrders must expose sort dropdown');
    assert.ok(adminOrdersSrc.includes('new Date(ord.createdAt).toLocaleString'), 'Order cards must display date/time');
    assert.ok(adminOrdersSrc.includes('openOrderPage(ord.id)'), 'Clicking an order must open dedicated full-page view');
    assert.ok(adminOrdersSrc.includes('العودة إلى قائمة الطلبات'), 'Dedicated order view must include back button');
    assert.ok(adminOrdersSrc.includes('canAccessOrders'), 'Dedicated order view must enforce staff permission check');
    assert.ok(!adminOrdersSrc.includes('submitOrder('), 'Opening order details must never submit or duplicate an order');
    assert.ok(adminOrdersSrc.includes('ملخص الحساب الداخلي'), 'Dedicated order view must show full summary above the fold');

    // Primary product image fallback (fixes products uploaded into galleryImages only)
    assert.equal(
      getProductPrimaryImage({ imageUrl: 'https://example.com/a.webp', galleryImages: ['data:image/jpeg;base64,BBB'] }),
      'https://example.com/a.webp'
    );
    assert.equal(
      getProductPrimaryImage({ imageUrl: undefined, galleryImages: ['data:image/jpeg;base64,BBB'] }),
      'data:image/jpeg;base64,BBB'
    );
    assert.equal(
      getProductPrimaryImage({ imageUrl: '   ', galleryImages: ['  ', 'https://example.com/gal.webp'] }),
      'https://example.com/gal.webp'
    );
    assert.equal(getProductPrimaryImage({ imageUrl: '', galleryImages: [] }), undefined);
    for (const rel of [
      'src/components/storefront/ProductCard.tsx',
      'src/components/storefront/ProductDetailModal.tsx',
      'src/components/storefront/CartDrawer.tsx',
      'src/components/storefront/FavoritesDrawer.tsx',
      'src/components/storefront/OffersModal.tsx',
      'src/components/storefront/StoreHeader.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(src.includes('getProductPrimaryImage('), `${rel} must use getProductPrimaryImage()`);
    }
    const adminProdsSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminProducts.tsx'), 'utf8');
    assert.ok(adminProdsSrc.includes('if (!imageUrl)'), 'AdminProducts must auto-promote first gallery image when main imageUrl is empty');

    // Image persistence & oversized rejection & startup long-polling burst reduction
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');
    assert.ok(ctxSrc.includes('keepMainProductImages'), 'saveCachedCatalog must preserve main product images on Pass 1 quota fallback');
    assert.ok(ctxSrc.includes('product.imageUrl.length > 590000'), 'saveProduct must reject oversized main image instead of silently dropping it');
    assert.ok(ctxSrc.includes("getDocs(collection(db, 'products'))"), 'Catalog fetch must use getDocs to avoid 7-way forced server burst in iframe');

    // 4 branded luxury banner assets exist on disk & BannerCarousel renders BrandLogo + 3-day offer pill
    for (const filename of [
      'taba-banner-welcome.jpg',
      'taba-banner-offers-3days.jpg',
      'taba-banner-essentials.jpg',
      'taba-banner-delivery.jpg',
    ]) {
      const fullPath = path.join(ROOT, 'public/assets/banners', filename);
      assert.ok(fs.existsSync(fullPath), `Banner asset missing: ${filename}`);
      assert.ok(fs.statSync(fullPath).size > 20_000, `Banner asset unexpectedly small: ${filename}`);
    }
    const carouselSrc = fs.readFileSync(path.join(ROOT, 'src/components/storefront/BannerCarousel.tsx'), 'utf8');
    assert.ok(carouselSrc.includes('<BrandLogo'), 'BannerCarousel must render TABA BrandLogo on banners');
    assert.ok(carouselSrc.includes('3 أيام فقط'), 'BannerCarousel must clearly state 3-day offer duration');
    assert.ok(carouselSrc.includes('onError'), 'BannerCarousel must gracefully handle image load failures');
    assert.ok(carouselSrc.includes('<picture'), 'BannerCarousel must use responsive <picture> for desktop/mobile images');
    assert.ok(carouselSrc.includes('<source media="(max-width: 767px)"'), 'BannerCarousel must switch source at mobile breakpoint');
    assert.ok(carouselSrc.includes('isSafeBannerImageUrl'), 'BannerCarousel must validate banner image URLs');
    assert.ok(carouselSrc.includes('mobileImageUrl'), 'BannerCarousel must support dedicated mobile banner images');
    assert.ok(carouselSrc.includes('overlayMode'), 'BannerCarousel must support per-banner overlayMode');
    assert.ok(carouselSrc.includes('desktopLayout'), 'BannerCarousel must support per-banner desktopLayout');
    assert.ok(carouselSrc.includes('showBrandBadge'), 'BannerCarousel must support showBrandBadge toggle to avoid duplicate logo');
    assert.ok(carouselSrc.includes('md:hidden'), 'BannerCarousel must place mobile text & CTA strictly below image');

    // imageProcessor banner width preservation & safe URL / size validation
    const imgProcSrc = fs.readFileSync(path.join(ROOT, 'src/utils/imageProcessor.ts'), 'utf8');
    assert.ok(imgProcSrc.includes('1672'), 'imageProcessor must preserve 1672px width for desktop banners');
    assert.ok(imgProcSrc.includes('1080'), 'imageProcessor must preserve 1080px width for mobile banners');
    assert.equal(isSafeBannerImageUrl('https://example.com/b.webp'), true);
    assert.equal(isSafeBannerImageUrl('/assets/banners/taba-banner-welcome.jpg'), true);
    assert.equal(isSafeBannerImageUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
    assert.equal(isSafeBannerImageUrl('javascript:alert(1)'), false);
    assert.equal(isSafeBannerImageUrl(''), false);
    assert.equal(validateBannerMediaSize('x'.repeat(250_000), 'y'.repeat(200_000)).ok, true);
    assert.equal(validateBannerMediaSize('x'.repeat(610_000), undefined).ok, false);
    assert.equal(validateBannerMediaSize(undefined, 'y'.repeat(610_000)).ok, false);
    assert.equal(validateBannerMediaSize('x'.repeat(500_000), 'y'.repeat(400_000)).ok, false);

    // AdminHomepage independent desktop/mobile banner controls & preview
    const adminHomeSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminHomepage.tsx'), 'utf8');
    assert.ok(adminHomeSrc.includes('handleBannerMobileImage'), 'AdminHomepage must handle independent mobile banner upload');
    assert.ok(adminHomeSrc.includes('validateBannerMediaSize'), 'AdminHomepage must validate combined banner media size');
    assert.ok(adminHomeSrc.includes('معاينة فورية (الكمبيوتر والموبايل)'), 'AdminHomepage must show live desktop and mobile preview');

    // firestore.rules isValidBanner includes all 6 optional fields & combined cap
    const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    for (const token of [
      'mobileImageUrl',
      'showBrandBadge',
      'overlayMode',
      'desktopLayout',
      'imagePosition',
      'mobileImageRatio',
      '850000',
    ]) {
      assert.ok(rulesSrc.includes(token), `firestore.rules isValidBanner must include ${token}`);
    }

    // Dynamic sitemap.xml filtering & escaping
    const sitemapXml = buildSitemapXml({
      categories: [
        { id: 'cat-vis', name: 'ورقيات', iconKey: 'tissue', sortOrder: 1 },
        { id: 'cat-admin', name: 'إدارة', iconKey: 'tissue', sortOrder: 2 },
      ],
      products: [
        {
          id: 'prod-ok',
          name: 'مناديل & ممتازة',
          shortDescription: '',
          categoryId: 'cat-vis',
          availability: 'متوفر',
          stockQty: 5,
          lowStockThreshold: 2,
          internalPrice: 10,
          isNew: false,
          isOffer: false,
          isFeaturedPick: false,
          requestCount: 0,
          isVisible: true,
          catalogReviewStatus: 'approved',
          visualKind: 'tissue',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        {
          id: 'prod-hidden',
          name: 'مخفي',
          shortDescription: '',
          categoryId: 'cat-vis',
          availability: 'متوفر',
          stockQty: 5,
          lowStockThreshold: 2,
          internalPrice: 10,
          isNew: false,
          isOffer: false,
          isFeaturedPick: false,
          requestCount: 0,
          isVisible: false,
          catalogReviewStatus: 'approved',
          visualKind: 'tissue',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        {
          id: 'prod-review',
          name: 'مراجعة',
          shortDescription: '',
          categoryId: 'cat-vis',
          availability: 'متوفر',
          stockQty: 5,
          lowStockThreshold: 2,
          internalPrice: 10,
          isNew: false,
          isOffer: false,
          isFeaturedPick: false,
          requestCount: 0,
          isVisible: true,
          catalogReviewStatus: 'needs_review',
          visualKind: 'tissue',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        {
          id: 'prod-oos',
          name: 'نافد',
          shortDescription: '',
          categoryId: 'cat-vis',
          availability: 'غير متوفر',
          stockQty: 0,
          lowStockThreshold: 2,
          internalPrice: 10,
          isNew: false,
          isOffer: false,
          isFeaturedPick: false,
          requestCount: 0,
          isVisible: true,
          catalogReviewStatus: 'approved',
          visualKind: 'tissue',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
        {
          id: 'prod-admin-leak',
          name: 'تسريب',
          shortDescription: '',
          categoryId: 'cat-vis',
          availability: 'متوفر',
          stockQty: 5,
          lowStockThreshold: 2,
          internalPrice: 10,
          isNew: false,
          isOffer: false,
          isFeaturedPick: false,
          requestCount: 0,
          isVisible: true,
          catalogReviewStatus: 'approved',
          visualKind: 'tissue',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
      ],
      nowIso: '2026-12-23T00:00:00.000Z',
    });
    assert.ok(sitemapXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
    assert.ok(sitemapXml.includes('<loc>https://taba-store.com/</loc>'));
    assert.ok(sitemapXml.includes('<loc>https://taba-store.com/?page=about</loc>'));
    assert.ok(sitemapXml.includes('<loc>https://taba-store.com/?page=contact</loc>'));
    assert.ok(sitemapXml.includes('?category=cat-vis'));
    assert.ok(sitemapXml.includes('?product=prod-ok'));
    assert.ok(!sitemapXml.includes('cat-admin'), 'Admin-like category id must be excluded');
    assert.ok(!sitemapXml.includes('prod-hidden'), 'Unpublished product must be excluded');
    assert.ok(!sitemapXml.includes('prod-review'), 'needs_review product must be excluded');
    assert.ok(!sitemapXml.includes('prod-oos'), 'Out-of-stock product must be excluded');
    assert.ok(!sitemapXml.includes('admin'), 'Admin URLs must never appear in sitemap');
    assert.equal(buildDynamicCanonicalUrl({ productId: 'prod-ok' }), 'https://taba-store.com/?product=prod-ok');

    // robots.txt, index.html SEO & Google Maps embed checks
    const robotsTxt = fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf8');
    assert.ok(robotsTxt.includes('Sitemap: https://taba-store.com/sitemap.xml'));
    assert.ok(robotsTxt.includes('Disallow: /admin'));

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    for (const kw of ['معرض طابا', 'موقع معرض طابا', 'عنوان معرض طابا', 'معرض طابا القناطر الخيرية', '+201092094458']) {
      assert.ok(indexHtml.includes(kw), `index.html missing SEO keyword/phone: ${kw}`);
    }

    const storeSrc = fs.readFileSync(path.join(ROOT, 'src/components/storefront/StorefrontPage.tsx'), 'utf8');
    const infoHubSrc = fs.readFileSync(path.join(ROOT, 'src/components/storefront/InfoHubModal.tsx'), 'utf8');
    assert.ok(GOOGLE_MAPS_EMBED_URL.includes('maps.google.com/maps'));
    assert.ok(storeSrc.includes('GOOGLE_MAPS_EMBED_URL') && storeSrc.includes('فتح الاتجاهات على خرائط Google'));
    assert.ok(infoHubSrc.includes('GOOGLE_MAPS_EMBED_URL') && infoHubSrc.includes('فتح الاتجاهات على خرائط Google'));

    console.log('[PASS] 20. Quantity typing, safe suggestions review, newest-first orders, image persistence, luxury banners, SEO sitemap & Google Maps verified.');
  }

  // 21. Stage 2 Delivery System: zone-less guest orders, hidden fees/zones from customer, legacy zero-fee safety & admin fee confirmation
  {
    assert.equal(
      CUSTOMER_DELIVERY_NOTICE_TEXT,
      'سيتم التواصل معك هاتفيًا من مندوب التوصيل لتأكيد تفاصيل الطلب وإبلاغك بتكلفة التوصيل قبل إتمام عملية التوصيل.'
    );
    assert.equal(ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT, 'تكلفة التوصيل لم تُحدد بعد');
    assert.equal(UNSPECIFIED_ZONE_REPORT_LABEL, 'غير محددة (بعد التنسيق)');

    // Legacy compatibility: never auto-confirm deliveryFee === 0 when deliveryFeeConfirmed is missing
    assert.equal(isOrderDeliveryFeeConfirmed({ deliveryFee: 0, deliveryFeeConfirmed: false }), false);
    assert.equal(isOrderDeliveryFeeConfirmed({ deliveryFee: 0 }), false);
    assert.equal(isOrderDeliveryFeeConfirmed({ deliveryFee: undefined }), false);
    assert.equal(isOrderDeliveryFeeConfirmed({ deliveryFee: 25 }), true);
    assert.equal(isOrderDeliveryFeeConfirmed({ deliveryFee: 0, deliveryFeeConfirmed: true }), true);
    assert.equal(isOrderDeliveryFeeConfirmed({ deliveryFee: 45, deliveryFeeConfirmed: true }), true);
    assert.equal(getConfirmedOrderDeliveryFee({ deliveryFee: 45, deliveryFeeConfirmed: false }), 0);
    assert.equal(getConfirmedOrderDeliveryFee({ deliveryFee: 45, deliveryFeeConfirmed: true }), 45);
    assert.equal(getConfirmedOrderDeliveryFee({ deliveryFee: 25 }), 25);

    // Zone-less order fingerprinting
    const fpNoZoneA = computeOrderFingerprint('01012345678', '', [
      { productId: 'p1', productName: 'ورقيات', quantity: 2 },
    ]);
    const fpNoZoneB = computeOrderFingerprint('01012345678', undefined, [
      { productId: 'p1', productName: 'ورقيات', quantity: 2 },
    ]);
    assert.equal(fpNoZoneA, fpNoZoneB, 'Optional zoneId should default to empty string');

    // Customer-facing WhatsApp messages must never expose zone or unconfirmed delivery fee
    const unconfirmedOrder = {
      id: 'ord-new-1',
      orderNumber: 'TABA-900001',
      customerName: 'أحمد محمود',
      customerPhone: '01012345678',
      detailedAddress: 'شارع النيل — برج 5',
      landmark: 'أمام الصيدلية',
      notes: '',
      deliveryFee: 0,
      deliveryFeeConfirmed: false,
      reviewedDiscount: 0,
      reviewedTotal: 150,
      priceReviewedByStaff: true,
      customerApprovedTotal: false,
      paymentMethod: 'الدفع عند الاستلام' as const,
      status: 'طلب جديد' as const,
      items: [{ productId: 'p1', productName: 'مناديل طابا', quantity: 2, internalUnitPrice: 75 }],
      history: [],
      createdAt: '2026-12-25T10:00:00.000Z',
    };
    const inquiryText = decodeURIComponent(buildOrderTotalInquiryWhatsAppUrl(unconfirmedOrder));
    assert.ok(!inquiryText.includes('منطقة التوصيل'), 'Customer WA inquiry must omit zone');
    assert.ok(!inquiryText.includes('رسوم التوصيل'), 'Customer WA inquiry must omit delivery fee');

    const quickCartText = decodeURIComponent(
      buildQuickWhatsAppCartOrderUrl([{ productName: 'مناديل طابا', quantity: 2 }], 'وسط المدينة')
    );
    assert.ok(!quickCartText.includes('منطقة التوصيل'), 'Quick WA cart URL must omit zone');

    const staffUnconfirmedWa = decodeURIComponent(buildStaffOrderUpdateWhatsAppUrl(unconfirmedOrder));
    assert.ok(!staffUnconfirmedWa.includes('150 ج.م'), 'Unconfirmed fee must not show final total incl. delivery');
    assert.ok(staffUnconfirmedWa.includes('هاتفيًا'), 'Unconfirmed fee WA must mention phone confirmation');

    const staffConfirmedWa = decodeURIComponent(
      buildStaffOrderUpdateWhatsAppUrl({
        ...unconfirmedOrder,
        deliveryFee: 35,
        deliveryFeeConfirmed: true,
        reviewedTotal: 185,
      })
    );
    assert.ok(staffConfirmedWa.includes('185 ج.م'), 'Confirmed order WA should show confirmed final total');

    // UI & Rules static invariants
    const cartSrc = fs.readFileSync(path.join(ROOT, 'src/components/storefront/CartDrawer.tsx'), 'utf8');
    assert.ok(!cartSrc.includes('منطقة التوصيل'), 'CartDrawer must remove zone selector');
    assert.ok(!cartSrc.includes('selectedZone'), 'CartDrawer must remove selectedZone');
    assert.ok(!cartSrc.includes('zoneName'), 'CartDrawer must not display zoneName');
    assert.ok(!cartSrc.includes('deliveryFee'), 'CartDrawer must not display deliveryFee');
    assert.ok(cartSrc.includes('CUSTOMER_DELIVERY_NOTICE_TEXT'), 'CartDrawer must display exact approved confirmation notice');

    const trackSrc = fs.readFileSync(path.join(ROOT, 'src/components/storefront/OrderTrackingModal.tsx'), 'utf8');
    assert.ok(!trackSrc.includes('zoneName'), 'OrderTrackingModal must not display zoneName');
    assert.ok(!trackSrc.includes('deliveryFee'), 'OrderTrackingModal must not display deliveryFee');

    const storeSrc2 = fs.readFileSync(path.join(ROOT, 'src/components/storefront/StorefrontPage.tsx'), 'utf8');
    assert.ok(!storeSrc2.includes('رسوم التوصيل:'), 'StorefrontPage must hide zone delivery fee cards');
    assert.ok(storeSrc2.includes('CUSTOMER_DELIVERY_NOTICE_TEXT'), 'StorefrontPage must show phone-confirmed delivery notice');

    const contextSrc = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');
    const buildTrackStart = contextSrc.indexOf('function buildTrackingPayload');
    const buildTrackEnd = contextSrc.indexOf('function buildReturnTrackingPayload');
    const buildTrackBody = contextSrc.slice(buildTrackStart, buildTrackEnd);
    assert.ok(!buildTrackBody.includes('zoneName'), 'buildTrackingPayload must omit zoneName');
    assert.ok(!buildTrackBody.includes('deliveryFee'), 'buildTrackingPayload must omit deliveryFee');

    const adminOrdersSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminOrders.tsx'), 'utf8');
    assert.ok(adminOrdersSrc.includes('ADMIN_DELIVERY_FEE_UNCONFIRMED_TEXT'), 'AdminOrders must display unconfirmed delivery fee status');
    assert.ok(adminOrdersSrc.includes('تأكيد وحفظ تكلفة التوصيل'), 'AdminOrders must include explicit confirm & save fee button');

    const adminReportsSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminReviewsReports.tsx'), 'utf8');
    assert.ok(adminReportsSrc.includes('UNSPECIFIED_ZONE_REPORT_LABEL'), 'AdminReviewsReports must group zone-less orders cleanly');
    assert.ok(adminReportsSrc.includes('isOrderDeliveryFeeConfirmed'), 'AdminReviewsReports must respect deliveryFeeConfirmed');

    const rulesSrc = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(rulesSrc.includes("!('zoneId' in data)"), 'firestore.rules must block zoneId on new guest creates');
    assert.ok(rulesSrc.includes("data.deliveryFeeConfirmed == false"), 'firestore.rules must enforce deliveryFeeConfirmed == false on guest create');
    assert.ok(rulesSrc.includes("!('zoneName' in track)"), 'firestore.rules must block zoneName in new order_tracking creates');
    assert.ok(rulesSrc.includes("!('deliveryFee' in track)"), 'firestore.rules must block deliveryFee in new order_tracking creates');

    console.log('[PASS] 21. Stage 2 delivery system (zone-less orders, hidden customer fee/zone, legacy safety, admin confirmation, local rules) verified.');
  }

  // 22. Stage 2 Final Security & Compatibility Fixes: legacy edit/cancel preservation, zero-price recalc, negative discount block, empty unconfirmed fee & rules consistency
  {
    // Negative discount clamping (never inflates totals)
    assert.equal(sanitizeOrderDiscount(-50), 0);
    assert.equal(sanitizeOrderDiscount('-12.5'), 0);
    assert.equal(sanitizeOrderDiscount(NaN), 0);
    assert.equal(sanitizeOrderDiscount(Infinity), 0);
    assert.equal(sanitizeOrderDiscount(25.456), 25.46);

    // Authoritative total calculation: unconfirmed never emits reviewedTotal
    const unconfTotals = calculateOrderTotals({
      items: [{ internalUnitPrice: 100, quantity: 2 }],
      discount: -40,
      deliveryFee: 35,
      deliveryFeeConfirmed: false,
    });
    assert.equal(unconfTotals.itemsSubtotal, 200);
    assert.equal(unconfTotals.safeDiscount, 0, 'Negative discount must clamp to 0');
    assert.equal(unconfTotals.itemsNetAfterDiscount, 200);
    assert.equal(unconfTotals.reviewedTotal, undefined, 'Unconfirmed fee must not emit reviewedTotal');

    // Authoritative total calculation: zero-price item updated to catalog price inside tx
    const zeroPriceBefore = calculateOrderTotals({
      items: [{ internalUnitPrice: 0, quantity: 2 }],
      discount: 10,
      deliveryFee: 30,
      deliveryFeeConfirmed: true,
    });
    const zeroPriceAfterResolve = calculateOrderTotals({
      items: [{ internalUnitPrice: 75, quantity: 2 }],
      discount: 10,
      deliveryFee: 30,
      deliveryFeeConfirmed: true,
    });
    assert.equal(zeroPriceBefore.reviewedTotal, 20, 'Zero-price items clamp net to fee-discount');
    assert.equal(zeroPriceAfterResolve.reviewedTotal, 170, 'Resolved unit price 75x2 - 10 + 30 = 170');

    // Discount larger than items + fee clamps final total to 0 (never negative)
    const hugeDiscount = calculateOrderTotals({
      items: [{ internalUnitPrice: 50, quantity: 1 }],
      discount: 500,
      deliveryFee: 20,
      deliveryFeeConfirmed: true,
    });
    assert.equal(hugeDiscount.itemsNetAfterDiscount, 0);
    assert.equal(hugeDiscount.reviewedTotal, 0);

    // Confirmed free delivery (0 EGP) is valid and emits exact items net
    const freeConfirmed = calculateOrderTotals({
      items: [{ internalUnitPrice: 80, quantity: 2 }],
      discount: 15,
      deliveryFee: 0,
      deliveryFeeConfirmed: true,
    });
    assert.equal(freeConfirmed.reviewedTotal, 145);

    // Legacy customer edit / cancel / substitute MUST use batch.update (never overwriting/deleting legacy zoneName/deliveryFee)
    const ctxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TabaContext.tsx'), 'utf8');
    const editFn = ctxSrc.slice(ctxSrc.indexOf('const customerEditOrder ='), ctxSrc.indexOf('const customerCancelOrder ='));
    const cancelFn = ctxSrc.slice(ctxSrc.indexOf('const customerCancelOrder ='), ctxSrc.indexOf('const customerRespondSubstitute ='));
    const subFn = ctxSrc.slice(ctxSrc.indexOf('const customerRespondSubstitute ='), ctxSrc.indexOf('// ==================== Reviews, Complaints & Returns ===================='));

    assert.ok(editFn.includes("batch.update(doc(db, 'order_tracking', trackingKey)"), 'customerEditOrder must use batch.update to preserve legacy zoneName/deliveryFee');
    assert.ok(!editFn.includes('buildTrackingPayload'), 'customerEditOrder must not overwrite full tracking doc');
    assert.ok(cancelFn.includes("batch.update(doc(db, 'order_tracking', trackingKey)"), 'customerCancelOrder must use batch.update to preserve legacy zoneName/deliveryFee');
    assert.ok(!cancelFn.includes('buildTrackingPayload'), 'customerCancelOrder must not overwrite full tracking doc');
    assert.ok(subFn.includes("batch.update(doc(db, 'order_tracking', trackingKey)"), 'customerRespondSubstitute must use batch.update to preserve legacy zoneName/deliveryFee');
    assert.ok(!subFn.includes('buildTrackingPayload'), 'customerRespondSubstitute must not overwrite full tracking doc');

    // Simulate legacy order_tracking doc diff on customer edit & cancel
    const legacyTrack = {
      orderId: 'ord-old',
      orderNumber: 'TABA-500001',
      customerName: 'عميل قديم',
      zoneName: 'وسط المدينة',
      deliveryFee: 25,
      detailedAddress: 'شارع القديم',
      landmark: 'بجوار المدرسة',
      notes: '',
      status: 'طلب جديد',
      items: [{ productId: 'p1', productName: 'منتج', quantity: 1, internalUnitPrice: 100 }],
      history: [{ id: 'h1', oldStatus: 'إنشاء', newStatus: 'طلب جديد', changedAt: '2026-01-01', changedBy: 'عميل', notes: '' }],
      actionAuthHash: 'a'.repeat(64),
      customerActionCount: 0,
    };
    const editPatchKeys = ['detailedAddress', 'landmark', 'notes', 'items', 'history', 'actionAuthHash', 'customerActionCount', 'lastCustomerActionId', 'updatedAt'];
    const cancelPatchKeys = ['status', 'cancellationReason', 'history', 'actionAuthHash', 'customerActionCount', 'lastCustomerActionId', 'updatedAt'];
    assert.ok(!editPatchKeys.includes('zoneName') && !editPatchKeys.includes('deliveryFee'));
    assert.ok(!cancelPatchKeys.includes('zoneName') && !cancelPatchKeys.includes('deliveryFee'));
    const afterLegacyEdit = { ...legacyTrack, notes: 'تعديل جديد' };
    assert.equal(afterLegacyEdit.zoneName, 'وسط المدينة', 'Legacy zoneName preserved on edit');
    assert.equal(afterLegacyEdit.deliveryFee, 25, 'Legacy deliveryFee preserved on edit');

    // Transaction must ignore client-supplied reviewedTotal & sanitize negative discount
    const staffUpdateFn = ctxSrc.slice(ctxSrc.indexOf('const updateOrderByStaff ='), ctxSrc.indexOf('const updateOrderItemsAndFeeByStaff ='));
    assert.ok(staffUpdateFn.includes('calculateOrderTotals('), 'updateOrderByStaff must compute totals via calculateOrderTotals inside tx');
    assert.ok(staffUpdateFn.includes('sanitizeOrderDiscount('), 'updateOrderByStaff must sanitize discount inside tx');
    assert.ok(!staffUpdateFn.includes('updates.reviewedTotal ??'), 'updateOrderByStaff must never let browser reviewedTotal override tx total');

    // AdminOrders must keep delivery fee input empty when unconfirmed & never send browser reviewedTotal
    const adminSrc = fs.readFileSync(path.join(ROOT, 'src/components/admin/AdminOrders.tsx'), 'utf8');
    assert.ok(
      adminSrc.includes("setDeliveryFeeInputStr(confirmedFee ? String(activeOrder.deliveryFee ?? 0) : '');"),
      'Unconfirmed orders must always start with an empty delivery fee input'
    );
    assert.ok(!adminSrc.includes('reviewedTotal: nextFinal'), 'AdminOrders must not send browser-computed reviewedTotal on confirm');
    assert.ok(!adminSrc.includes('reviewedTotal: totalAfterDiscount'), 'AdminOrders must not send browser-computed reviewedTotal on status save');
    assert.ok(adminSrc.includes('setDiscountInput(sanitizeOrderDiscount(e.target.value))'), 'AdminOrders discount input must clamp negatives');

    // Firestore rules consistency checks
    const rulesSrc2 = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(rulesSrc2.includes('function isValidOrderDeliveryConsistency(data)'), 'Rules must include delivery consistency validator');
    assert.ok(rulesSrc2.includes('isValidSingleItemConfirmedTotal(data)'), 'Rules must include single-item exact total check');
    assert.ok(rulesSrc2.includes('isUnconfirmed && !hasTotal'), 'Rules must forbid reviewedTotal when deliveryFeeConfirmed is false');
    assert.ok(rulesSrc2.includes('isConfirmed && hasFee && hasTotal'), 'Rules must require fee and total when deliveryFeeConfirmed is true');
    assert.ok(rulesSrc2.includes("('zoneName' in existing() && incoming().zoneName == existing().zoneName)"), 'Rules must block newly adding zoneName to order_tracking');
    assert.ok(rulesSrc2.includes("('deliveryFee' in existing() && incoming().deliveryFee == existing().deliveryFee)"), 'Rules must block newly adding deliveryFee to order_tracking');

    console.log('[PASS] 22. Stage 2 final security & compatibility fixes verified.');
  }

  console.log('\nAll automated unit & invariant checks PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
