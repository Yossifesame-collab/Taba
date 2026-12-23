import { Category, Product } from '../types/taba';
import { isProductPublishedToStorefront } from './productVariants';

export const SITE_BASE_URL = 'https://taba-store.com';

export const DEFAULT_SEO_TITLE =
  'معرض طابا القناطر الخيرية | موقع معرض طابا — كل احتياجات بيتك منذ 2007';

export const DEFAULT_SEO_DESCRIPTION =
  'معرض طابا القناطر الخيرية (القليوبية، مصر) — كل احتياجات بيتك منذ 2007: ورقيات، منظفات ومساحيق، بلاستيك، أدوات منزلية وعناية شخصية مع توصيل سريع ودفع عند الاستلام.';

export const STORE_CONFIRMED_ADDRESS = 'القناطر الخيرية، القليوبية، مصر';

export const GOOGLE_MAPS_EMBED_URL =
  'https://maps.google.com/maps?q=%D8%A7%D9%84%D9%82%D9%86%D8%A7%D8%B7%D8%B1+%D8%A7%D9%84%D8%AE%D9%8A%D8%B1%D9%8A%D8%A9+%D8%A7%D9%84%D9%82%D9%84%D9%8A%D9%88%D8%A8%D9%8A%D8%A9+%D9%85%D8%B5%D8%B1&t=&z=14&ie=UTF8&iwloc=&output=embed';

export const DEFAULT_GOOGLE_MAPS_URL = 'https://maps.app.goo.gl/R8rNN6XkMetd213FA?g_st=ic';

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function toIsoDateOnly(raw?: string): string | undefined {
  if (!raw) return undefined;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return undefined;
  return new Date(ms).toISOString().slice(0, 10);
}

function isSafePublicId(id: string): boolean {
  const clean = id.trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  if (lower.includes('admin') || lower.includes('login') || lower.includes('private')) {
    return false;
  }
  return true;
}

export interface BuildSitemapOptions {
  categories: Category[];
  products: Product[];
  siteUrl?: string;
  nowIso?: string;
}

interface SitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: string;
}

export function buildSitemapXml({
  categories,
  products,
  siteUrl = SITE_BASE_URL,
  nowIso,
}: BuildSitemapOptions): string {
  const base = siteUrl.replace(/\/+$/, '');
  const fallbackDate = toIsoDateOnly(nowIso);
  const seen = new Set<string>();
  const entries: SitemapEntry[] = [];

  const pushEntry = (entry: SitemapEntry) => {
    if (seen.has(entry.loc)) return;
    seen.add(entry.loc);
    entries.push(entry);
  };

  // Homepage
  pushEntry({
    loc: `${base}/`,
    lastmod: fallbackDate,
    changefreq: 'daily',
    priority: '1.0',
  });

  // Confirmed public static pages
  pushEntry({
    loc: `${base}/?page=about`,
    lastmod: fallbackDate,
    changefreq: 'monthly',
    priority: '0.6',
  });
  pushEntry({
    loc: `${base}/?page=contact`,
    lastmod: fallbackDate,
    changefreq: 'monthly',
    priority: '0.6',
  });

  // Published categories
  const publishedCategories = [...categories]
    .filter((c) => Boolean(c && isSafePublicId(c.id)))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  for (const cat of publishedCategories) {
    pushEntry({
      loc: `${base}/?category=${encodeURIComponent(cat.id.trim())}`,
      lastmod: fallbackDate,
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  // Published & available products only (exclude unpublished, needs_review, out-of-stock, admin/private)
  const publishedCategoryIds = new Set(publishedCategories.map((c) => c.id));
  const publishedProducts = [...products]
    .filter((p) => {
      if (!p || !isSafePublicId(p.id)) return false;
      if (!isProductPublishedToStorefront(p)) return false;
      if (p.availability === 'غير متوفر') return false;
      if (publishedCategoryIds.size > 0 && p.categoryId && !publishedCategoryIds.has(p.categoryId)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const prod of publishedProducts) {
    pushEntry({
      loc: `${base}/?product=${encodeURIComponent(prod.id.trim())}`,
      lastmod: toIsoDateOnly(prod.createdAt) ?? fallbackDate,
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  const body = entries
    .map((e) => {
      const lastmodTag = e.lastmod ? `\n    <lastmod>${escapeXml(e.lastmod)}</lastmod>` : '';
      return `  <url>\n    <loc>${escapeXml(e.loc)}</loc>${lastmodTag}\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function buildDynamicCanonicalUrl(params: {
  siteUrl?: string;
  productId?: string;
  categoryId?: string;
  page?: 'about' | 'contact' | null;
}): string {
  const base = (params.siteUrl ?? SITE_BASE_URL).replace(/\/+$/, '');
  if (params.productId) {
    return `${base}/?product=${encodeURIComponent(params.productId)}`;
  }
  if (params.categoryId && params.categoryId !== 'all') {
    return `${base}/?category=${encodeURIComponent(params.categoryId)}`;
  }
  if (params.page === 'about' || params.page === 'contact') {
    return `${base}/?page=${params.page}`;
  }
  return `${base}/`;
}
