/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ewma,
  gapConfidence,
  median,
  monthlySpend,
  parseBoughtAt,
  personalInflation,
  predictPurchases,
  priceHistory,
  usualBasket,
  weightedMedian,
  type PurchaseRow,
} from '../../src/db/insightsMath';

let nextReceipt = 1;

function row(name: string, day: string, extra: Partial<PurchaseRow> = {}): PurchaseRow {
  return {
    name,
    displayName: name,
    receiptId: nextReceipt++,
    store: 'silpo',
    day,
    time: Date.parse(day),
    boughtAt: day,
    qty: 1,
    unitPriceCents: 100,
    ...extra,
  };
}

const TODAY = new Date(2026, 2, 31, 12);

test('parseBoughtAt handles store formats and rejects garbage', () => {
  assert.equal(parseBoughtAt('2026-01-05T23:59:00')?.day, '2026-01-05');
  assert.equal(parseBoughtAt('05.01.2026 10:00:00')?.day, '2026-01-05');
  assert.equal(parseBoughtAt('2026-01-05T12:00:00.1234567+02:00')?.day, '2026-01-05');
  assert.equal(parseBoughtAt('2026-01-05T12:00:00Z')?.day, '2026-01-05');
  assert.equal(parseBoughtAt(String(Date.UTC(2026, 0, 5, 12)))?.day, '2026-01-05');
  assert.equal(parseBoughtAt('2026-02-31'), null);
  assert.equal(parseBoughtAt('yesterday'), null);
  assert.equal(parseBoughtAt(null), null);
});

test('median, ewma, weighted median', () => {
  assert.equal(median([]), null);
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([1, 3, 5, 7]), 4);
  assert.equal(ewma([10, 20], 0.5), 15);
  assert.equal(ewma([]), null);
  assert.equal(weightedMedian([{ value: 1, weight: 1 }, { value: 2, weight: 10 }]), 2);
  assert.equal(weightedMedian([{ value: 1, weight: 1 }, { value: 3, weight: 1 }]), 2);
});

test('confidence falls with gap spread', () => {
  assert.equal(gapConfidence([7, 7, 7]), 0.75);
  assert.ok(gapConfidence([1, 7, 30]) < gapConfidence([6, 7, 8]));
  assert.equal(gapConfidence([]), 0);
});

test('predictions need 3 distinct days and sort by ratio', () => {
  const rows = [
    ...['2026-03-01', '2026-03-11', '2026-03-21'].map((d) => row('milk', d)),
    row('milk', '2026-03-21'),
    ...['2026-03-16', '2026-03-23', '2026-03-30'].map((d) => row('bread', d)),
    row('salt', '2026-03-01'),
    row('salt', '2026-03-02'),
  ];
  const result = predictPurchases(rows, { today: TODAY });
  assert.deepEqual(result.map((r) => r.name), ['milk', 'bread']);
  assert.equal(result[0].gapDays, 10);
  assert.equal(result[0].dueDay, '2026-03-31');
  assert.equal(result[0].ratio, 1);
  assert.equal(result[0].runningLow, true);
  assert.equal(result[1].runningLow, false);
  assert.deepEqual(predictPurchases(rows, { today: TODAY, maxRatio: 0.5 }).map((r) => r.name), ['bread']);
});

test('price history merges lines of one receipt and skips unpriced', () => {
  const points = priceHistory([
    row('milk', '2026-02-02', { receiptId: 900, unitPriceCents: 200 }),
    row('milk', '2026-02-02', { receiptId: 900, unitPriceCents: 100, qty: 3 }),
    row('milk', '2026-01-01', { unitPriceCents: null }),
  ]);
  assert.deepEqual(points, [{ boughtAt: '2026-02-02', store: 'silpo', unitPriceCents: 125 }]);
});

test('inflation is spend weighted and compared within a store', () => {
  const result = personalInflation(
    [
      row('milk', '2026-01-10', { unitPriceCents: 100, qty: 10 }),
      row('milk', '2026-03-10', { unitPriceCents: 110, qty: 10 }),
      row('gum', '2026-01-10', { unitPriceCents: 10 }),
      row('gum', '2026-03-10', { unitPriceCents: 20 }),
      row('tea', '2026-01-10', { unitPriceCents: 50 }),
      row('tea', '2026-03-10', { unitPriceCents: 90, store: 'atb' }),
    ],
    6,
    TODAY,
  );
  assert.equal(result.itemCount, 2);
  assert.ok(Math.abs(result.change! - 0.1) < 1e-9);
  assert.equal(personalInflation([], 6, TODAY).change, null);
});

test('monthly spend buckets by month and store', () => {
  const result = monthlySpend(
    [
      { store: 'silpo', boughtAt: '2026-03-01T10:00:00', totalCents: 100 },
      { store: 'silpo', boughtAt: '15.03.2026 10:00:00', totalCents: 50 },
      { store: 'atb', boughtAt: '2026-02-28', totalCents: null },
      { store: 'atb', boughtAt: '2026-01-31', totalCents: 999 },
      { store: 'atb', boughtAt: null, totalCents: 999 },
    ],
    2,
    TODAY,
  );
  assert.deepEqual(result, [
    { month: '2026-02', store: 'atb', totalCents: 0, receipts: 1 },
    { month: '2026-03', store: 'silpo', totalCents: 150, receipts: 2 },
  ]);
});

test('usual basket ranks by receipts in window and keeps a price per store', () => {
  const result = usualBasket(
    [
      row('milk', '2025-01-01', { store: 'atb', unitPriceCents: 80 }),
      row('milk', '2026-03-01', { unitPriceCents: 120 }),
      row('milk', '2026-03-20', { unitPriceCents: 130, qty: 3 }),
      row('bread', '2026-03-20'),
      row('old', '2025-01-01'),
    ],
    5,
    TODAY,
  );
  assert.deepEqual(result.map((r) => [r.name, r.purchases, r.typicalQty]), [
    ['milk', 2, 2],
    ['bread', 1, 1],
  ]);
  assert.equal(result[0].lastPrice.silpo?.unitPriceCents, 130);
  assert.equal(result[0].lastPrice.atb?.unitPriceCents, 80);
});
