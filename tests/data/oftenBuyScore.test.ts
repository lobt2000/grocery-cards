import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareOftenBuy, oftenBuyScore } from '../../src/util/oftenBuyScore';

const now = Date.parse('2026-12-17T12:00:00Z');

test('recency breaks ties between equal counts', () => {
  const recent = { receipt_count: 3, buy_count: 3, last_bought_at: '2026-12-01T12:00:00Z' };
  const stale = { receipt_count: 3, buy_count: 3, last_bought_at: '2025-01-01T12:00:00Z' };
  assert.ok(oftenBuyScore(recent, now) > oftenBuyScore(stale, now));
});

test('bookmarked item sorts first regardless of score', () => {
  const busy = { receipt_count: 20, buy_count: 20, last_bought_at: '2026-12-16T12:00:00Z' };
  const marked = {
    receipt_count: 1,
    buy_count: 1,
    last_bought_at: '2024-01-01T12:00:00Z',
    bookmarked_at: '2026-12-17T10:00:00Z',
  };
  assert.ok(compareOftenBuy(marked, busy, now) < 0);
  assert.ok(compareOftenBuy(busy, marked, now) > 0);
});

test('newer bookmark first; missing date gets neutral recency', () => {
  const a = { receipt_count: 1, buy_count: 1, last_bought_at: null, bookmarked_at: '2026-12-01' };
  const b = { receipt_count: 1, buy_count: 1, last_bought_at: null, bookmarked_at: '2026-12-10' };
  assert.ok(compareOftenBuy(b, a, now) < 0);
  assert.ok(Number.isFinite(oftenBuyScore({ receipt_count: 0, buy_count: 0, last_bought_at: 'junk' }, now)));
});
