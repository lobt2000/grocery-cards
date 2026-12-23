import { fetchWithTimeout } from '../util/fetchTimeout';
import { collectProductKeys, extractPriceCents } from '../util/match';
import { expandSearchQueries, scoreProductRelevance, stemUk } from '../util/productRelevance';
import { catalogHitAcceptable, exclusiveStoreForName } from '../util/storeBrands';
import { parsePackInfo, toPricePer100gCents, toPricePerKgCents } from '../util/units';

const ZAKAZ_API = 'https://api.zakaz.atbmarket.com/api/v3';
const DEFAULT_TESTZONE_TOKEN = 'VF63PZSVqnKypU';
/** Default ATB shop.id for catalog (multisearch location). Override later via settings if needed. */
const DEFAULT_SHOP_ID = '1679';

export type AtbCatalogHit = {
  name: string;
  brand: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  productKeys: string[];
  onSale: boolean;
  imageUrl: string | null;
  byWeight: boolean;
  unitLabel: string;
  pricePerKgCents: number | null;
  oldPricePerKgCents: number | null;
  pricedPer100g: boolean;
  shelfPer100gCents: number | null;
};

type AtbCategory = {
  id: number;
  name: string;
  subs: { id: number; name: string }[];
};

let categoryTree: AtbCategory[] | null = null;
let categoryTreeAt = 0;
const categoryProductsCache = new Map<number, { at: number; products: Record<string, unknown>[] }>();
const CATEGORY_TTL_MS = 30 * 60_000;
const TREE_TTL_MS = 6 * 60 * 60_000;

function zakazHeaders(shopId = DEFAULT_SHOP_ID): Record<string, string> {
  return {
    Accept: 'application/json',
    testzonetoken: DEFAULT_TESTZONE_TOKEN,
    'Shop-ID': shopId,
    'User-Agent': 'okhttp/4.12.0',
  };
}

function pickImage(o: Record<string, unknown>): string | null {
  for (const key of ['imageUrl', 'picture', 'image', 'img', 'thumbnail', 'photo']) {
    const v = o[key];
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  return null;
}

function isByWeight(o: Record<string, unknown>): boolean {
  const qtyType = String(o.quantityType ?? o.unit ?? '').toLowerCase();
  if (qtyType.includes('кг') || qtyType === 'kg' || qtyType.includes('ваг')) return true;
  const params = o.params_data;
  if (params && typeof params === 'object') {
    const v = (params as Record<string, unknown>)['Ваговий'] ?? (params as Record<string, unknown>).weighted;
    if (v === true || v === 'Так' || v === 'так' || v === 'Yes') return true;
    if (v === false || v === 'Ні' || v === 'ні' || v === 'No') return false;
  }
  return false;
}

function productToHit(o: Record<string, unknown>): AtbCatalogHit | null {
  const name = String(o.title ?? o.name ?? '').trim();
  if (!name) return null;
  const brand = typeof o.brand === 'string' && o.brand.trim() ? o.brand.trim() : null;
  const priceCents = extractPriceCents({
    price: o.newPrice ?? o.price ?? o.cardPrice,
    newPrice: o.newPrice,
  });
  const oldRaw = o.oldPrice ?? o.oldprice ?? o.old_price;
  const oldPriceCents = extractPriceCents({ price: oldRaw });
  const byWeight = isByWeight(o);
  const pack = parsePackInfo(name, { byWeightHint: byWeight, store: 'atb' });
  const keys = collectProductKeys(o);
  if (o.productCode != null) keys.push(String(o.productCode));
  if (o.id != null) keys.push(String(o.id));
  return {
    name,
    brand,
    priceCents,
    oldPriceCents,
    productKeys: [...new Set(keys.filter(Boolean))],
    onSale: oldPriceCents != null && priceCents != null && priceCents < oldPriceCents,
    imageUrl: pickImage(o),
    byWeight,
    unitLabel: pack.labelUk,
    pricePerKgCents: toPricePerKgCents(priceCents, pack),
    oldPricePerKgCents: toPricePerKgCents(oldPriceCents, pack),
    pricedPer100g: pack.unit === 'per_100g',
    shelfPer100gCents: toPricePer100gCents(priceCents, pack),
  };
}

async function fetchJson(url: string, shopId = DEFAULT_SHOP_ID): Promise<unknown> {
  const res = await fetchWithTimeout(
    url,
    { method: 'GET', headers: zakazHeaders(shopId) },
    12_000,
  );
  const text = await res.text();
  if (!res.ok) {
    const cf = /just a moment|cloudflare|cf-mitigated/i.test(text) || res.headers.get('cf-mitigated');
    throw new Error(cf ? `ATB zakaz Cloudflare ${res.status}` : `ATB zakaz ${res.status}: ${text.slice(0, 120)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`ATB zakaz non-JSON (${text.slice(0, 80)})`);
  }
}

async function loadCategoryTree(shopId = DEFAULT_SHOP_ID): Promise<AtbCategory[]> {
  const now = Date.now();
  if (categoryTree && now - categoryTreeAt < TREE_TTL_MS) return categoryTree;
  const data = await fetchJson(`${ZAKAZ_API}/catalog/list`, shopId);
  if (!Array.isArray(data)) throw new Error('ATB catalog/list unexpected shape');
  const tree: AtbCategory[] = [];
  for (const row of data) {
    if (!row || typeof row !== 'object') continue;
    const o = row as Record<string, unknown>;
    const id = Number(o.id);
    const name = String(o.name ?? '').trim();
    if (!Number.isFinite(id) || !name) continue;
    const subs: { id: number; name: string }[] = [];
    const rawSubs = Array.isArray(o.subcategories) ? o.subcategories : [];
    for (const s of rawSubs) {
      if (!s || typeof s !== 'object') continue;
      const so = s as Record<string, unknown>;
      const sid = Number(so.id);
      const sname = String(so.name ?? '').trim();
      if (Number.isFinite(sid) && sname) subs.push({ id: sid, name: sname });
    }
    tree.push({ id, name, subs });
  }
  categoryTree = tree;
  categoryTreeAt = now;
  return tree;
}

async function loadCategoryProducts(categoryId: number, shopId = DEFAULT_SHOP_ID): Promise<Record<string, unknown>[]> {
  const now = Date.now();
  const cached = categoryProductsCache.get(categoryId);
  if (cached && now - cached.at < CATEGORY_TTL_MS) return cached.products;
  const data = await fetchJson(`${ZAKAZ_API}/catalog/${categoryId}`, shopId);
  const products =
    data && typeof data === 'object' && Array.isArray((data as { products?: unknown }).products)
      ? ((data as { products: unknown[] }).products.filter((p) => p && typeof p === 'object') as Record<
          string,
          unknown
        >[])
      : [];
  categoryProductsCache.set(categoryId, { at: now, products });
  return products;
}

function tokenize(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-яіїєґ0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
}

/** Stem overlap: «овочева»↔«овочі», «куряче»↔«м'ясо» via separate hints. */
function stemOverlaps(a: string, b: string): boolean {
  const sa = stemUk(a);
  const sb = stemUk(b);
  if (sa.length < 3 || sb.length < 3) return false;
  if (sa === sb) return true;
  const n = Math.min(sa.length, sb.length);
  if (n < 4) return false;
  return sa.startsWith(sb.slice(0, n)) || sb.startsWith(sa.slice(0, n)) || sa.startsWith(sb) || sb.startsWith(sa);
}

/**
 * Query words that never appear in ATB category titles (банан ≠ «Фрукти»).
 * Maps receipt stems → category-title needles to boost.
 */
const QUERY_CATEGORY_HINTS: { query: string[]; cats: string[] }[] = [
  {
    query: [
      'банан',
      'яблук',
      'груш',
      'апельсин',
      'мандар',
      'лимон',
      'ківі',
      'виноград',
      'хурм',
      'авокадо',
      'ягод',
      'полуниц',
      'малин',
    ],
    cats: ['фрукт', 'ягод'],
  },
  {
    query: [
      'картопл',
      'моркв',
      'огірок',
      'помідор',
      'томат',
      'цибул',
      'часник',
      'капуст',
      'бур',
      'перець',
      'кабачок',
      'баклажан',
      'буряк',
      'зелен',
    ],
    cats: ['овоч', 'зелен'],
  },
  {
    query: ['куряч', 'курк', 'філе', 'стегн', 'гомілк', 'фарш', 'свинин', 'яловиц', 'індич'],
    cats: ["м'яс", 'мяс', 'напівфаб'],
  },
  {
    query: ['сирок', 'сирков', 'йогурт', 'кефір', 'сметан', 'молоко', 'ряжанк'],
    cats: ['молоч', 'йогурт', 'сирок', 'кисломолоч'],
  },
  {
    query: ['заморож', 'швидкоз', 'пельмен', 'вареник', 'морозив'],
    cats: ['заморож', 'пельмен', 'морозив', 'напівфаб'],
  },
  {
    query: ['ковбас', 'сосис', 'сардель', 'шпик'],
    cats: ['ковбас', 'сосис', 'делікатес'],
  },
  {
    query: ['хліб', 'батон', 'лаваш', 'булоч'],
    cats: ['хліб', 'булоч', 'батон', 'лаваш'],
  },
  {
    query: ['риб', 'лосос', 'скумбр', 'кревет', 'ікр'],
    cats: ['риб', 'морепродукт', 'ікр'],
  },
  {
    query: ['чипс', 'снек', 'сухар'],
    cats: ['снек', 'чипс', 'сухар'],
  },
  {
    query: ['сік', 'нектар', 'вода', 'квас', 'напій'],
    cats: ['напо', 'сік', 'вод', 'квас'],
  },
];

function hintCategoryNeedles(query: string): string[] {
  const q = query.toLowerCase().replace(/ё/g, 'е');
  const out: string[] = [];
  for (const row of QUERY_CATEGORY_HINTS) {
    if (row.query.some((n) => q.includes(n) || tokenize(q).some((t) => stemOverlaps(t, n)))) {
      out.push(...row.cats);
    }
  }
  return [...new Set(out)];
}

function pickCategoryIds(query: string, tree: AtbCategory[]): number[] {
  const tokens = tokenize(query);
  const hints = hintCategoryNeedles(query);
  if (!tokens.length && !hints.length) return [];

  const scored: { id: number; score: number }[] = [];
  for (const cat of tree) {
    for (const sub of cat.subs) {
      const hay = `${cat.name} ${sub.name}`.toLowerCase();
      const hayParts = tokenize(hay);
      let score = 0;
      for (const t of tokens) {
        if (hay.includes(t)) score += t.length >= 5 ? 3 : 2;
        else if (hayParts.some((h) => stemOverlaps(t, h))) score += 2;
      }
      for (const h of hints) {
        if (hay.includes(h)) score += 4;
      }
      // light boost: query relevance helper on subcategory title
      if (tokens.length) {
        score += Math.floor(scoreProductRelevance(query, sub.name).score / 25);
      }
      if (score > 0) scored.push({ id: sub.id, score });
    }
    // parent category match → take a couple of its subs
    const parentHay = cat.name.toLowerCase();
    const parentParts = tokenize(parentHay);
    let parentScore = 0;
    for (const t of tokens) {
      if (parentHay.includes(t) || parentParts.some((h) => stemOverlaps(t, h))) parentScore += 2;
    }
    for (const h of hints) {
      if (parentHay.includes(h)) parentScore += 3;
    }
    if (parentScore > 0) {
      for (const sub of cat.subs.slice(0, 4)) {
        scored.push({ id: sub.id, score: parentScore });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const out: number[] = [];
  const seen = new Set<number>();
  for (const row of scored) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push(row.id);
    if (out.length >= 6) break;
  }
  return out;
}
/**
 * Search ATB via zakaz catalog (multisearch.io is currently 403 even with Chrome TLS).
 * Picks likely subcategories from the query, loads their products, ranks by name relevance.
 */
export async function searchAtbCatalog(query: string, limit = 5): Promise<AtbCatalogHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const tree = await loadCategoryTree();
  let catIds = pickCategoryIds(q, tree);
  if (!catIds.length) {
    // Broader grocery staples when query tokens miss category titles
    const fallbackNames = [
      'фрукти',
      'овочі',
      'молоко',
      "м'ясо",
      'заморожені',
      'бакалія',
      'сир',
      'напої',
      'снеки',
      'ковбаса',
      'хліб',
      'риба',
    ];
    const pooled: number[] = [];
    const seen = new Set<number>();
    for (const name of fallbackNames) {
      for (const id of pickCategoryIds(name, tree)) {
        if (seen.has(id)) continue;
        seen.add(id);
        pooled.push(id);
        if (pooled.length >= 6) break;
      }
      if (pooled.length >= 6) break;
    }
    catIds = pooled;
  }
  if (!catIds.length && tree[0]?.subs[0]) {
    catIds = tree.flatMap((c) => c.subs.slice(0, 1).map((s) => s.id)).slice(0, 4);
  }
  const pooled: AtbCatalogHit[] = [];
  const seen = new Set<string>();
  await Promise.all(
    catIds.map(async (id) => {
      try {
        const products = await loadCategoryProducts(id);
        for (const raw of products) {
          const hit = productToHit(raw);
          if (!hit) continue;
          const key = hit.name.toLowerCase();
          if (seen.has(key)) continue;
          const rel = scoreProductRelevance(q, hit.name).score;
          if (rel < 25) continue;
          seen.add(key);
          pooled.push(hit);
        }
      } catch {
        // one category failure shouldn't kill the search
      }
    }),
  );

  pooled.sort((a, b) => scoreProductRelevance(q, b.name).score - scoreProductRelevance(q, a.name).score);
  return pooled.slice(0, limit);
}

/** Усі прийнятні варіанти АТБ (не лише перший). */
export async function lookupAtbVariants(query: string, limit = 8): Promise<AtbCatalogHit[]> {
  if (exclusiveStoreForName(query) === 'silpo') return [];

  const queries = expandSearchQueries(query);
  const pooled: AtbCatalogHit[] = [];
  const seenRaw = new Set<string>();
  for (const sq of queries.slice(0, 3)) {
    const batch = await searchAtbCatalog(sq, Math.max(limit * 3, 16));
    for (const hit of batch) {
      const key = hit.name.toLowerCase();
      if (seenRaw.has(key)) continue;
      seenRaw.add(key);
      pooled.push(hit);
    }
  }

  const scored: { hit: AtbCatalogHit; score: number }[] = [];
  for (const hit of pooled) {
    if (
      !catalogHitAcceptable({
        queryName: query,
        hitName: hit.name,
        hitBrand: hit.brand,
        targetStore: 'atb',
      })
    ) {
      continue;
    }
    scored.push({
      hit,
      score: scoreProductRelevance(query, hit.name).score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.hit);
}

export async function lookupAtbPrice(query: string): Promise<AtbCatalogHit | null> {
  const hits = await lookupAtbVariants(query, 1);
  return hits[0] ?? null;
}

/** Diagnostics: can the device reach zakaz catalog? */
export async function probeAtbCatalog(): Promise<{ ok: boolean; detail: string }> {
  try {
    const tree = await loadCategoryTree();
    return { ok: tree.length > 0, detail: `catalog/list ok · ${tree.length} categories` };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}
