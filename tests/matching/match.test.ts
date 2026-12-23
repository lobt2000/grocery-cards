import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectProductKeys, extractPriceCents, scoreOfferMatch } from '../../src/util/match';
import { buildIdf, similarity } from '../../src/util/similarity';
import { parseProductName } from '../../src/util/productName';
import { compareQuotes, pickBestShop, type Quote } from '../../src/sync/saleMatches/price';
import { buildOfferIndex, matchOffers } from '../../src/sync/saleMatches/offerMatch';
import { buildLinkIndex } from '../../src/sync/saleMatches/links';
import type { Offer } from '../../src/sync/saleMatches/types';

test('keys: nested generic ids are ignored', () => {
  const raw = { id: 'coupon-1', category: { id: 5 }, promo: [{ id: 7 }], lagerId: 123 };
  assert.deepEqual(collectProductKeys(raw, { includeId: false }), ['123']);
  assert.deepEqual(collectProductKeys(raw).sort(), ['123', 'coupon-1']);
});

test('price: promo price in the same unit wins, per-100g does not', () => {
  assert.equal(extractPriceCents({ price: 50, newPrice: 40 }), 4000);
  assert.equal(extractPriceCents({ price: 50, newPrice: undefined }), 5000);
  assert.equal(extractPriceCents({ price: 246.17, newPrice: 24.62 }), 24617);
  assert.equal(extractPriceCents({ price: 50, oldPrice: 40 }), 5000);
});

test('keys: short store ids do not cross stores, barcodes do', () => {
  const item = {
    norm_name: 'x', display_name: 'Xyz', product_key: '12345', receipt_count: 2,
    silpo_count: 0, atb_count: 2,
  };
  assert.equal(scoreOfferMatch(item, { title: 'Abc', productKeys: ['12345'], store: 'silpo' }), 0);
  assert.equal(scoreOfferMatch(item, { title: 'Abc', productKeys: ['12345'], store: 'atb' }), 1002);
  const ean = { ...item, product_key: '4820000000017' };
  assert.equal(
    scoreOfferMatch(ean, { title: 'Abc', productKeys: ['4820000000017'], store: 'silpo' }),
    1002,
  );
});

test('similarity: rare tokens weigh more', () => {
  const corpus = ['Молоко Селянське', 'Молоко Галичина', 'Молоко Ферма'].map(
    (s) => parseProductName(s).stems,
  );
  const idf = buildIdf(corpus);
  const q = parseProductName('Молоко Галичина');
  assert.equal(similarity(q, q, idf), 1);
  assert.ok(
    similarity(q, parseProductName('Молоко Галичина 2%'), idf) >
      similarity(q, parseProductName('Молоко Ферма'), idf),
  );
});

const offer = (title: string, extra: Partial<Offer> = {}): Offer => ({
  store: 'silpo', title, productKeys: [], priceCents: 1000, oldPriceCents: null,
  onSale: false, byWeight: false, pricePerKgCents: null, oldPricePerKgCents: null, ...extra,
});
const item = {
  norm_name: 'молоко 2 5', display_name: 'Молоко 2,5%', product_key: null,
  receipt_count: 3, silpo_count: 3, atb_count: 0,
};

test('offers: rank by similarity then unit price; links override', () => {
  const offers = [
    offer('Молоко 3,2%'),
    offer('Молоко Ферма 2,5% 900г', { priceCents: 4000 }),
    offer('Молоко Лель 2,5% 900г', { priceCents: 3000 }),
    offer('Хліб'),
  ];
  const index = buildOfferIndex(offers);
  const plain = matchOffers(item, index, buildLinkIndex([]));
  assert.equal(plain.silpo?.offer.title, 'Молоко Лель 2,5% 900г');

  const linked = matchOffers(item, index, buildLinkIndex([
    { itemNorm: item.norm_name, store: 'silpo', externalKey: 'name:молоко лель 2 5 900г', verdict: 'rejected' },
    { itemNorm: item.norm_name, store: 'silpo', externalKey: 'name:молоко 3 2', verdict: 'confirmed' },
  ]));
  assert.equal(linked.silpo?.offer.title, 'Молоко 3,2%');
  assert.equal(linked.silpo?.confidence, 1);
});

const q = (cents: number, extra: Partial<Quote> = {}): Quote => ({
  cents, byWeight: false, sizeG: null, count: null, ...extra,
});

test('best shop compares like units only', () => {
  // ₴/kg 200 vs a 300 g pack at 70 (= 233/kg)
  assert.equal(pickBestShop(q(20000, { byWeight: true }), q(7000, { sizeG: 300 })), 'silpo');
  assert.equal(pickBestShop(q(20000, { byWeight: true }), q(7000)), null);
  assert.equal(pickBestShop(q(5000, { count: 10 }), q(8000, { count: 20 })), 'atb');
  assert.equal(compareQuotes(q(100), q(200))! < 0, true);
  assert.equal(pickBestShop(null, q(100)), 'atb');
});
