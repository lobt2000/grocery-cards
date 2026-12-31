import '../matching/stubExpo';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { rankHits, searchStore, toCatalogItems } from '../../src/shopping/catalogSearch';

const hit = (name: string, over: Partial<Parameters<typeof toCatalogItems>[2][number]> = {}) => ({
  name,
  brand: null,
  priceCents: 1000,
  oldPriceCents: null,
  byWeight: false,
  pricePerKgCents: null,
  oldPricePerKgCents: null,
  imageUrl: null,
  ...over,
});
const names = (q: string, ...hits: string[]) => rankHits(q, hits.map((n) => hit(n))).map((h) => h.name);

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('names with the typed words come first, the rest keeps the shop order', () => {
  assert.deepEqual(names('coca cola', 'Напій Dr.Pepper', 'Напій Coca-Cola Zero', 'Напій Coca-Cola'), [
    'Напій Coca-Cola Zero',
    'Напій Coca-Cola',
  ]);
  assert.deepEqual(names('молоко', 'Сир Брі з молока', 'Молоко Ферма'), ['Молоко Ферма', 'Сир Брі з молока']);
  assert.deepEqual(names('молоко яг', 'Молоко Ферма', 'Молоко Яготинське'), ['Молоко Яготинське', 'Молоко Ферма']);
});

test('a typo keeps the fuzzy results of the shop', () => {
  assert.deepEqual(names('йогрт', 'Йогурт Дольче', 'Йогурт Агуня'), ['Йогурт Дольче', 'Йогурт Агуня']);
});

test('brand counts as a match', () => {
  const hits = [hit('Йогурт полуниця'), hit('Йогурт персик', { brand: 'Агуня' })];
  assert.equal(rankHits('йогурт агуня', hits)[0].name, 'Йогурт персик');
});

test('items: per-kg price for loose goods, old price only when higher, no duplicates', () => {
  const items = toCatalogItems('silpo', 'банан', [
    hit('Банан', { byWeight: true, priceCents: 5990, pricePerKgCents: 5990, oldPricePerKgCents: 7990 }),
    hit('БАНАН'),
    hit('Банан сушений', { priceCents: 3000, oldPriceCents: 3000 }),
  ]);
  assert.deepEqual(
    items.map((i) => [i.key, i.cents, i.oldCents, i.perKg]),
    [
      ['silpo:банан', 5990, 7990, true],
      ['silpo:банан сушений', 3000, null, false],
    ],
  );
});

test('searchStore: results are cached, a failure is not', async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 1) return new Response('', { status: 500 });
    return Response.json({ items: [{ title: 'Сік яблучний', price: 45.5, ratio: 'шт', displayRatio: '1л' }] });
  }) as typeof fetch;
  await assert.rejects(searchStore('silpo', 'сік яблучний'));
  const first = await searchStore('silpo', 'сік яблучний');
  assert.deepEqual(first.map((i) => [i.name, i.cents]), [['Сік яблучний 1л', 4550]]);
  assert.equal(await searchStore('silpo', ' Сік  яблучний '), first);
  assert.equal(calls, 2);
});
