import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  barHeight,
  buildMonthBars,
  compareBasket,
  formatPercent,
  lastMonths,
  sparklinePoints,
  topMovers,
} from '../../src/components/insights/math';
import type { BasketItem, InflationItem } from '../../src/db/insightsMath';
import { ti } from '../../src/i18n/insights';

test('lastMonths crosses the year boundary and ignores day overflow', () => {
  assert.deepEqual(lastMonths(3, new Date(2027, 0, 31)), ['2026-11', '2026-12', '2027-01']);
});

test('buildMonthBars fills empty months', () => {
  const bars = buildMonthBars(
    [
      { month: '2026-12', store: 'silpo', totalCents: 100, receipts: 1 },
      { month: '2026-12', store: 'atb', totalCents: 50, receipts: 1 },
    ],
    ['2026-11', '2026-12'],
  );
  assert.deepEqual(bars[0], { month: '2026-11', silpoCents: 0, atbCents: 0, totalCents: 0 });
  assert.equal(bars[1].totalCents, 150);
});

test('barHeight scales, keeps small values visible and handles zero', () => {
  assert.equal(barHeight(50, 100, 120), 60);
  assert.equal(barHeight(1, 100_000, 120), 2);
  assert.equal(barHeight(0, 100, 120), 0);
  assert.equal(barHeight(5, 0, 120), 0);
});

test('sparklinePoints scales to the box and centers flat or single series', () => {
  assert.deepEqual(sparklinePoints([1, 3], 100, 50, 10), [
    { x: 10, y: 40 },
    { x: 90, y: 10 },
  ]);
  assert.deepEqual(sparklinePoints([5], 100, 50, 10), [{ x: 50, y: 25 }]);
  assert.equal(sparklinePoints([5, 5], 100, 50, 10)[1].y, 25);
  assert.deepEqual(sparklinePoints([], 100, 50, 10), []);
});

const item = (silpo: number | null, atb: number | null, typicalQty = 1): BasketItem => ({
  name: 'x',
  displayName: 'x',
  purchases: 1,
  typicalQty,
  lastPrice: {
    silpo: silpo == null ? null : { unitPriceCents: silpo, day: '2026-12-01' },
    atb: atb == null ? null : { unitPriceCents: atb, day: '2026-12-01' },
  },
});

test('compareBasket sums only items priced in both stores', () => {
  const result = compareBasket([item(1000, 900, 2), item(500, null), item(null, 300)]);
  assert.deepEqual(result, {
    comparable: 1,
    total: 3,
    silpoCents: 2000,
    atbCents: 1800,
    diffCents: 200,
    cheaper: 'atb',
  });
  assert.equal(compareBasket([item(1, null)]).cheaper, null);
  assert.equal(compareBasket([item(7, 7)]).cheaper, 'equal');
});

test('topMovers orders by absolute change and drops unchanged', () => {
  const movers = topMovers(
    [0.1, 0, -0.3, 0.2].map((change) => ({ change }) as InflationItem),
    2,
  );
  assert.deepEqual(
    movers.map((m) => m.change),
    [-0.3, 0.2],
  );
});

test('percent and day wording', () => {
  assert.equal(formatPercent(0.0523), '+5.2%');
  assert.equal(formatPercent(-0.03), '−3%');
  assert.equal(formatPercent(0.0001), '0%');
  assert.equal(ti.everyDays(1), 'купуєте щодня');
  assert.equal(ti.everyDays(21), 'купуєте кожен ~21 день');
  assert.equal(ti.everyDays(3.5), 'купуєте кожні ~4 дні');
  assert.equal(ti.lastAgo(0), 'останній раз сьогодні');
  assert.equal(ti.lastAgo(11), 'останній раз 11 днів тому');
  assert.equal(ti.due(-2), 'прострочено на 2 дні');
  assert.equal(ti.due(5), 'через 5 днів');
  assert.equal(ti.month('2026-12'), 'гру');
});
