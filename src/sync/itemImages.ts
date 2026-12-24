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

export function firstImage(ranked: readonly CatalogHit[]): string | null {
  return ranked.find((h) => h.imageUrl)?.imageUrl ?? null;
}

/** На товар: перша картинка з Сільпо, інакше з АТБ, інакше з рядка акції. */
export function imagesFromCatalog(
  catalog: CatalogResults,
  matches: readonly SaleMatch[] = [],
): { normName: string; url: string }[] {
  const out = new Map<string, string>();
  for (const store of ['silpo', 'atb'] as const) {
    for (const [normName, ranked] of catalog[store]) {
      if (out.has(normName)) continue;
      const url = firstImage(ranked);
      if (url) out.set(normName, url);
    }
  }
  for (const m of matches) {
    const url = m.silpoImageUrl ?? m.atbImageUrl;
    if (m.itemNorm && url && !out.has(m.itemNorm)) out.set(m.itemNorm, url);
  }
  return [...out].map(([normName, url]) => ({ normName, url }));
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
    firstImage(rankHits(item, hits.map((h) => ({ ...h, store })), links));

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
  const rest: { item: MatchItem; silpoFailed: boolean }[] = [];
  items.forEach((item, i) => {
    const hits = silpo.get(silpoLookupKey(lookups[i]));
    const url = hits ? ranked(item, hits, 'silpo') : null;
    if (url) out.push({ normName: item.norm_name, url });
    else rest.push({ item, silpoFailed: !hits });
  });

  await mapLimit(rest, 3, async ({ item, silpoFailed }) => {
    try {
      const hits = await lookupAtbVariants(lookupQueryForStore(item.display_name, 'atb').query, 6);
      const url = ranked(item, hits, 'atb');
      if (url) out.push({ normName: item.norm_name, url });
      else if (!silpoFailed) out.push({ normName: item.norm_name, url: null });
    } catch {
      // omitted: retried later
    }
  });
  return out;
}
