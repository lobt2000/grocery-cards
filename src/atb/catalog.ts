/**
 * АТБ без логіну, два джерела:
 * 1) multisearch — повнотекстовий пошук, один запит;
 * 2) zakaz (каталог мобільного застосунку) — резерв, коли multisearch відповідає 403:
 *    пошуку там немає, тому вантажимо кілька підкатегорій і фільтруємо самі.
 */
import { fetchWithTimeout } from '../util/fetchTimeout';
import { collectProductKeys, extractPriceCents } from '../util/match';
import { atbProductTags } from '../sync/saleMatches/promos';
import type { AtbAction, PromoTag } from '../sync/saleMatches/types';
import { rememberBrand } from '../util/brandLexicon';
import { parseProductName } from '../util/productName';
import { expandSearchQueries, scoreProductRelevance } from '../util/productRelevance';
import { catalogHitAcceptable, exclusiveStoreForName } from '../util/storeBrands';
import { parsePackInfo, toPricePer100gCents, toPricePerKgCents } from '../util/units';

const SEARCH_URL = 'https://api.multisearch.io/';
const SEARCH_KEY = '63a6d0a760fd2d0562c4061b78e64754';
const SEARCH_SITE_ID = '11280';
const SEARCH_LOCATION = '1075';

const ZAKAZ_API = 'https://api.zakaz.atbmarket.com/api/v3';
/** Public client token of the ATB app (same for every user). */
const ZAKAZ_HEADERS = {
  Accept: 'application/json',
  testzonetoken: 'VF63PZSVqnKypU',
  'Shop-ID': '1679',
  'User-Agent': 'okhttp/4.12.0',
};

/** After multisearch fails, go straight to zakaz for this long. */
const SEARCH_RETRY_MS = 15 * 60_000;
const CATEGORY_TTL_MS = 30 * 60_000;
const TREE_TTL_MS = 6 * 60 * 60_000;
const MAX_CATEGORIES = 4;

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
  /** Код товару АТБ (той самий у multisearch і zakaz). */
  productId: string | null;
  /** Ціна з карткою / лише онлайн (лише в рядках zakaz). */
  promos: PromoTag[];
};

type Row = Record<string, unknown>;

const isRow = (v: unknown): v is Row => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * ATB multisearch інколи віддає `items` як плоский масив товарів,
 * а інколи як масив масивів (сторінки/чанки). Розгортаємо рекурсивно.
 */
function flattenCatalogItems(items: unknown): Row[] {
  const out: Row[] = [];
  const visit = (node: unknown) => {
    if (node == null) return;
    if (Array.isArray(node)) {
      for (const x of node) visit(x);
      return;
    }
    if (!isRow(node)) return;
    const name = node.name ?? node.title;
    if (typeof name === 'string' && name.trim()) {
      out.push(node);
      return;
    }
    if (node.items != null) visit(node.items);
  };
  visit(items);
  return out;
}

function pickImage(o: Row): string | null {
  for (const key of ['imageUrl', 'picture', 'image', 'img', 'thumbnail', 'photo']) {
    const v = o[key];
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v;
  }
  return null;
}

function isByWeight(o: Row): boolean {
  if (String(o.quantityType ?? '').toLowerCase() === 'кг') return true;
  const params = o.params_data;
  if (isRow(params)) {
    const v = params['Ваговий'] ?? params.weighted;
    if (v === true || v === 'Так' || v === 'так' || v === 'Yes') return true;
  }
  return false;
}

/** Product code first: it is the same in both sources, so user verdicts survive a fallback. */
function productKeys(o: Row): string[] {
  const code = String(o.productCode ?? String(o.id ?? '').split('_')[0]).trim();
  const own = typeof o.id === 'string' ? collectProductKeys(o) : collectProductKeys(o, { includeId: false });
  return [...new Set([code, ...own].filter(Boolean))];
}

function toHit(o: Row): AtbCatalogHit | null {
  const name = String(o.title ?? o.name ?? '').trim();
  if (!name) return null;
  const brand = typeof o.brand === 'string' && o.brand.trim() ? o.brand.trim() : null;
  rememberBrand(brand);
  // zakaz: newPrice/oldPrice strings; multisearch: price/oldprice numbers
  const priceCents =
    extractPriceCents({ price: o.newPrice ?? o.price }) ??
    extractPriceCents({ price: o.oldPrice ?? o.oldprice });
  const oldPriceCents = extractPriceCents({ price: o.oldprice ?? o.old_price ?? o.oldPrice });
  const byWeight = isByWeight(o);
  const pack = parsePackInfo(name, { byWeightHint: byWeight, store: 'atb' });
  const keys = productKeys(o);
  return {
    name,
    brand,
    priceCents,
    oldPriceCents,
    productKeys: keys,
    onSale: oldPriceCents != null && priceCents != null && priceCents < oldPriceCents,
    imageUrl: pickImage(o),
    byWeight,
    unitLabel: pack.labelUk,
    pricePerKgCents: toPricePerKgCents(priceCents, pack),
    oldPricePerKgCents: toPricePerKgCents(oldPriceCents, pack),
    pricedPer100g: pack.unit === 'per_100g',
    shelfPer100gCents: toPricePer100gCents(priceCents, pack),
    productId: keys[0] ?? null,
    promos: atbProductTags(o),
  };
}

/**
 * multisearch відповідає 403 на сплеск запитів (≈300 за 2–3 хв з однієї IP), і блок тримається довго.
 * Тому запити йдуть по одному з паузою; результати однаково кешуються на години.
 */
const SEARCH_GAP_MS = 400;
let searchChain: Promise<unknown> = Promise.resolve();

function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = searchChain.then(fn, fn);
  searchChain = run.then(
    () => new Promise((r) => setTimeout(r, SEARCH_GAP_MS)),
    () => new Promise((r) => setTimeout(r, SEARCH_GAP_MS)),
  );
  return run;
}

function searchMultisearch(query: string, limit: number): Promise<AtbCatalogHit[]> {
  return throttled(() => searchMultisearchNow(query, limit));
}

async function searchMultisearchNow(query: string, limit: number): Promise<AtbCatalogHit[]> {
  const url = new URL(SEARCH_URL);
  url.searchParams.set('query', query);
  url.searchParams.set('q', query);
  url.searchParams.set('location', SEARCH_LOCATION);
  url.searchParams.set('p', '1');
  url.searchParams.set('id', SEARCH_SITE_ID);
  url.searchParams.set('lang', 'uk');
  url.searchParams.set('key', SEARCH_KEY);

  const res = await fetchWithTimeout(
    url.toString(),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/plain, */*',
        'User-Agent': 'okhttp/4.9.2',
      },
    },
    10_000,
  );
  if (!res.ok) throw new Error(`ATB catalog search ${res.status}`);
  const data = (await res.json()) as { results?: { item_groups?: unknown[] } };
  const hits: AtbCatalogHit[] = [];
  for (const group of data?.results?.item_groups ?? []) {
    if (!isRow(group)) continue;
    for (const o of flattenCatalogItems(group.items)) {
      const hit = toHit(o);
      if (!hit) continue;
      hits.push(hit);
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

async function zakazJson(path: string): Promise<unknown> {
  const res = await fetchWithTimeout(
    `${ZAKAZ_API}/${path}`,
    { method: 'GET', headers: ZAKAZ_HEADERS },
    12_000,
  );
  if (!res.ok) throw new Error(`ATB zakaz ${res.status}`);
  return res.json();
}

/** Memoised GET: parallel lookups share one request, failures are not cached. */
const zakazCache = new Map<string, { at: number; data: Promise<unknown> }>();

function zakazCached(path: string, ttlMs: number): Promise<unknown> {
  const cached = zakazCache.get(path);
  if (cached && Date.now() - cached.at < ttlMs) return cached.data;
  const data = zakazJson(path);
  zakazCache.set(path, { at: Date.now(), data });
  data.catch(() => zakazCache.delete(path));
  return data;
}

/** Групи акцій АТБ (публічно, без входу): «Суперціна», «−10% з додатком», «з карткою»… */
export async function fetchAtbPromoActionList(): Promise<{ id: number; title: string }[]> {
  const data = await zakazJson('promo/actions');
  if (!Array.isArray(data)) throw new Error('ATB promo/actions unexpected shape');
  return data
    .filter(isRow)
    .map((r) => ({ id: Number(r.id), title: String(r.title ?? '') }))
    .filter((a) => Number.isFinite(a.id));
}

/** Одна група з усіма товарами (`page` ігнорується, `limit` працює) і датою завершення. */
export async function fetchAtbPromoAction(
  id: number,
): Promise<{ action: AtbAction; products: Row[] }> {
  const data = await zakazJson(`promo/actions/${id}?limit=1000`);
  if (!isRow(data)) throw new Error(`ATB promo/actions/${id} unexpected shape`);
  return {
    action: {
      id,
      title: String(data.title ?? ''),
      endDate: typeof data.endDate === 'string' ? data.endDate : null,
      description: typeof data.description === 'string' ? data.description : null,
    },
    products: Array.isArray(data.products) ? data.products.filter(isRow) : [],
  };
}

type Subcategory = { id: number; name: string };

async function loadSubcategories(): Promise<Subcategory[]> {
  const data = await zakazCached('catalog/list', TREE_TTL_MS);
  if (!Array.isArray(data)) throw new Error('ATB catalog/list unexpected shape');
  return data
    .flatMap((c) => (isRow(c) && Array.isArray(c.subcategories) ? c.subcategories : []))
    .filter(isRow)
    .map((s) => ({ id: Number(s.id), name: String(s.name ?? '').toLowerCase() }))
    .filter((s) => Number.isFinite(s.id) && s.name);
}

/** Product type → parts of ATB subcategory titles (банан is never called «банан» there). */
const TYPE_CATEGORIES: Record<string, string[]> = {
  milk: ['молоко'],
  condensed_milk: ['згущене'],
  kefir: ['кисломолочні напої'],
  ryazhanka: ['кисломолочні напої'],
  yogurt: ['йогурти'],
  sour_cream: ['сметана'],
  cottage_cheese: ['сир кисломолочний'],
  curd_bar: ['сирки'],
  dessert: ['молочні десерти', 'бісквіти та десерти'],
  cheese: ['сири тверді', 'сири м'],
  processed_cheese: ['сири плавлені'],
  butter: ['масло і маргарин'],
  oil: ['олія'],
  cream: ['вершки'],
  eggs: ['яйця'],
  beer: ['пиво'],
  water: ['мінеральна і питна вода'],
  juice: ['соки'],
  drink: ['напої'],
  plant_milk: ['молоко', 'напої'],
  puree: ['пюре'],
  baby_food: ['молочні суміші'],
  mix: ['овочі та фрукти свіжозаморожені'],
  porridge: ['каши', 'швидкого приготування'],
  chocolate: ['шоколад'],
  candy: ['цукерки'],
  cookie: ['печиво'],
  chips: ['чипси'],
  snack: ['снеки'],
  salad: ['соління, салати'],
  sausage: ['ковбаса', 'сосиски'],
  bread: ['хліб', 'батон'],
  pasta: ['макаронні'],
  buckwheat: ['крупи'],
  rice: ['крупи'],
  sugar: ['цукор'],
  flour: ['борошно'],
  coffee: ['кава'],
  tea: ['чай'],
  ice_cream: ['морозиво'],
  banana: ['фрукти, ягоди'],
  apple: ['фрукти, ягоди'],
  pear: ['фрукти, ягоди'],
  orange: ['фрукти, ягоди'],
  mandarin: ['фрукти, ягоди'],
  lemon: ['фрукти, ягоди'],
  potato: ['овочі'],
  carrot: ['овочі'],
  cucumber: ['овочі'],
  tomato: ['овочі'],
  onion: ['овочі'],
  garlic: ['овочі'],
  cabbage: ['овочі'],
  fillet: ["м'ясо охолоджене", "м'ясні напівфабрикати"],
  thigh_fillet: ["м'ясо охолоджене", "м'ясні напівфабрикати"],
  mince: ["м'ясні напівфабрикати"],
  drumstick: ["м'ясо охолоджене"],
  thigh: ["м'ясо охолоджене"],
  wing: ["м'ясо охолоджене"],
  quarter: ["м'ясо охолоджене"],
  carcass: ["м'ясо охолоджене"],
};

function pickCategoryIds(query: string, subs: readonly Subcategory[]): number[] {
  const p = parseProductName(query);
  const needles = (p.type && TYPE_CATEGORIES[p.type]) || [];
  const scored = subs.map((s) => {
    const byType = needles.some((n) => s.name.includes(n)) ? 10 : 0;
    const byWord = p.stems.filter((stem) => stem.length >= 4 && s.name.includes(stem)).length;
    return { id: s.id, score: byType + byWord };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CATEGORIES)
    .map((s) => s.id);
}

async function searchZakaz(query: string, limit: number): Promise<AtbCatalogHit[]> {
  const ids = pickCategoryIds(query, await loadSubcategories());
  // No category to browse = this fallback can't answer; throwing keeps it from being cached as a miss.
  if (!ids.length) throw new Error(`ATB fallback: no catalog category for "${query}"`);
  let failure: unknown = null;
  const lists = await Promise.all(
    ids.map(async (id) => {
      try {
        const data = await zakazCached(`catalog/${id}`, CATEGORY_TTL_MS);
        return isRow(data) && Array.isArray(data.products) ? data.products.filter(isRow) : [];
      } catch (e) {
        failure = e;
        return [];
      }
    }),
  );

  const scored: { hit: AtbCatalogHit; score: number }[] = [];
  for (const row of lists.flat()) {
    const hit = toHit(row);
    if (!hit) continue;
    // Лише відбір кандидатів: бренд перевірить lookupAtbVariants (і за потреби візьме замінник)
    const { ok, score } = scoreProductRelevance(query, hit.name, { hitBrand: hit.brand, ignoreBrand: true });
    if (ok) scored.push({ hit, score });
  }
  if (!scored.length && failure) throw failure;
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.hit);
}

let searchDownUntil = 0;

export async function searchAtbCatalog(query: string, limit = 5): Promise<AtbCatalogHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (Date.now() >= searchDownUntil) {
    try {
      return await searchMultisearch(q, limit);
    } catch {
      searchDownUntil = Date.now() + SEARCH_RETRY_MS;
    }
  }
  return searchZakaz(q, limit);
}

/** Усі прийнятні варіанти АТБ (не лише перший). Throws when empty because of a failed request. */
export async function lookupAtbVariants(query: string, limit = 8): Promise<AtbCatalogHit[]> {
  if (exclusiveStoreForName(query) === 'silpo') return [];

  const queries = expandSearchQueries(query, 'atb');
  const pooled: AtbCatalogHit[] = [];
  const seenRaw = new Set<string>();
  let failure: unknown = null;
  for (const sq of queries.slice(0, 4)) {
    let batch: AtbCatalogHit[];
    try {
      batch = await searchAtbCatalog(sq, Math.max(limit * 3, 16));
    } catch (e) {
      failure = e;
      continue;
    }
    for (const hit of batch) {
      const key = hit.name.toLowerCase();
      if (seenRaw.has(key)) continue;
      seenRaw.add(key);
      pooled.push(hit);
    }
    // Progressive: broader query variants only while acceptable hits are scarce.
    const acceptable = pooled.filter((hit) =>
      catalogHitAcceptable({ queryName: query, hitName: hit.name, hitBrand: hit.brand, targetStore: 'atb' }),
    ).length;
    if (acceptable >= Math.min(limit, 3)) break;
  }

  const pass = (ignoreBrand: boolean) => {
    const out: { hit: AtbCatalogHit; score: number }[] = [];
    for (const hit of pooled) {
      const accepted = catalogHitAcceptable({
        queryName: query,
        hitName: hit.name,
        hitBrand: hit.brand,
        targetStore: 'atb',
        ignoreBrand,
      });
      if (!accepted) continue;
      out.push({ hit, score: scoreProductRelevance(query, hit.name, { hitBrand: hit.brand, ignoreBrand }).score });
    }
    return out;
  };
  // Той самий бренд; якщо АТБ його не продає — замінники іншого бренду
  const strict = pass(false);
  const scored = strict.length ? strict : pass(true);
  if (!scored.length && failure) throw failure;
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.hit);
}

export async function lookupAtbPrice(query: string): Promise<AtbCatalogHit | null> {
  const hits = await lookupAtbVariants(query, 1);
  return hits[0] ?? null;
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Diagnostics: which ATB catalog source can the device reach? */
export async function probeAtbCatalog(): Promise<{ ok: boolean; detail: string }> {
  let searchError: string;
  try {
    const hits = await searchMultisearch('молоко', 3);
    if (hits.length) {
      searchDownUntil = 0;
      return { ok: true, detail: `multisearch ok · ${hits.length} hits` };
    }
    searchError = 'no hits';
  } catch (e) {
    searchError = reason(e);
  }
  try {
    const subs = await loadSubcategories();
    return {
      ok: subs.length > 0,
      detail: `zakaz ok · ${subs.length} categories · multisearch: ${searchError}`,
    };
  } catch (e) {
    return { ok: false, detail: `multisearch: ${searchError} · zakaz: ${reason(e)}` };
  }
}
