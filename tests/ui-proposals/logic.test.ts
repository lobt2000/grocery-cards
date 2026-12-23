import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildOftenRows,
  createGeneration,
  effectiveVerdict,
  isMaybeMatch,
  saveLine,
  verdictKey,
  visibleSales,
  type Verdict,
} from '../../src/components/proposals/logic';
import type { CatalogVariant, OftenBuyPrice, SaleMatch } from '../../src/sync/saleMatches/types';

const match = (patch: Partial<SaleMatch> = {}) =>
  ({
    itemName: 'Молоко',
    itemNorm: 'молоко',
    lastPriceCents: 5000,
    silpoOnSale: true,
    silpoPriceCents: 4000,
    silpoExternalKey: 's1',
    atbOnSale: true,
    atbPriceCents: 3000,
    atbExternalKey: 'a1',
    ...patch,
  }) as SaleMatch;

const variant = (externalKey: string, patch: Partial<CatalogVariant> = {}) =>
  ({ store: 'silpo', name: externalKey, externalKey, ...patch }) as CatalogVariant;

const item = {
  norm_name: 'молоко',
  display_name: 'Молоко',
  receipt_count: 2,
  buy_count: 2,
  last_price_cents: null,
};

const overridesOf = (...entries: [string, Verdict][]) => new Map(entries);

test('generation: a newer request makes the older one stale', () => {
  const gen = createGeneration();
  const first = gen.next();
  assert.equal(gen.isCurrent(first), true);
  const second = gen.next();
  assert.equal(gen.isCurrent(first), false);
  assert.equal(gen.isCurrent(second), true);
});

test('override beats data, including undo of a confirmed match', () => {
  const key = verdictKey('молоко', 'silpo', 's1');
  assert.equal(effectiveVerdict(new Map(), 'молоко', 'silpo', 's1', true), 'confirmed');
  assert.equal(effectiveVerdict(overridesOf([key, null]), 'молоко', 'silpo', 's1', true), null);
});

test('maybe badge only for low unconfirmed confidence', () => {
  assert.equal(isMaybeMatch(0.59, null), true);
  assert.equal(isMaybeMatch(0.6, null), false);
  assert.equal(isMaybeMatch(0.1, 'confirmed'), false);
  assert.equal(isMaybeMatch(null, null), false);
});

test('rejected side disappears; card without any sale is dropped', () => {
  const rows = [match()];
  const atb = verdictKey('молоко', 'atb', 'a1');
  const silpo = verdictKey('молоко', 'silpo', 's1');

  assert.equal(visibleSales(rows, new Map())[0], rows[0]);

  const [one] = visibleSales(rows, overridesOf([atb, 'rejected']));
  assert.equal(one.atbPriceCents, null);
  assert.equal(one.silpoPriceCents, 4000);
  assert.match(saveLine(one) ?? '', /10 ₴ у Сільпо/);

  assert.deepEqual(visibleSales(rows, overridesOf([atb, 'rejected'], [silpo, 'rejected'])), []);
});

test('often rows: flattened card, rejected variants hidden, keys unique', () => {
  const prices = new Map([
    [
      'молоко',
      {
        silpoVariants: [variant('v1'), variant('v1'), variant('v2')],
        atbVariants: [],
      } as unknown as OftenBuyPrice,
    ],
  ]);
  const all = buildOftenRows([item], prices, new Map());
  assert.deepEqual(
    all.map((r) => r.type),
    ['head', 'shop', 'variant', 'variant', 'variant', 'shop', 'foot'],
  );
  assert.equal(new Set(all.map((r) => r.key)).size, all.length);

  const hidden = buildOftenRows(
    [item],
    prices,
    overridesOf([verdictKey('молоко', 'silpo', 'v1'), 'rejected']),
  );
  assert.equal(hidden.filter((r) => r.type === 'variant').length, 1);
  assert.equal(hidden.find((r) => r.type === 'shop')?.count, 1);
});
