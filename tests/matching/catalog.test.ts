import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HIT_TTL_MS, isCacheFresh, MISS_TTL_MS } from '../../src/db/oftenBuyCache';
import { searchSilpoEcom } from '../../src/silpo/catalog';
import { buildLinkIndex } from '../../src/sync/saleMatches/links';
import { bestHit, rankHits } from '../../src/sync/saleMatches/rank';
import type { CatalogHit } from '../../src/sync/saleMatches/types';
import { extractPriceCents, isPlausibleShelfPriceCents } from '../../src/util/match';
import { expandSearchQueries, scoreProductRelevance } from '../../src/util/productRelevance';
import {
  catalogHitAcceptable,
  lookupQueryForStore,
  stripExclusiveBrand,
} from '../../src/util/storeBrands';

test('price sanity: 0.19 water is not a shelf price', () => {
  assert.equal(extractPriceCents({ displayPrice: 0.19, price: 25.49 }), 2549);
  assert.equal(extractPriceCents({ displayPrice: 24.62 }), 2462);
  assert.equal(isPlausibleShelfPriceCents(19), false);
  assert.equal(isPlausibleShelfPriceCents(300, { lastPriceCents: 2500 }), false);
  assert.equal(isPlausibleShelfPriceCents(2000, { lastPriceCents: 2500 }), true);
  assert.equal(isPlausibleShelfPriceCents(90, { byWeight: true, lastPriceCents: 2500 }), true);
});

test('silpo: "every" special price is not the shelf price', async () => {
  const row = (type: string, promo: number) => ({
    title: 'Вода Моршинська негазована 1,5л',
    price: 25,
    ratio: 'шт',
    specialPrices: [{ type, price: promo }],
  });
  const original = globalThis.fetch;
  const lookup = async (r: unknown) => {
    globalThis.fetch = async () => new Response(JSON.stringify({ items: [r] }));
    return (await searchSilpoEcom('Вода Моршинська негазована 1,5л'))[0];
  };
  try {
    const every = await lookup(row('every', 0.19));
    assert.equal(every.priceCents, 2500);
    assert.equal(every.onSale, true);
    const real = await lookup(row('price', 20));
    assert.deepEqual([real.priceCents, real.oldPriceCents], [2000, 2500]);
    globalThis.fetch = async () => new Response('', { status: 500 });
    await assert.rejects(searchSilpoEcom('Вода Моршинська'));
  } finally {
    globalThis.fetch = original;
  }
});

test('private label: stripped query keeps fat and size, gates still apply', () => {
  const name = 'Молоко «Своя Лінія» 2,5% 900г';
  assert.equal(stripExclusiveBrand(name), 'Молоко 2,5% 900г');
  assert.equal(stripExclusiveBrand('Молоко Преміум'), 'Молоко Преміум');
  assert.deepEqual(lookupQueryForStore(name, 'silpo'), {
    query: 'Молоко 2,5% 900г',
    substitute: true,
  });
  assert.equal(lookupQueryForStore(name, 'atb').substitute, false);

  const accept = (hitName: string, allowSubstitute = true) =>
    catalogHitAcceptable({ queryName: name, hitName, targetStore: 'silpo', allowSubstitute });
  assert.equal(accept('Молоко Яготинське 2,5% 900г'), true);
  assert.equal(accept('Молоко Яготинське 2,5% 900г', false), false);
  assert.equal(accept('Молоко Яготинське 3,2% 900г'), false);
  assert.equal(accept('Кефір Яготинський 2,5% 900г'), false);
  assert.equal(accept('Молоко Розумний вибір 2,5% 900г'), false);
});

test('variant and search queries', () => {
  const receipt = 'Суміш овочева Своя Лінія Гавайська 400г швидкозаморожена';
  const query = stripExclusiveBrand(receipt);
  assert.equal(scoreProductRelevance(query, 'Суміш овочева VICI Гавайська заморожена 400г').ok, true);
  assert.equal(scoreProductRelevance(query, 'Суміш овочева Мексиканська 400г').ok, false);
  assert.ok(expandSearchQueries(query).slice(0, 3).includes('гавайська'));
});

const hit = (name: string, priceCents: number, extra: Partial<CatalogHit> = {}): CatalogHit => ({
  store: 'silpo', name, brand: null, priceCents, oldPriceCents: null, productKeys: [],
  onSale: false, imageUrl: null, unitLabel: '₴/уп.', pricePerKgCents: null,
  oldPricePerKgCents: null, byWeight: false, pricedPer100g: false, shelfPer100gCents: null, ...extra,
});

test('substitutes: insane prices dropped; pack closeness beats price', () => {
  const item = {
    norm_name: 'молоко', display_name: 'Молоко Своя Лінія 2,5% 900г', product_key: null,
    receipt_count: 2, silpo_count: 0, atb_count: 2, last_price_cents: 4000,
  };
  const ranked = rankHits(
    item,
    [
      hit('Молоко Ферма 2,5% 1000г', 3000),
      hit('Молоко Галичина 2,5% 900г', 4500),
      hit('Молоко Лактель 2,5% 900г', 19),
    ],
    buildLinkIndex([]),
  );
  assert.equal(ranked.length, 2);
  assert.ok(ranked.every((h) => h.substitute));
  assert.equal(bestHit(ranked, item.display_name)?.name, 'Молоко Галичина 2,5% 900г');
});

test('cache freshness', () => {
  const now = Date.parse('2026-01-10T00:00:00Z');
  const at = (ago: number, isMiss = false) => ({ isMiss, updatedAt: new Date(now - ago).toISOString() });
  assert.equal(isCacheFresh(at(HIT_TTL_MS - 1), now), true);
  assert.equal(isCacheFresh(at(HIT_TTL_MS), now), false);
  assert.equal(isCacheFresh(at(HIT_TTL_MS, true), now), true);
  assert.equal(isCacheFresh(at(MISS_TTL_MS, true), now), false);
  assert.equal(isCacheFresh(at(-1000), now), false);
  assert.equal(isCacheFresh(undefined, now), false);
});

const CUT = 'Шоколад 110 г Millennium Gold Молочний з цілими';
const NUT = 'Шоколад 110 г Millennium Gold Молочний з цілими лісовими горіхами к/уп';

test('cut-off receipt name: the hit may carry the flavor that was cut off', () => {
  assert.equal(scoreProductRelevance(CUT, NUT, { hitBrand: 'Millennium' }).ok, true);
  assert.equal(
    catalogHitAcceptable({ queryName: CUT, hitName: NUT, hitBrand: 'Millennium', targetStore: 'atb' }),
    true,
  );
});

test('cut-off receipt name: a hit that does not continue the cut word keeps the flavor mismatch', () => {
  assert.equal(
    scoreProductRelevance(CUT, 'Шоколад 110г Millennium Gold молочний із мигдалем').reason,
    'flavor-mismatch',
  );
});

test('full receipt name: plain chocolate still does not match a nut one', () => {
  assert.equal(scoreProductRelevance('Шоколад 110 г Millennium Gold молочний', NUT).reason, 'flavor-mismatch');
});

test('silpo hit carries product id and promo tags', async () => {
  const row = {
    title: 'Шоколад молочний Milka вишня та крем',
    price: 59.99,
    oldPrice: 99,
    ratio: 'шт',
    displayRatio: '90г',
    externalProductId: 922210,
    promotions: [{ id: 'only_online', type: 'promo' }],
  };
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ items: [row] }));
  try {
    const [hit] = await searchSilpoEcom('Шоколад молочний Milka вишня та крем');
    assert.equal(hit.productId, '922210');
    assert.deepEqual(hit.promos?.map((t) => t.key), ['silpo:only_online']);
  } finally {
    globalThis.fetch = original;
  }
});
