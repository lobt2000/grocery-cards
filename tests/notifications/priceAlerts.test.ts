import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MatchLike } from '../../src/notifications/diff';
import {
  alertBody,
  evaluatePriceAlerts,
  parseThreshold,
  type PriceAlert,
} from '../../src/notifications/priceAlerts';

const match = (silpo: number | null, atb: number | null, productKey = 'p1'): MatchLike => ({
  itemName: 'КАВА LAVAZZA',
  productKey,
  silpoPriceCents: silpo,
  atbPriceCents: atb,
  silpoOnSale: false,
  atbOnSale: true,
});

const alert = (over: Partial<PriceAlert> = {}): PriceAlert => ({
  key: 'p1',
  name: 'Кава Lavazza',
  thresholdCents: 30000,
  armed: true,
  ...over,
});

test('fires once when the best price is at or under the threshold, then disarms', () => {
  const r = evaluatePriceAlerts([alert()], [match(31000, 28900)]);
  assert.deepEqual(r.fired, [{ alert: alert(), store: 'atb', cents: 28900 }]);
  assert.deepEqual(r.next, [alert({ armed: false })]);
  const again = evaluatePriceAlerts(r.next, [match(31000, 28900)]);
  assert.deepEqual(again.fired, []);
});

test('re-arms when the price goes back above the threshold', () => {
  const r = evaluatePriceAlerts([alert({ armed: false })], [match(31000, 30100)]);
  assert.deepEqual(r.fired, []);
  assert.deepEqual(r.next, [alert({ armed: true })]);
});

test('items missing from this run keep their state; zero/unknown prices are ignored', () => {
  const r = evaluatePriceAlerts([alert({ armed: false })], [match(0, null)]);
  assert.deepEqual(r.next, [alert({ armed: false })]);
  assert.deepEqual(evaluatePriceAlerts([alert()], []).next, [alert()]);
});

test('alertBody names the store and the threshold', () => {
  assert.equal(
    alertBody({ alert: alert(), store: 'atb', cents: 28900 }),
    'Кава Lavazza: 289.00 ₴ в АТБ (ваш поріг 300.00 ₴)',
  );
});

test('parseThreshold accepts comma or dot, rejects junk and non-positive', () => {
  assert.equal(parseThreshold('289,90'), 28990);
  assert.equal(parseThreshold(' 300 '), 30000);
  assert.equal(parseThreshold('12.5 ₴'), 1250);
  assert.equal(parseThreshold('0'), null);
  assert.equal(parseThreshold('abc'), null);
});
