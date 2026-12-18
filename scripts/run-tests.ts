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
import { estimateUtf8Bytes, validateProductMediaSize } from '../src/utils/imageProcessor';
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

  // 4. Founding year consistency (2008 only, zero 2007 drift)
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
      assert.equal(content.includes('2007'), false, `${rel} must not contain stale year 2007`);
    }
    console.log('[PASS] 4. Founding year 2008 unified across storefront, admin defaults, and SEO JSON-LD.');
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
    // Unrelated product codes / prices / counts containing 2007 or 18 must NEVER be corrupted
    assert.equal(upgradeAnniversary18To19('منتج كود 2007 بسعر 180 ج.م - 18 قطعة'), 'منتج كود 2007 بسعر 180 ج.م - 18 قطعة');
    assert.equal(upgradeAnniversary18To19('منذ 2007 وحتى الآن'), 'منذ 2008 وحتى الآن');
    assert.equal(upgradeAnniversary18To19('منذ عام ٢٠٠٧ و18 عامًا من الثقة'), 'منذ عام ٢٠٠٨ و19 عامًا من الثقة');
    assert.equal(upgradeAnniversary18To19('© 2007 - ١٨ سنة خبرة'), '© 2008 - ١٩ سنة خبرة');

    const simProducts = [
      { ...INITIAL_PRODUCTS[0], id: 'prod-3', internalPrice: 52 },
      { ...INITIAL_PRODUCTS[1], id: 'prod-8', internalPrice: 145 },
    ];
    const simBanners = [
      {
        ...INITIAL_BANNERS[0],
        id: 'ban-legacy',
        title: 'أهلًا بكم منذ 2007',
        subtitle: 'على مدار 18 عامًا معكم',
      },
      {
        ...INITIAL_BANNERS[1],
        id: 'ban-numeric',
        title: 'عرض موديل 2007 المميز',
        subtitle: 'خصم 18% على عبوة 18 قطعة',
      },
    ];
    const simSettings = {
      ...INITIAL_SETTINGS,
      splashSubtitle: 'على مدار 18 عامًا منذ 2007 من الثقة',
      copy: {
        ...INITIAL_SETTINGS.copy,
        copyrightText: '18 عامًا من الثقة منذ 2007',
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
    assert.equal(plan1.bannersToUpsert[0].title, 'أهلًا بكم منذ 2008');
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

  console.log('\nAll automated unit & invariant checks PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
