import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { deleteApp, initializeApp } from 'firebase/app';
import { collection, doc, getDoc, getDocs, getFirestore, query, where } from 'firebase/firestore';
import {
  mergeSettingsWithDefaults,
  planCatalogMigration,
  stripUndefined,
  verifyBackupPayload,
} from '../src/utils/catalogMigration';
import { Banner, Category, DeliveryZone, FaqItem, Product, ProductReview, StoreSettings } from '../src/types/taba';

const ROOT = process.cwd();
const BACKUP_DIR = path.join(ROOT, 'backups');
const BACKUP_FILE = path.join(BACKUP_DIR, 'prod-public-predeploy-2026-12-18.json');

const prodCfg = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8')
) as {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
};

async function main() {
  console.log('=== Production Read-Only Public Backup & Restore Verification ===\n');
  console.log(`Target Project: ${prodCfg.projectId}`);
  console.log(`Target DB:      ${prodCfg.firestoreDatabaseId}\n`);

  const app = initializeApp(prodCfg, `prod-backup-${Date.now()}`);
  const db = getFirestore(app, prodCfg.firestoreDatabaseId);

  try {
    const [catSnap, prodSnap, banSnap, zoneSnap, faqSnap, revSnap, settingsSnap] = await Promise.all([
      getDocs(collection(db, 'categories')),
      getDocs(collection(db, 'products')),
      getDocs(collection(db, 'banners')),
      getDocs(collection(db, 'zones')),
      getDocs(collection(db, 'faqs')),
      getDocs(query(collection(db, 'reviews'), where('status', '==', 'approved'))),
      getDoc(doc(db, 'settings', 'store')),
    ]);

    assert.equal(settingsSnap.exists(), true, 'settings/store must exist on production');

    const categories = catSnap.docs
      .map((d) => d.data() as Category)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const products = prodSnap.docs.map((d) => d.data() as Product);
    const banners = banSnap.docs
      .map((d) => d.data() as Banner)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const zones = zoneSnap.docs.map((d) => d.data() as DeliveryZone);
    const faqs = faqSnap.docs.map((d) => d.data() as FaqItem);
    const reviews = revSnap.docs.map((d) => {
      const data = { ...(d.data() as Record<string, unknown>) };
      delete data.serverCreatedAt;
      return data as unknown as ProductReview;
    });
    const settings = settingsSnap.data() as StoreSettings;

    // Preserve exact TabaContext.exportJsonBackup structure + metadata header ignored by importJsonBackup
    const payload = {
      _backupMeta: {
        scope: 'public_catalog_and_settings',
        projectId: prodCfg.projectId,
        databaseId: prodCfg.firestoreDatabaseId,
        capturedAt: new Date().toISOString(),
        note: 'Full read-only public production backup. Private collections (orders, product_pricing, staff_users, coupons, complaints, return_requests) require Owner auth via Admin Panel JSON Export.',
      },
      categories,
      products,
      banners,
      zones,
      faqs,
      reviews,
      settings,
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.writeFileSync(BACKUP_FILE, jsonStr, 'utf8');

    const sha256 = crypto.createHash('sha256').update(jsonStr, 'utf8').digest('hex');
    const bytes = Buffer.byteLength(jsonStr, 'utf8');

    // Verify restore readiness via exact app verifyBackupPayload() + schema rules simulation
    const report = verifyBackupPayload(fs.readFileSync(BACKUP_FILE, 'utf8'), products);
    assert.equal(report.valid, true, `Backup verification failed: ${report.errors.join('; ')}`);
    assert.equal(report.summary.categories, categories.length);
    assert.equal(report.summary.products, products.length);
    assert.equal(report.summary.zones, zones.length);
    assert.equal(report.summary.hasSettings, true);

    // Verify banner base64 images & product records survive round-trip cleanly within Firestore doc limits
    for (const c of categories) {
      assert.ok(c.id && c.name, `Invalid category: ${JSON.stringify(c)}`);
    }
    for (const p of products) {
      assert.ok(p.id && p.name && p.categoryId, `Invalid product: ${JSON.stringify(p)}`);
      assert.ok(['متوفر', 'كمية محدودة', 'غير متوفر'].includes(p.availability));
      if (p.imageUrl) {
        assert.ok(p.imageUrl.length <= 600000, `Product image exceeds Firestore ceiling: ${p.id}`);
      }
    }
    for (const b of banners) {
      assert.ok(b.id && b.title, `Invalid banner: ${JSON.stringify(b)}`);
      if (b.imageUrl) {
        assert.ok(b.imageUrl.length <= 600000, `Banner image exceeds Firestore ceiling: ${b.id}`);
      }
    }

    // Dry-run the exact migration plan on the live production snapshot
    const dryPlan1 = planCatalogMigration({
      banners,
      rawSettings: settings,
      products,
      existingPricingIds: new Set<string>(),
      canEditHomepage: true,
      canEditProducts: true,
      nowIso: '2026-12-18T00:00:00.000Z',
    });
    const expectedExposedPrices = products.filter((p) => Number(p.internalPrice ?? 0) > 0).length;
    assert.equal(dryPlan1.pricingToCreate.length, expectedExposedPrices);
    assert.equal(dryPlan1.productIdsToScrubPrice.length, expectedExposedPrices);
    assert.equal(dryPlan1.hasUpdates, expectedExposedPrices > 0 || dryPlan1.bannersToUpsert.length > 0 || dryPlan1.settingsCopyMigrated);
    assert.equal(dryPlan1.nextSettings?.splashSubtitle.includes('2008'), false);
    assert.equal(dryPlan1.nextSettings?.copy.copyrightText.includes('2008'), false);
    assert.equal(dryPlan1.nextSettings?.splashSubtitle.includes('2007'), true);
    assert.equal(dryPlan1.nextSettings?.copy.copyrightText.includes('2007'), true);
    assert.equal(dryPlan1.nextSettings?.whatsappNumber, settings.whatsappNumber);
    assert.equal(dryPlan1.nextSettings?.brandLogoUrl, settings.brandLogoUrl);

    // Verify 2nd run is strictly a zero-write no-op (idempotency check on live data!)
    const scrubbedProducts = products.map((p) =>
      dryPlan1.productIdsToScrubPrice.includes(p.id) ? { ...p, internalPrice: 0 } : p
    );
    const existingAfterRun1 = new Set(dryPlan1.pricingToCreate.map((x) => x.id));
    const dryPlan2 = planCatalogMigration({
      banners,
      rawSettings: stripUndefined(mergeSettingsWithDefaults(dryPlan1.nextSettings)),
      products: scrubbedProducts,
      existingPricingIds: existingAfterRun1,
      canEditHomepage: true,
      canEditProducts: true,
      nowIso: '2026-12-18T00:05:00.000Z',
    });
    assert.equal(dryPlan2.hasUpdates, false, 'Re-running migration must produce 0 updates (idempotent)');
    assert.equal(dryPlan2.pricingToCreate.length, 0);
    assert.equal(dryPlan2.productIdsToScrubPrice.length, 0);
    assert.equal(dryPlan2.bannersToUpsert.length, 0);
    assert.equal(dryPlan2.shouldWriteSettings, false);

    console.log(`[PASS] Exported file: ${path.relative(ROOT, BACKUP_FILE)}`);
    console.log(`       Size:   ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`);
    console.log(`       SHA256: ${sha256}`);
    console.log(
      `       Counts: categories=${categories.length}, products=${products.length}, banners=${banners.length}, zones=${zones.length}, faqs=${faqs.length}, approved_reviews=${reviews.length}, settings=1`
    );
    console.log(
      `       Restore Check: valid=${report.valid}, notices=${report.warnings.length} (missing orders/coupons expected for unauthenticated public snapshot)`
    );
    console.log(
      `       Migration Dry-Run on Live Snapshot: run1 creates ${dryPlan1.pricingToCreate.length} product_pricing docs (${dryPlan1.pricingToCreate.map((x) => `${x.id}=${x.internalPrice}`).join(', ')}) + updates 2008->2007 copy; run2 ops=0 (100% idempotent).`
    );
  } finally {
    await deleteApp(app).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
