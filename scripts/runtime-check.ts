import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { deleteApp, initializeApp } from 'firebase/app';
import { collection, doc, getDoc, getDocs, getFirestore, limit, query } from 'firebase/firestore';

const ROOT = process.cwd();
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

async function waitForServer(url: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for server boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function verifyBuiltHostingRuntime(): Promise<void> {
  const distDir = path.join(ROOT, 'dist-test');
  assert.ok(fs.existsSync(path.join(distDir, 'index.html')), 'dist-test/index.html missing');

  const port = 4175;
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(
    'npx',
    ['vite', 'preview', '--outDir', 'dist-test', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  try {
    await waitForServer(baseUrl);
    const htmlRes = await fetch(baseUrl);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('طابا') && html.includes('<div id="root"></div>'));

    const assetUrls = new Set<string>([
      '/robots.txt',
      '/sitemap.xml',
      '/assets/aistudio/IMG_0035_58f5bab1.jpeg',
    ]);
    for (const m of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
      assetUrls.add(m[1]);
    }

    for (const rel of assetUrls) {
      const r = await fetch(`${baseUrl}${rel}`);
      assert.equal(r.status, 200, `Expected 200 OK for ${rel}, got ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      assert.ok(buf.byteLength > 0, `Empty response for ${rel}`);
    }
    console.log(`[PASS] Runtime HTTP bundle check: served / + ${assetUrls.size} static/JS/CSS assets with 200 OK.`);
  } finally {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function verifyLiveProdReadOnlySecurityAndMetrics(): Promise<void> {
  const app = initializeApp(prodCfg, `runtime-probe-${Date.now()}`);
  const db = getFirestore(app, prodCfg.firestoreDatabaseId);

  try {
    const privateCols = [
      'orders',
      'staff_users',
      'staff_uid_map',
      'product_pricing',
      'backup_snapshots',
      'audit_log',
      'complaints',
      'return_requests',
    ];
    for (const col of privateCols) {
      let denied = false;
      try {
        await getDocs(query(collection(db, col), limit(1)));
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        assert.equal(code, 'permission-denied', `Unexpected error on ${col}: ${code}`);
        denied = true;
      }
      assert.equal(denied, true, `Security alert: private collection ${col} was readable!`);
    }
    console.log(`[PASS] Live Prod RBAC Read-Only Probe (Web SDK): all ${privateCols.length} private collections returned permission-denied.`);

    const publicCols = ['categories', 'products', 'banners', 'zones', 'faqs'];
    let totalPublicBytes = 0;
    const counts: Record<string, number> = {};
    const legacyExposedProducts: Array<{ id: string; internalPrice: number }> = [];
    for (const col of publicCols) {
      const snap = await getDocs(collection(db, col));
      counts[col] = snap.size;
      for (const d of snap.docs) {
        const data = d.data();
        totalPublicBytes += Buffer.byteLength(JSON.stringify(data), 'utf8');
        if (col === 'products' && Number(data.internalPrice ?? 0) > 0) {
          legacyExposedProducts.push({ id: d.id, internalPrice: Number(data.internalPrice) });
        }
      }
    }
    const settingsSnap = await getDoc(doc(db, 'settings', 'store'));
    assert.equal(settingsSnap.exists(), true, 'settings/store must exist on prod');
    const settingsData = settingsSnap.data();
    totalPublicBytes += Buffer.byteLength(JSON.stringify(settingsData), 'utf8');

    console.log(
      `[PASS] Live Prod Catalog Metrics (Read-Only): docs=${JSON.stringify(counts)}, total JSON payload=${(totalPublicBytes / 1024).toFixed(1)} KB, catalogUpdatedAt=${settingsData?.catalogUpdatedAt ?? 'none'}`
    );
    if (legacyExposedProducts.length > 0) {
      console.log(
        `[WARN] Live Prod DB currently has ${legacyExposedProducts.length} pre-migration product doc(s) with non-zero internalPrice (${legacyExposedProducts.map((x) => `${x.id}:${x.internalPrice}`).join(', ')}). First admin login after production deploy will automatically isolate them to product_pricing/.`
      );
    }
  } finally {
    await deleteApp(app).catch(() => {});
  }
}

async function main() {
  console.log('=== TABA_STORE Real Runtime & Read-Only Live Check ===\n');
  await verifyBuiltHostingRuntime();
  await verifyLiveProdReadOnlySecurityAndMetrics();
  console.log('\nRuntime checks completed cleanly with ZERO database writes.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
