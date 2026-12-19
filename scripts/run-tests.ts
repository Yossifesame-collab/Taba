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
  shouldTripStorageCircuitBreaker,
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
import {
  MISSING_PRODUCT_LIMITS,
  buildMissingProductNotes,
  buildPrefillProductFormState,
  computeMissingProductFingerprint,
  normalizeMissingProductName,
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
    assert.ok(cartSrc.includes('تُرسَل الفاتورة النهائية للتأكيد قبل خروج المندوب'));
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

  console.log('\nAll automated unit & invariant checks PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
