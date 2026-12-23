import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MatchLike } from '../../src/notifications/diff';
import {
  alertBody,
  alertKeyForMatch,
  alertKeyIn,
  applyPriceAlerts,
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

test('an item gone from a complete build (sale ended) re-arms, so the next drop fires again', () => {
  const fired = evaluatePriceAlerts([alert()], [match(31000, 28900)]);
  const gone = evaluatePriceAlerts(fired.next, [], { complete: true });
  assert.deepEqual(gone.next, [alert({ armed: true })]);
  const again = evaluatePriceAlerts(gone.next, [match(31000, 28900)]);
  assert.equal(again.fired.length, 1);
});

test('an item gone from an incomplete build (a store failed) keeps its state', () => {
  const r = evaluatePriceAlerts([alert({ armed: false })], [], { complete: false });
  assert.deepEqual(r.next, [alert({ armed: false })]);
});

test('alertKeyForMatch keys on the receipt item name, stable across product-key changes', () => {
  const m = { ...match(31000, 28900, 'p1'), itemNorm: 'кава lavazza' };
  assert.equal(alertKeyForMatch(m), 'norm:кава lavazza');
  assert.equal(alertKeyForMatch(match(1, 1, 'p9')), 'p9');
  const r = evaluatePriceAlerts([alert({ key: 'norm:кава lavazza' })], [{ ...m, productKey: 'p2' }]);
  assert.equal(r.fired.length, 1);
});

test('an alert saved under the old product key still matches', () => {
  const m = { ...match(31000, 28900, 'p1'), itemNorm: 'кава lavazza' };
  assert.equal(evaluatePriceAlerts([alert({ key: 'p1' })], [m]).fired.length, 1);
});

test('applyPriceAlerts keeps the alert armed when the notification could not be shown', async () => {
  const shown: string[] = [];
  const failed = await applyPriceAlerts([alert()], [match(31000, 28900)], true, async () => false);
  assert.deepEqual(failed, [alert({ armed: true })]);
  const ok = await applyPriceAlerts([alert()], [match(31000, 28900)], true, async (_t, b) => {
    shown.push(b);
    return true;
  });
  assert.deepEqual(ok, [alert({ armed: false })]);
  assert.equal(shown.length, 1);
});

test('alertKeyIn finds an alert saved under either key, else gives the new key', () => {
  const m = { ...match(1, 1, 'p1'), itemNorm: 'кава lavazza' };
  assert.equal(alertKeyIn(m, new Set(['p1'])), 'p1');
  assert.equal(alertKeyIn(m, new Set(['norm:кава lavazza', 'p1'])), 'norm:кава lavazza');
  assert.equal(alertKeyIn(m, new Set()), 'norm:кава lavazza');
});
