import { Product } from '../types/taba';

export type OutOfStockPreference = 'contact' | 'substitute' | 'cancel_item';

export const OUT_OF_STOCK_OPTIONS: ReadonlyArray<{
  id: OutOfStockPreference;
  label: string;
  noteText: string;
}> = [
  {
    id: 'contact',
    label: 'تواصل معي أولًا',
    noteText: 'لو صنف خلصان: تواصل معي قبل التجهيز',
  },
  {
    id: 'substitute',
    label: 'هات البديل المناسب',
    noteText: 'لو صنف خلصان: اختر البديل المناسب بنفس الجودة',
  },
  {
    id: 'cancel_item',
    label: 'الغي الصنف فقط',
    noteText: 'لو صنف خلصان: الغي الصنف فقط وأكمل باقي الطلب',
  },
];

/**
 * Safely embeds the customer's out-of-stock preference into the existing order `notes` field
 * so no Firestore schema or security rule change is required.
 */
export function appendOutOfStockPreferenceNote(
  rawNotes: string,
  preference: OutOfStockPreference,
  maxLength = 600
): string {
  const cleanNotes = (rawNotes ?? '').trim();
  const chosen = OUT_OF_STOCK_OPTIONS.find((opt) => opt.id === preference);
  if (!chosen) return cleanNotes.slice(0, maxLength);
  if (cleanNotes.includes('لو صنف خلصان:')) return cleanNotes.slice(0, maxLength);
  const suffix = `[${chosen.noteText}]`;
  if (!cleanNotes) return suffix.slice(0, maxLength);
  const available = Math.max(0, maxLength - suffix.length - 3);
  return `${cleanNotes.slice(0, available).trim()} — ${suffix}`;
}

/**
 * Normalizes Arabic and English text for typo-tolerant Egyptian retail search:
 * strips tashkeel/tatweel, unifies alef/taa marbuta/yaa, and collapses stretched letters.
 */
export function normalizeArabicSearch(raw: string): string {
  return (raw ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ؤ]/g, 'و')
    .replace(/[ئ]/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/(.)\1{2,}/gu, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Bidirectional Egyptian colloquial & misspelling synonym groups for detergents, paper goods,
 * and household essentials at معرض طابا.
 */
const RAW_SYNONYM_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['برسيل', 'برسل', 'بيرسيل', 'persil'],
  ['اريال', 'اريل', 'ايريال', 'ariel'],
  ['تايد', 'تيد', 'tide'],
  ['اوكسي', 'اوكس', 'oxy', 'ox'],
  ['جيل', 'جل', 'سائل', 'ليكويد', 'gel', 'liquid'],
  ['مسحوق', 'بودرة', 'بودر', 'غسيل', 'اوتوماتيك', 'اتوماتيك', 'عادي'],
  ['بريل', 'بريال', 'بيريل', 'pril', 'صبون مواعين', 'صابون مواعين'],
  ['فيري', 'فير', 'فري', 'fairy'],
  ['مواعين', 'اطباق', 'صحون', 'غسيل صحون', 'جلي'],
  ['كلوركس', 'كلوريكس', 'كلور', 'مبيض', 'clorox'],
  ['ديتول', 'مطهر', 'معقم', 'dettol'],
  ['داوني', 'داون', 'معطر ملابس', 'منعم', 'كمفورت', 'downy', 'comfort'],
  ['مناديل', 'منديل', 'كلينكس', 'فاين', 'زينه', 'سحب', 'علب مناديل', 'تواليت', 'رول', 'ورق مطبخ', 'تنشيف', 'tissues', 'fine'],
  ['حفاضات', 'بامبرز', 'بيبي', 'مولفيكس', 'pampers', 'molfix'],
  ['صابون', 'سافون', 'هاند ووش', 'غسول ايدين', 'soap'],
  ['شامبو', 'بلسم', 'حمام كريم', 'shampoo'],
  ['شاور', 'جل استحمام', 'استحمام', 'shower'],
  ['اسفنج', 'سفنجة', 'سفنجه', 'ليفة', 'ليفه', 'سلك', 'سلك مواعين'],
  ['اكياس', 'كيس', 'شنط', 'زبالة', 'زباله', 'قمامة', 'قمامه', 'باسكت'],
  ['فويل', 'قصدير', 'الومنيوم', 'ورق زبدة', 'سترتش', 'كلينج', 'foil'],
  ['مقشة', 'مقشه', 'مكنسة', 'مكنسه', 'مساحة', 'مساحه', 'جردل', 'موب', 'شرشوبة', 'شرشوبه', 'فوطة', 'فوطه'],
  ['زجاج', 'ملمع', 'معطر جو', 'ايرويك', 'جليد', 'فواحة', 'فواحه'],
  ['مبيد', 'حشرات', 'ناموس', 'صراصير', 'ريد', 'بف باف', 'raid'],
  ['حافظات', 'علب ثلاجة', 'علب تلاجه', 'بلاستيك', 'تخزين'],
  ['كوبايات', 'اكواب', 'اطباق فوم', 'بلاستيكات', 'معالق', 'شوك', 'شفاطات'],
];

const SYNONYM_GROUP_MAP = new Map<string, string[]>();
for (const group of RAW_SYNONYM_GROUPS) {
  const normalizedGroup = Array.from(new Set(group.map((g) => normalizeArabicSearch(g)).filter(Boolean)));
  for (const term of normalizedGroup) {
    const existing = SYNONYM_GROUP_MAP.get(term) ?? [];
    SYNONYM_GROUP_MAP.set(term, Array.from(new Set([...existing, ...normalizedGroup])));
  }
}

function expandSearchToken(token: string): string[] {
  const norm = normalizeArabicSearch(token);
  if (!norm) return [];
  const results = new Set<string>([norm]);
  const direct = SYNONYM_GROUP_MAP.get(norm);
  if (direct) {
    for (const s of direct) results.add(s);
  }
  // Light Arabic definite-article ("ال") stripping for natural phrasing like "الكلور" / "المناديل"
  if (norm.startsWith('ال') && norm.length > 4) {
    const stripped = norm.slice(2);
    results.add(stripped);
    const viaStripped = SYNONYM_GROUP_MAP.get(stripped);
    if (viaStripped) {
      for (const s of viaStripped) results.add(s);
    }
  }
  // Prefix/stem fuzzy check for common 1-char spelling differences on tokens >= 4 chars
  if (norm.length >= 4) {
    for (const [key, group] of SYNONYM_GROUP_MAP.entries()) {
      if (key.length >= 4 && editDistanceAtMostOne(norm, key)) {
        results.add(key);
        for (const s of group) results.add(s);
      }
    }
  }
  return Array.from(results);
}

/**
 * Returns true if two strings differ by at most 1 single-character edit
 * (insert, delete, or substitution) — fast O(n) check for Arabic typos like "برسل"/"برسيل".
 */
export function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  const lenDiff = Math.abs(a.length - b.length);
  if (lenDiff > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) {
      i += 1;
    } else if (b.length > a.length) {
      j += 1;
    } else {
      i += 1;
      j += 1;
    }
  }
  if (i < a.length || j < b.length) edits += 1;
  return edits <= 1;
}

export function isShortPrefixQuery(normQuery: string): boolean {
  return normQuery.length > 0 && normQuery.length <= 2 && !normQuery.includes(' ');
}

export function scoreCategorySearch(categoryName: string, rawQuery: string): number {
  const normQuery = normalizeArabicSearch(rawQuery);
  if (!normQuery) return 1;
  const normCat = normalizeArabicSearch(categoryName);
  if (!normCat) return 0;

  if (isShortPrefixQuery(normQuery)) {
    return normCat.startsWith(normQuery) ? 120 : 0;
  }

  if (normCat.startsWith(normQuery)) return 120;
  const words = normCat.split(' ').filter(Boolean);
  if (words.some((w) => w.startsWith(normQuery))) return 105;
  if (normCat.includes(normQuery)) return 90;
  return 0;
}

export function scoreSmartProductSearch(
  product: Pick<Product, 'name' | 'shortDescription' | 'details' | 'unitOrSize'>,
  rawQuery: string,
  categoryName = ''
): number {
  const normQuery = normalizeArabicSearch(rawQuery);
  if (!normQuery) return 1;

  const normName = normalizeArabicSearch(product.name);
  const normCat = normalizeArabicSearch(categoryName);
  const normRest = normalizeArabicSearch(
    `${product.shortDescription ?? ''} ${product.details ?? ''} ${product.unitOrSize ?? ''}`
  );

  // Strict starts-with matching for 1–2 char prefix queries (e.g. "ا" -> starts with أ/إ/آ/ا, "او" -> starts with أو/او)
  if (isShortPrefixQuery(normQuery)) {
    return normName.startsWith(normQuery) ? 120 : 0;
  }

  const haystack = `${normName} ${normCat} ${normRest}`.trim();
  const nameWords = normName.split(' ').filter(Boolean);
  const hayWords = haystack.split(' ').filter(Boolean);

  // Prefix & exact matches rank highest
  if (normName.startsWith(normQuery)) return 120;
  if (nameWords.some((w) => w.startsWith(normQuery))) return 110;
  if (normName.includes(normQuery)) return 100;
  if (haystack.includes(normQuery)) return 80;

  // Check whole-phrase colloquial synonym (e.g. "صبون مواعين" -> "بريل")
  const wholeGroup = SYNONYM_GROUP_MAP.get(normQuery);
  if (wholeGroup && wholeGroup.some((syn) => haystack.includes(syn))) {
    return 65;
  }

  const tokens = normQuery.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return haystack.includes(normQuery) ? 50 : 0;

  let matchedCount = 0;
  let totalScore = 0;

  for (const token of tokens) {
    const candidates = expandSearchToken(token);
    if (normName.includes(token)) {
      matchedCount += 1;
      totalScore += 30;
    } else if (candidates.some((c) => normName.includes(c))) {
      matchedCount += 1;
      totalScore += 22;
    } else if (candidates.some((c) => haystack.includes(c))) {
      matchedCount += 1;
      totalScore += 15;
    } else if (
      token.length >= 4 &&
      hayWords.some((hw) => hw.length >= 4 && editDistanceAtMostOne(token, hw))
    ) {
      matchedCount += 1;
      totalScore += 12;
    }
  }

  // Require all tokens to match for tight precision when query has <= 2 tokens;
  // for longer natural phrases ("مناديل سحب فاين 550") allow majority match.
  const required = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.65);
  return matchedCount >= required ? totalScore : 0;
}

/**
 * Finds available alternative products for a customer query when exact search yields no matches
 * (or when showing smart substitutes). Prioritizes available items matching any query token/synonym.
 */
export function getSmartAlternatives(
  rawQuery: string,
  allVisibleProducts: Product[],
  categoryNameById: Map<string, string>,
  limit = 4
): Product[] {
  const available = allVisibleProducts.filter(
    (p) => p.isVisible && p.availability !== 'غير متوفر'
  );
  if (available.length === 0) return [];

  const normQuery = normalizeArabicSearch(rawQuery);
  if (!normQuery) {
    return [...available].sort((a, b) => b.requestCount - a.requestCount).slice(0, limit);
  }

  const tokens = normQuery.split(' ').filter((t) => t.length >= 2);
  const expanded = new Set<string>();
  for (const t of tokens) {
    for (const c of expandSearchToken(t)) expanded.add(c);
  }

  const scored = available
    .map((p) => {
      const catName = categoryNameById.get(p.categoryId) ?? '';
      const hay = normalizeArabicSearch(`${p.name} ${catName} ${p.shortDescription ?? ''}`);
      const hayWords = hay.split(' ').filter(Boolean);
      let score = 0;

      for (const term of expanded) {
        if (hay.includes(term)) {
          score += term.length >= 4 ? 14 : 8;
        } else if (
          term.length >= 4 &&
          hayWords.some((hw) => hw.length >= 4 && editDistanceAtMostOne(term, hw))
        ) {
          score += 6;
        }
      }

      // Light tie-breaker by popularity so helpful stocked essentials surface cleanly
      if (score > 0) score += Math.min(4, Math.floor((p.requestCount ?? 0) / 5));
      return { product: p, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    return scored.slice(0, limit).map((s) => s.product);
  }

  // Fallback to top popular available items so the customer always sees useful options
  return [...available]
    .sort((a, b) => (b.requestCount ?? 0) - (a.requestCount ?? 0))
    .slice(0, limit);
}
