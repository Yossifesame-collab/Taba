import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_CATEGORIES, INITIAL_PRODUCTS } from '../src/data/tabaSeed';
import { Category, Product } from '../src/types/taba';
import { buildSitemapXml, SITE_BASE_URL } from '../src/utils/seo';

const PROD_PROJECT_ID = 'gen-lang-client-0548729228';
const PROD_DB_ID = 'ai-studio-taba-af6fc20e-1ec4-43c8-b865-229663efe550';

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { mapValue: { fields?: Record<string, FirestoreValue> } }
  | { arrayValue: { values?: FirestoreValue[] } };

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number.parseInt(val.integerValue, 10);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) return (val.arrayValue.values ?? []).map(decodeFirestoreValue);
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

async function fetchCollectionReadOnly<T>(collectionId: string): Promise<T[] | null> {
  const endpoint = `https://firestore.googleapis.com/v1/projects/${PROD_PROJECT_ID}/databases/${PROD_DB_ID}/documents:runQuery`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          limit: 500,
        },
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      document?: { name: string; fields?: Record<string, FirestoreValue> };
    }>;
    const docs: T[] = [];
    for (const row of rows) {
      if (!row.document?.fields) continue;
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row.document.fields)) {
        obj[k] = decodeFirestoreValue(v);
      }
      if (!obj.id) {
        const parts = row.document.name.split('/');
        obj.id = parts[parts.length - 1];
      }
      docs.push(obj as T);
    }
    return docs;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function main() {
  const allowFallback = process.env.SITEMAP_ALLOW_FALLBACK !== '0';
  const [liveCategories, liveProducts] = await Promise.all([
    fetchCollectionReadOnly<Category>('categories'),
    fetchCollectionReadOnly<Product>('products'),
  ]);

  let source: 'live-firestore' | 'seed-fallback' = 'live-firestore';
  let categories: Category[];
  let products: Product[];

  if (liveCategories && liveProducts && liveCategories.length > 0 && liveProducts.length > 0) {
    categories = liveCategories;
    products = liveProducts;
  } else if (allowFallback) {
    source = 'seed-fallback';
    categories = INITIAL_CATEGORIES;
    products = INITIAL_PRODUCTS;
  } else {
    throw new Error('Failed to fetch live categories/products for sitemap generation.');
  }

  const xml = buildSitemapXml({
    categories,
    products,
    siteUrl: SITE_BASE_URL,
    nowIso: new Date().toISOString(),
  });

  // Basic sanity checks against private/admin leaks
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    throw new Error('Generated sitemap.xml missing XML declaration');
  }
  if (/\/admin|login/i.test(xml)) {
    throw new Error('Generated sitemap.xml must never include admin or login URLs');
  }

  const outPath = path.resolve(process.cwd(), 'public', 'sitemap.xml');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, xml, 'utf8');

  const urlCount = (xml.match(/<url>/g) ?? []).length;
  console.log(
    `[sitemap] Wrote ${urlCount} URLs to public/sitemap.xml (source=${source}, categories=${categories.length}, products=${products.length})`
  );
}

main().catch((err) => {
  console.error('[sitemap] Error:', err);
  process.exit(1);
});
