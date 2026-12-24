/** Картинки товарів: з результатів каталогів (безкоштовно) і ліниво для «Мої». */
import { lookupAtbVariants } from '../atb/catalog';
import { getDb, withWriteLock } from '../db/database';
import { saveItemImages } from '../db/itemImages';
import { lookupSilpoVariantsBatch, silpoLookupKey } from '../silpo/catalog';
import { mapLimit } from '../util/mapLimit';
import { lookupQueryForStore } from '../util/storeBrands';
import type { CatalogResults } from './saleMatches/catalogProbe';
import { buildLinkIndex } from './saleMatches/links';
import { rankHits } from './saleMatches/rank';
import type { CatalogHit, MatchItem, SaleMatch } from './saleMatches/types';

export type ItemImageRow = { normName: string; url: string | null };

type Pic = { url: string | null | undefined; substitute?: boolean };

/** Перша картинка точного товару; товар іншої марки — лише якщо точного нема ніде. */
export function preferExact(pics: readonly Pic[]): string | null {
  return pics.find((p) => p.url && !p.substitute)?.url ?? pics.find((p) => p.url)?.url ?? null;
}

const hitPics = (hits: readonly CatalogHit[]) =>
  hits.map((h) => ({ url: h.imageUrl, substitute: h.substitute }));

/** Точний товар Сільпо, точний АТБ; товар іншої марки — лише якщо точного нема ніде. */
export function pickItemImage(silpo: readonly CatalogHit[], atb: readonly CatalogHit[]): string | null {
  return preferExact([...hitPics(silpo), ...hitPics(atb)]);
}

/** Картинка рядка акції: точний товар Сільпо, потім АТБ, інакше іншої марки. */
export function matchImage(m: SaleMatch): string | null {
  return preferExact([
    { url: m.silpoImageUrl, substitute: m.silpoSubstitute },
    { url: m.atbImageUrl, substitute: m.atbSubstitute },
  ]);
}

/** На товар: точний товар (Сільпо, потім АТБ), інакше іншої марки, інакше з рядка акції. */
export function imagesFromCatalog(
  catalog: CatalogResults,
  matches: readonly SaleMatch[] = [],
): { normName: string; url: string }[] {
  const out = new Map<string, string>();
  const names = new Set([...catalog.silpo.keys(), ...catalog.atb.keys()]);
  for (const normName of names) {
    const url = pickItemImage(catalog.silpo.get(normName) ?? [], catalog.atb.get(normName) ?? []);
    if (url) out.set(normName, url);
  }
  for (const m of matches) {
    const url = matchImage(m);
    if (m.itemNorm && url && !out.has(m.itemNorm)) out.set(m.itemNorm, url);
  }
  return [...out].map(([normName, url]) => ({ normName, url }));
}

/**
 * Черга пошуку картинок: видимі рядки — наперед; ті, що прийшли з прокрутки (`fromView`) і вже
 * не видимі, викидаються (повернуться в чергу, коли знову з'являться).
 */
export function prioritizeQueue<T extends { norm_name: string }>(
  queue: readonly T[],
  visible: ReadonlySet<string>,
  fromView: ReadonlySet<string>,
): { queue: T[]; dropped: string[] } {
  const front: T[] = [];
  const rest: T[] = [];
  const dropped: string[] = [];
  for (const item of queue) {
    if (visible.has(item.norm_name)) front.push(item);
    else if (fromView.has(item.norm_name)) dropped.push(item.norm_name);
    else rest.push(item);
  }
  return { queue: [...front, ...rest], dropped };
}

/** Фон «Мої»: наступні `n` назв за порядком списку, крім уже прочитаних чи поставлених у чергу. */
export function takeBacklog<T extends { norm_name: string }>(
  backlog: readonly T[],
  known: ReadonlySet<string>,
  n: number,
): { take: T[]; rest: T[] } {
  const take: T[] = [];
  let i = 0;
  for (; i < backlog.length && take.length < n; i++) {
    if (!known.has(backlog[i].norm_name)) take.push(backlog[i]);
  }
  return { take, rest: backlog.slice(i) };
}

/** Зберігає картинки; ніколи не кидає (це лише прикраса). */
export async function recordItemImages(rows: ItemImageRow[]): Promise<void> {
  if (!rows.length) return;
  try {
    const db = await getDb();
    await withWriteLock(() => saveItemImages(db, rows, new Date()));
  } catch {
    // next lookup tries again
  }
}

/**
 * Сільпо (назва + штрихкод), потім АТБ для решти. `url: null` — обидві мережі чисто не знайшли;
 * товар, пошук якого впав у потрібній мережі, відсутній у результаті (спробуємо пізніше).
 */
export async function lookupItemImages(items: MatchItem[]): Promise<ItemImageRow[]> {
  if (!items.length) return [];
  const links = buildLinkIndex([]);
  const ranked = (item: MatchItem, hits: readonly Omit<CatalogHit, 'store'>[], store: CatalogHit['store']) =>
    rankHits(item, hits.map((h) => ({ ...h, store })), links);

  const lookups = items.map((item) => ({
    query: lookupQueryForStore(item.display_name, 'silpo').query,
    barcode: item.product_key,
  }));
  let silpo: Awaited<ReturnType<typeof lookupSilpoVariantsBatch>>;
  try {
    silpo = await lookupSilpoVariantsBatch(lookups, 6);
  } catch {
    silpo = new Map();
  }

  const out: ItemImageRow[] = [];
  const rest: { item: MatchItem; silpoHits: CatalogHit[] | null }[] = [];
  items.forEach((item, i) => {
    const hits = silpo.get(silpoLookupKey(lookups[i]));
    const silpoHits = hits ? ranked(item, hits, 'silpo') : null;
    const exact = silpoHits?.find((h) => h.imageUrl && !h.substitute)?.imageUrl ?? null;
    // Only an exact Silpo product settles it; otherwise ATB may have the item itself
    if (exact) out.push({ normName: item.norm_name, url: exact });
    else rest.push({ item, silpoHits });
  });

  await mapLimit(rest, 3, async ({ item, silpoHits }) => {
    let atbHits: CatalogHit[] | null = null;
    try {
      const hits = await lookupAtbVariants(lookupQueryForStore(item.display_name, 'atb').query, 6);
      atbHits = ranked(item, hits, 'atb');
    } catch {
      // ATB failed: a Silpo lookalike still beats nothing; otherwise retried later
    }
    const url = pickItemImage(silpoHits ?? [], atbHits ?? []);
    if (url) out.push({ normName: item.norm_name, url });
    else if (silpoHits && atbHits) out.push({ normName: item.norm_name, url: null });
  });
  return out;
}
