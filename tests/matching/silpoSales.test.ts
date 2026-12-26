import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepFailedStoreSales } from '../../src/components/proposals/logic';
import { searchSilpoEcom } from '../../src/silpo/catalog';
import { itemsToProbe, probeCatalogs } from '../../src/sync/saleMatches/catalogProbe';
import { buildLinkIndex } from '../../src/sync/saleMatches/links';
import { bestHit, rankHits } from '../../src/sync/saleMatches/rank';
import type { MatchItem, SaleMatch } from '../../src/sync/saleMatches/types';
import { scoreProductRelevance } from '../../src/util/productRelevance';

async function withFetch<T>(fake: (url: URL) => Response, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => fake(new URL(String(input)));
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

const item = (name: string): MatchItem => ({
  norm_name: name.toLowerCase(),
  display_name: name,
  product_key: null,
  buy_count: 3,
  receipt_count: 3,
  last_price_cents: null,
  silpo_count: 3,
  atb_count: 0,
}) as MatchItem;

// Live Silpo answer, 2026-12-26: three dishes come first, the plain fillet is ~30th of 167.
test('silpo: plain «Куряче філе» deep in the results beats fillet dishes', async () => {
  const row = (title: string, price: number, oldPrice: number) => ({
    title, price, oldPrice, ratio: 'кг', displayRatio: '100г', brandTitle: 'Без ТМ',
  });
  const items = [
    row('Куряче філе по-французьки', 611.15, 719),
    row('Філе куряче «Епікур» охолоджене, малий лоток', 268.83, 309),
    row('Куряче філе з вершковим сиром та зеленню в беконі', 303.28, 383.9),
    ...Array.from({ length: 26 }, (_, i) => row(`Індиче філе охолоджене ${i}`, 329, 349)),
    row('Куряче філе', 189, 229),
  ];
  const hits = await withFetch(
    (url) => new Response(JSON.stringify({ items: items.slice(0, Number(url.searchParams.get('limit'))) })),
    () => searchSilpoEcom('Філе куряче', 6),
  );
  const ranked = rankHits(item('Філе куряче'), hits.map((h) => ({ ...h, store: 'silpo' as const })), buildLinkIndex([]));
  assert.equal(bestHit(ranked, 'Філе куряче')?.name, 'Куряче філе');
});

test('every candidate is looked up, not only «Часто»; no duplicates', () => {
  const all = Array.from({ length: 100 }, (_, i) => item(`Товар ${i}`));
  const starred = item('Рідкісний товар');
  const probed = itemsToProbe(all, [...all.slice(0, 40), starred]);
  assert.equal(probed.length, 101);
  assert.ok(probed.includes(starred) && probed.includes(all[99]));
});

test('unreachable catalogs are reported as failed; an empty answer is not a failure', async () => {
  const items = [item('Філе куряче'), item('Банан')];
  const down = await withFetch(
    () => new Response('', { status: 500 }),
    () => probeCatalogs(items, buildLinkIndex([])),
  );
  assert.deepEqual([...down.failedStores].sort(), ['atb', 'silpo']);
  const silpoEmpty = await withFetch(
    () => new Response(JSON.stringify({ items: [] })),
    () => probeCatalogs(items, buildLinkIndex([])),
  );
  assert.ok(!silpoEmpty.failedStores.includes('silpo'));
});

test('sales of a store that failed stay on screen; sales of a working store may end', () => {
  const sale = (itemNorm: string, silpoOnSale: boolean, atbOnSale: boolean) =>
    ({ itemName: itemNorm, itemNorm, silpoOnSale, atbOnSale }) as SaleMatch;
  const prev = [sale('філе', true, false), sale('банан', false, true), sale('сир', true, true)];
  const next = [sale('сир', false, true)];
  assert.deepEqual(
    keepFailedStoreSales(prev, next, ['silpo']).map((m) => [m.itemNorm, m.silpoOnSale]),
    [['сир', true], ['філе', true]],
  );
  assert.equal(keepFailedStoreSales(prev, next, []), next);
});

test('chips and dips are not the fresh product; chips still match chips', () => {
  assert.equal(scoreProductRelevance('Банан', 'Банан чіпси смажені 200г').ok, false);
  assert.equal(scoreProductRelevance('Картопля', 'Картопля Aviko діпи 600г', { hitBrand: 'Aviko' }).ok, false);
  assert.equal(scoreProductRelevance('Чіпси Lays Краб 120г', 'Чіпси картопляні Lays краб 120г', { hitBrand: 'Lays' }).ok, true);
});
