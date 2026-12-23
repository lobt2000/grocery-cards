import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MonthlySpend, PurchaseRow } from '../../src/db/insightsMath';
import {
  buildMonthlySummary,
  formatHryvnias,
  previousMonthKey,
  topItemsForMonth,
} from '../../src/notifications/monthly';

const NOW = new Date(2027, 0, 2, 9, 0); // 2 Jan 2027 → report December 2026

const spend = (month: string, store: 'silpo' | 'atb', totalCents: number, receipts: number): MonthlySpend => ({
  month,
  store,
  totalCents,
  receipts,
});

const row = (displayName: string, day: string, qty: number, unitPriceCents: number | null): PurchaseRow => ({
  name: displayName.toLowerCase(),
  displayName,
  receiptId: 1,
  store: 'atb',
  day,
  time: 0,
  boughtAt: day,
  qty,
  unitPriceCents,
});

test('formatHryvnias rounds to whole hryvnias with a space as thousands separator', () => {
  assert.equal(formatHryvnias(845_049), '8 450 ₴');
  assert.equal(formatHryvnias(99_90), '100 ₴');
});

test('topItemsForMonth ranks by spend within the month and shortens names', () => {
  const rows = [
    row('МОЛОКО ФЕРМА 2,5% 900Г', '2026-12-03', 4, 4500),
    row('КАВА LAVAZZA ORO 250Г', '2026-12-10', 1, 28900),
    row('СИР ГАУДА', '2026-12-11', 1, 12000),
    row('ХЛІБ', '2026-12-11', 2, 3000),
    row('КАВА LAVAZZA ORO 250Г', '2026-11-10', 5, 28900), // other month
    row('ВОДА', '2026-12-11', 3, null), // no price
  ];
  assert.deepEqual(topItemsForMonth(rows, '2026-12', 3), ['кава lavazza oro', 'молоко ферма 2,5%', 'сир гауда']);
});

test('summary of last month with change vs the month before', () => {
  const s = buildMonthlySummary({
    spend: [
      spend('2026-11', 'silpo', 500_000, 10),
      spend('2026-11', 'atb', 297_170, 9),
      spend('2026-12', 'silpo', 600_000, 15),
      spend('2026-12', 'atb', 245_049, 8),
      spend('2027-01', 'atb', 10_000, 1),
    ],
    topItems: ['молоко', 'кава', 'сир'],
    now: NOW,
    lastSentMonth: null,
  });
  assert.deepEqual(s, {
    month: '2026-12',
    title: 'Підсумок місяця',
    body: 'Грудень: 8 450 ₴ · 23 чеки · +6 % до листопада · найбільше: молоко, кава, сир',
  });
});

test('no summary when already sent, or when last month had no receipts', () => {
  const base = { spend: [spend('2026-12', 'atb', 1000, 1)], topItems: [], now: NOW };
  assert.equal(buildMonthlySummary({ ...base, lastSentMonth: '2026-12' }), null);
  assert.equal(buildMonthlySummary({ ...base, spend: [], lastSentMonth: null }), null);
});

test('summary without a previous month or top items stays short', () => {
  const s = buildMonthlySummary({
    spend: [spend('2026-12', 'atb', 100_00, 1)],
    topItems: [],
    now: NOW,
    lastSentMonth: '2026-11',
  });
  assert.equal(s?.body, 'Грудень: 100 ₴ · 1 чек');
});

test('previousMonthKey crosses the year boundary', () => {
  assert.equal(previousMonthKey(new Date(2027, 0, 2)), '2026-12');
  assert.equal(previousMonthKey(new Date(2026, 11, 23)), '2026-11');
});
