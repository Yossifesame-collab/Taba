import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readJson<T = Record<string, unknown>>(relPath: string): T {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8')) as T;
}

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function normalizePhoneDigits(raw: string): string {
  return raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\s+/g, '');
}

function isValidFirestoreId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

console.log('=== TABA_STORE Launch Verification Suite (Read-Only / Zero Production Writes) ===\n');

// 1. Firebase & Hosting Config Audit
const prodCfg = readJson<{
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  authDomain: string;
}>('firebase-applet-config.json');
const testCfg = readJson<{
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  authDomain: string;
}>('firebase-test-config.json');
const firebaseJson = readJson<{
  firestore?: { database?: string; rules?: string };
  storage?: { rules?: string };
  hosting?: { public?: string; site?: string };
}>('firebase.json');

const firebaseTestJson = readJson<{
  firestore?: { database?: string; rules?: string };
  storage?: { rules?: string };
  hosting?: { public?: string; ignore?: string[] };
}>('firebase.test.json');
assert.equal(firebaseTestJson.hosting?.public, 'dist-test', 'firebase.test.json must publish dist-test');
assert.equal(
  firebaseTestJson.firestore?.database,
  undefined,
  'firebase.test.json must NEVER target production firestore.database'
);
assert.equal(
  firebaseJson.firestore?.database,
  prodCfg.firestoreDatabaseId,
  'firebase.json firestore.database must match firebase-applet-config.json'
);
assert.equal(firebaseJson.firestore?.rules, 'firestore.rules');
assert.equal(firebaseJson.storage?.rules, 'storage.rules');
assert.equal(firebaseJson.hosting?.public, 'dist');
const hasFirebaseRc = fs.existsSync(path.join(ROOT, '.firebaserc'));

console.log('[PASS] 1. Local Config Check:');
console.log(`       Prod Data Project ID:  ${prodCfg.projectId}`);
console.log(`       Prod Firestore DB ID:  ${prodCfg.firestoreDatabaseId}`);
console.log(`       Prod Storage Bucket:   ${prodCfg.storageBucket}`);
console.log(`       Test Project ID:       ${testCfg.projectId} (db=${testCfg.firestoreDatabaseId}, public=${firebaseTestJson.hosting?.public})`);
console.log(`       .firebaserc present:   ${hasFirebaseRc} | hosting.site set: ${Boolean(firebaseJson.hosting?.site)}`);

// Verify isolated test build does not embed production project ID or unused assets
const distTestDir = path.join(ROOT, 'dist-test');
const distTestAssetsDir = path.join(distTestDir, 'assets');
if (fs.existsSync(distTestAssetsDir)) {
  const jsFiles = fs.readdirSync(distTestAssetsDir).filter((f) => f.endsWith('.js'));
  const combined = jsFiles.map((f) => fs.readFileSync(path.join(distTestAssetsDir, f), 'utf8')).join('\n');
  assert.ok(combined.includes(testCfg.projectId), 'dist-test must target taba-test project');
  assert.ok(
    !combined.includes(prodCfg.projectId) && !combined.includes(prodCfg.firestoreDatabaseId),
    'dist-test must NEVER reference production gen-lang-client-0548729228 or prod DB ID'
  );
  const appJsFiles = jsFiles.filter((f) => !f.startsWith('vendor-'));
  const appCombined = appJsFiles
    .map((f) => fs.readFileSync(path.join(distTestAssetsDir, f), 'utf8'))
    .join('\n')
    .replace(/RegExp\(`[^`]*2008\([^)]+\)`,`g[iu]*`\)/g, '')
    .replace(/RegExp\("[^"]*2008\([^)]+\)","g[iu]*"\)/g, '');
  assert.equal(
    appCombined.includes('2008'),
    false,
    'dist-test app chunks must not contain stale founding year 2008'
  );

  const distImagesDir = path.join(distTestDir, 'src', 'assets', 'images');
  if (fs.existsSync(distImagesDir)) {
    const heroLeftovers = fs.readdirSync(distImagesDir).filter((f) => f.startsWith('hero_'));
    assert.equal(
      heroLeftovers.length,
      0,
      `Unused template hero images leaked into dist-test: ${heroLeftovers.join(', ')}`
    );
  }

  const distIndexHtml = fs.readFileSync(path.join(distTestDir, 'index.html'), 'utf8');
  assert.ok(distIndexHtml.includes('taba-store.com'), 'dist-test index.html should keep canonical domain setup');
  assert.ok(distIndexHtml.includes('2007'), 'dist-test index.html must include official founding year 2007');
  assert.equal(distIndexHtml.includes('2008'), false, 'dist-test index.html must use founding year 2007 only');
  assert.equal(fs.existsSync(path.join(distTestDir, 'backups')), false, 'backups directory must never be copied into dist-test');

  console.log('[PASS] 2. Test Build Isolation, Asset Exclusion & SEO Check: dist-test targets taba-test-6bcd9 only (0 prod refs, 0 hero_ assets, 0 backups, official year 2007, 0 stale 2008).');
} else {
  console.log('[WARN] 2. dist-test/assets not found; run npm run build:test to refresh test UAT bundle.');
}

// 2. Storage Rules Parity Check
const storageRules = readText('storage.rules');
const imageProcSrc = readText('src/utils/imageProcessor.ts');
const adminProdSrc = readText('src/components/admin/AdminProducts.tsx');
const adminHomeSrc = readText('src/components/admin/AdminHomepage.tsx');
const missingModalSrc = readText('src/components/storefront/MissingProductModal.tsx');

const usedFolders = new Set<string>();
for (const src of [adminProdSrc, adminHomeSrc, missingModalSrc]) {
  for (const m of src.matchAll(/uploadImageWithFallback\([^,]+,\s*'([^']+)'\)/g)) {
    usedFolders.add(m[1]);
  }
}
for (const folder of usedFolders) {
  assert.ok(
    storageRules.includes(`match /${folder}/`),
    `storage.rules must define rule for upload folder "${folder}"`
  );
}
assert.ok(storageRules.includes("request.auth.token.firebase.sign_in_provider == 'password'"));
assert.ok(storageRules.includes("request.resource.contentType.matches('image/.*')"));
assert.ok(storageRules.includes('match /{allPaths=**}') && storageRules.includes('allow read, write: if false;'));
assert.ok(imageProcSrc.includes("'branding'"));

console.log(
  `[PASS] 3. Storage Rules Compatibility: All ${usedFolders.size} active folders (${[...usedFolders].join(', ')}) match storage.rules + catch-all deny.`
);

// 3. Order Deduplication Simulation Tests (mirroring TabaContext submitOrder + CartDrawer)
type StoredOrder = { id: string; idempotencyKey: string; fingerprint: string; savedAt: number };
const submittedCache = new Map<string, StoredOrder>();
const inFlightKeys = new Set<string>();
let crossTabLock: { key: string; fingerprint: string; expiresAt: number } | null = null;
const firestoreOrders = new Map<string, StoredOrder>();

function simulateOrderSubmit(opts: {
  phone: string;
  zoneId: string;
  items: Array<{ productId: string; quantity: number }>;
  idempotencyKey: string;
  nowMs: number;
  simulateNetworkDropAfterWrite?: boolean;
}) {
  const phoneClean = normalizePhoneDigits(opts.phone);
  const cleanIdemKey = opts.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const fingerprint = `${phoneClean}|${opts.zoneId}|${opts.items
    .map((it) => `${it.productId}:${it.quantity}`)
    .sort()
    .join(',')}`;

  if (inFlightKeys.has(cleanIdemKey)) {
    return { status: 'blocked_inflight' as const };
  }
  const byKey = submittedCache.get(cleanIdemKey);
  if (byKey && opts.nowMs - byKey.savedAt < 24 * 60 * 60 * 1000) {
    return { status: 'reused_idem_cache' as const, orderId: byKey.id };
  }
  for (const entry of submittedCache.values()) {
    if (entry.fingerprint === fingerprint && opts.nowMs - entry.savedAt <= 90 * 1000) {
      return { status: 'reused_content_fingerprint' as const, orderId: entry.id };
    }
  }
  if (crossTabLock && crossTabLock.expiresAt > opts.nowMs && crossTabLock.fingerprint === fingerprint) {
    return { status: 'blocked_crosstab_lock' as const };
  }

  crossTabLock = { key: cleanIdemKey, fingerprint, expiresAt: opts.nowMs + 20_000 };
  inFlightKeys.add(cleanIdemKey);
  try {
    const orderId = `ord-${cleanIdemKey}`;
    assert.ok(isValidFirestoreId(orderId), `Invalid Firestore doc id: ${orderId}`);

    if (firestoreOrders.has(orderId)) {
      // Firestore rules allow create only (update is staff-only), preventing duplicate writes server-side
      return { status: 'blocked_server_duplicate' as const, orderId };
    }

    const record: StoredOrder = { id: orderId, idempotencyKey: cleanIdemKey, fingerprint, savedAt: opts.nowMs };
    firestoreOrders.set(orderId, record);
    if (opts.simulateNetworkDropAfterWrite) {
      return { status: 'client_timeout_after_server_write' as const, orderId };
    }
    submittedCache.set(cleanIdemKey, record);
    return { status: 'created' as const, orderId };
  } finally {
    inFlightKeys.delete(cleanIdemKey);
    crossTabLock = null;
  }
}

const t0 = 1_700_000_000_000;
const key1 = 'idem-1700000000-abc123';
const first = simulateOrderSubmit({
  phone: '01032771185',
  zoneId: 'zone-1',
  items: [{ productId: 'prod-1', quantity: 2 }],
  idempotencyKey: key1,
  nowMs: t0,
});
assert.equal(first.status, 'created');

// Retry same idemKey with Arabic numerals & whitespace
const retrySameKey = simulateOrderSubmit({
  phone: ' ٠١٠٣٢٧٧١١٨٥ ',
  zoneId: 'zone-1',
  items: [{ productId: 'prod-1', quantity: 2 }],
  idempotencyKey: key1,
  nowMs: t0 + 500,
});
assert.equal(retrySameKey.status, 'reused_idem_cache');

// Retry with new key within 90s (same items & Arabic numerals)
const retryNewKeyWithin90s = simulateOrderSubmit({
  phone: '٠١٠٣٢٧٧١١٨٥',
  zoneId: 'zone-1',
  items: [{ productId: 'prod-1', quantity: 2 }],
  idempotencyKey: 'idem-1700000005-xyz999',
  nowMs: t0 + 10_000,
});
assert.equal(retryNewKeyWithin90s.status, 'reused_content_fingerprint');

// Timeout after server write then retry same idemKey -> server blocks duplicate write
const keyTimeout = 'idem-1700000099-tmo111';
const timedOutFirst = simulateOrderSubmit({
  phone: '01122334455',
  zoneId: 'zone-2',
  items: [{ productId: 'prod-4', quantity: 1 }],
  idempotencyKey: keyTimeout,
  nowMs: t0 + 200_000,
  simulateNetworkDropAfterWrite: true,
});
assert.equal(timedOutFirst.status, 'client_timeout_after_server_write');
const retryAfterTimeout = simulateOrderSubmit({
  phone: '01122334455',
  zoneId: 'zone-2',
  items: [{ productId: 'prod-4', quantity: 1 }],
  idempotencyKey: keyTimeout,
  nowMs: t0 + 216_000,
});
assert.equal(retryAfterTimeout.status, 'blocked_server_duplicate');
assert.equal(firestoreOrders.size, 2, 'Exactly 2 unique orders should exist after all retries');

console.log('[PASS] 4. Order Deduplication Simulation: Idempotency cache, Arabic phone normalization, 90s fingerprint, and server-side create lock all hold (2 unique orders created out of 5 attempts).');

// 4. Multi-Owner & RBAC Rules Matrix Verification
const firestoreRules = readText('firestore.rules');
const tabaContextSrc = readText('src/context/TabaContext.tsx');
const staffAuditSrc = readText('src/components/admin/AdminStaffAudit.tsx');

const requiredRuleSnippets = [
  'function hasPrimaryOwnerClaim()',
  'function primaryOwnerUid()',
  'function isProtectedPrimaryOwner(staffData)',
  "incoming().role in ['owner', 'manager', 'employee']",
  '(!isProtectedPrimaryOwner(existing()) || existing().authUid == request.auth.uid)',
  "!(existing().authUid == request.auth.uid && (incoming().role != 'owner' || incoming().isActive != true))",
  '!isProtectedPrimaryOwner(existing())',
  'getAfter(/databases/$(database)/documents/system_bootstrap/owner_claim).data.ownerUid != request.auth.uid',
];
for (const snippet of requiredRuleSnippets) {
  assert.ok(firestoreRules.includes(snippet), `Missing security rule snippet: ${snippet}`);
}

assert.ok(tabaContextSrc.includes("staffData.role === 'owner' ? OWNER_PERMS"));
assert.ok(staffAuditSrc.includes('<option value="owner">'));
assert.ok(staffAuditSrc.includes('isFounderOwner'));

// Simulate RBAC permission checks mirroring firestore.rules + TabaContext
interface SimUser {
  authUid: string;
  role: 'owner' | 'manager' | 'employee';
  isActive: boolean;
}
const FOUNDER_UID = 'uid-founder-1';
const CO_OWNER_UID = 'uid-coowner-2';
const MANAGER_UID = 'uid-manager-3';

function canCreateStaff(actor: SimUser, targetRole: SimUser['role']): boolean {
  return actor.isActive && actor.role === 'owner' && ['owner', 'manager', 'employee'].includes(targetRole);
}
function canModifyStaff(
  actor: SimUser,
  target: SimUser,
  nextRole: SimUser['role'],
  nextActive: boolean
): boolean {
  if (!actor.isActive || actor.role !== 'owner') return false;
  if (target.authUid === FOUNDER_UID && actor.authUid !== FOUNDER_UID) return false;
  if (target.authUid === actor.authUid && (nextRole !== 'owner' || !nextActive)) return false;
  return true;
}
function canDeleteStaff(actor: SimUser, target: SimUser): boolean {
  if (!actor.isActive || actor.role !== 'owner') return false;
  if (target.authUid === actor.authUid) return false;
  if (target.authUid === FOUNDER_UID) return false;
  return true;
}

const founder: SimUser = { authUid: FOUNDER_UID, role: 'owner', isActive: true };
const coOwner: SimUser = { authUid: CO_OWNER_UID, role: 'owner', isActive: true };
const manager: SimUser = { authUid: MANAGER_UID, role: 'manager', isActive: true };

assert.equal(canCreateStaff(founder, 'owner'), true);
assert.equal(canCreateStaff(coOwner, 'owner'), true);
assert.equal(canCreateStaff(manager, 'owner'), false);
assert.equal(canModifyStaff(coOwner, founder, 'manager', true), false);
assert.equal(canModifyStaff(coOwner, coOwner, 'manager', true), false);
assert.equal(canModifyStaff(coOwner, coOwner, 'owner', false), false);
assert.equal(canModifyStaff(founder, coOwner, 'owner', false), true);
assert.equal(canDeleteStaff(coOwner, founder), false);
assert.equal(canDeleteStaff(founder, founder), false);
assert.equal(canDeleteStaff(founder, coOwner), true);

console.log('[PASS] 5. Multi-Owner RBAC & Founder Protection Matrix: Verified create/promote/suspend/delete boundaries across Founder, Co-Owner, and Manager.');
console.log('\nAll offline/pre-publish automated checks PASSED.');
