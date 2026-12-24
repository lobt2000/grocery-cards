import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSaleRow } from '../../src/sync/saleMatches/merge';
import type { CatalogHit, Offer, PromoTag } from '../../src/sync/saleMatches/types';

const tag = (key: string): PromoTag => ({
  key,
  label: key,
  where: 'online',
  startDate: null,
  endDate: null,
  note: null,
});

const item = {
  norm_name: 'молоко ферма',
  display_name: 'Молоко Ферма 2,5% 900г',
  product_key: null,
  buy_count: 3,
  receipt_count: 3,
  last_price_cents: 5000,
};

const hit = (patch: Partial<CatalogHit> = {}): CatalogHit => ({
  store: 'silpo',
  name: 'Молоко Ферма 2,5% 900г',
  brand: null,
  priceCents: 4000,
  oldPriceCents: 5000,
  onSale: true,
  imageUrl: null,
  unitLabel: 'шт',
  pricePerKgCents: null,
  oldPricePerKgCents: null,
  byWeight: false,
  pricedPer100g: false,
  shelfPer100gCents: null,
  productKeys: ['922210'],
  productId: '922210',
  promos: [tag('silpo:only_online')],
  ...patch,
});

test('sale side from a catalog hit carries its promo tags and product id', () => {
  const row = buildSaleRow(item, { silpo: null, atb: null }, { silpo: hit() });
  assert.deepEqual(row?.silpoPromos, [tag('silpo:only_online')]);
  assert.equal(row?.silpoProductId, '922210');
});

test('sale side from an offer of another product takes the offer tags', () => {
  const offer: Offer = {
    store: 'silpo',
    title: 'Кефір Ферма 2,5% 900г',
    productKeys: ['777'],
    priceCents: 3000,
    oldPriceCents: 4000,
    onSale: true,
    byWeight: false,
    pricePerKgCents: null,
    oldPricePerKgCents: null,
    productId: '777',
    promos: [tag('silpo:melkoopt')],
  };
  const row = buildSaleRow(
    item,
    { silpo: { offer, score: 80, by: 'name', confidence: 0.8, confirmed: false }, atb: null },
    { silpo: hit() },
  );
  assert.deepEqual(row?.silpoPromos, [tag('silpo:melkoopt')]);
  assert.equal(row?.silpoProductId, '777');
});

test('an offer of the same product shows the catalog name, not the offer wording', () => {
  // Silpo personal offers are titled «за мінеральну воду «Моршинська»™»
  const offer: Offer = {
    store: 'silpo',
    title: 'за молоко «Ферма»™',
    productKeys: ['922210'],
    priceCents: 4000,
    oldPriceCents: 5000,
    onSale: true,
    byWeight: false,
    pricePerKgCents: null,
    oldPricePerKgCents: null,
    productId: '922210',
    promos: [],
  };
  const best = { offer, score: 80, by: 'id' as const, confidence: 1, confirmed: true };
  const row = buildSaleRow(item, { silpo: best, atb: null }, { silpo: hit() });
  assert.equal(row?.silpoOffer, 'Молоко Ферма 2,5% 900г');
  // The saved ✓ / ✗ stays attached: the key still comes from the offer
  const alone = buildSaleRow(item, { silpo: best, atb: null }, {});
  assert.equal(row?.silpoExternalKey, alone?.silpoExternalKey);
});
