import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PurchasePrediction } from '../../src/db/insightsMath';
import { ts } from '../../src/i18n/shopping';
import type { SaleSnapshotRow } from '../../src/notifications/types';
import { buildShoppingList, type ShoppingState } from '../../src/shopping/list';
import { normalizeItemName } from '../../src/util/itemName';

const NOW = new Date(2026, 11, 23, 12, 0);
const MILK = normalizeItemName('МОЛОКО ФЕРМА 2,5% ');

function pred(name: string, ratio: number, gapDays = 7, lastBoughtDay = '2026-12-12'): PurchasePrediction {
  return {
    name,
    displayName: name.toUpperCase(),
    purchaseDays: 5,
    gapDays,
    lastBoughtDay,
    dueDay: '2026-12-19',
    ratio,
    confidence: 0.8,
    runningLow: ratio >= 0.8,
  };
}

const sale = (name: string, silpo: number | null, atb: number | null): SaleSnapshotRow => ({
  itemKey: `name:${name}`,
  name,
  silpoSaleCents: silpo,
  atbSaleCents: atb,
});

const auto = (normName: string, over: Partial<ShoppingState> = {}): ShoppingState => ({
  normName,
  displayName: normName,
  source: 'auto',
  checkedAt: null,
  snoozedUntil: null,
  picked: null,
  ...over,
});

const manual = (text: string, over: Partial<ShoppingState> = {}): ShoppingState => ({
  normName: normalizeItemName(text),
  displayName: text,
  source: 'manual',
  checkedAt: null,
  snoozedUntil: null,
  picked: null,
  ...over,
});

const build = (o: Partial<Parameters<typeof buildShoppingList>[0]>) =>
  buildShoppingList({ predictions: [], sales: [], state: [], now: NOW, filter: 'all', ...o });

const daysAgo = (n: number) => new Date(2026, 11, 23 - n, 10, 0).toISOString();

test('running-low predictions become rows in prediction order', () => {
  const { toBuy, inBasket } = build({ predictions: [pred('хліб', 1.5), pred('сир', 0.5), pred(MILK, 0.9)] });
  assert.deepEqual(toBuy.map((r) => r.normName), ['хліб', MILK]);
  assert.equal(toBuy[0].key, 'auto:хліб');
  assert.equal(toBuy[0].title, 'ХЛІБ');
  assert.equal(toBuy[0].checked, false);
  assert.deepEqual(inBasket, []);
});

test('subtitle shows the usual gap and last purchase', () => {
  assert.equal(ts.usual(7, '2026-12-12'), 'зазвичай раз на 7 дн · востаннє 12.12');
  assert.equal(build({ predictions: [pred('хліб', 1)] }).toBuy[0].subtitle, ts.usual(7, '2026-12-12'));
});

test('ticked auto item stays in the basket for 2 days, then hides until running low again', () => {
  const p = [pred('хліб', 1.2, 10)];
  for (const n of [0, 1]) {
    const r = build({ predictions: p, state: [auto('хліб', { checkedAt: daysAgo(n) })] });
    assert.deepEqual(r.toBuy, [], `ticked ${n} days ago`);
    assert.equal(r.inBasket[0].checked, true);
  }
  const hidden = build({ predictions: p, state: [auto('хліб', { checkedAt: daysAgo(3) })] });
  assert.deepEqual([hidden.toBuy, hidden.inBasket], [[], []]);
  const back = build({ predictions: p, state: [auto('хліб', { checkedAt: daysAgo(8) })] });
  assert.equal(back.toBuy[0].normName, 'хліб');
  assert.equal(back.toBuy[0].checked, false);
});

test('snoozed auto item is hidden until the snooze day passes', () => {
  const p = [pred('хліб', 1)];
  assert.deepEqual(build({ predictions: p, state: [auto('хліб', { snoozedUntil: '2026-12-24' })] }).toBuy, []);
  assert.equal(build({ predictions: p, state: [auto('хліб', { snoozedUntil: '2026-12-23' })] }).toBuy.length, 1);
});

test('sale badges join by normalized name; unmatched snapshot rows are ignored', () => {
  const r = build({
    predictions: [pred(MILK, 1), pred('хліб', 1)],
    sales: [sale('Молоко Ферма 2,5%', 4290, null), sale('Кава', 1, 1)],
  });
  assert.deepEqual(r.toBuy[0].sales, [{ store: 'silpo', cents: 4290 }]);
  assert.deepEqual(r.toBuy[1].sales, []);
});

test('store filter keeps auto items on sale there and all manual items', () => {
  const r = build({
    predictions: [pred(MILK, 1), pred('хліб', 1)],
    sales: [sale('Молоко Ферма 2,5%', 4290, null), sale('Хліб', null, 0)],
    state: [manual('батарейки')],
    filter: 'atb',
  });
  assert.deepEqual(r.toBuy.map((x) => x.key), ['auto:хліб', 'manual:батарейки']);
  assert.deepEqual(r.toBuy[0].sales, [{ store: 'atb', cents: 0 }]);
});

test('manual items follow auto rows; ticked ones go to the basket', () => {
  const r = build({
    predictions: [pred('хліб', 1)],
    state: [manual('Батарейки'), manual('Серветки', { checkedAt: daysAgo(0) })],
  });
  assert.deepEqual(r.toBuy.map((x) => x.key), ['auto:хліб', 'manual:батарейки']);
  assert.equal(r.toBuy[1].title, 'Батарейки');
  assert.equal(r.toBuy[1].subtitle, null);
  assert.deepEqual(r.inBasket.map((x) => [x.key, x.checked]), [['manual:серветки', true]]);
});

test('a manual item duplicating an unticked auto item is dropped', () => {
  const r = build({ predictions: [pred(MILK, 1)], state: [manual('молоко ферма 2,5%')] });
  assert.deepEqual(r.toBuy.map((x) => x.key), [`auto:${MILK}`]);
});

test('a manual twin stays hidden while its auto row is ticked', () => {
  const r = build({
    predictions: [pred(MILK, 1)],
    state: [auto(MILK, { checkedAt: daysAgo(0) }), manual('молоко ферма 2,5%')],
  });
  assert.deepEqual(r.toBuy, []);
  assert.deepEqual(r.inBasket.map((x) => x.key), [`auto:${MILK}`]);
});

test('a manual twin stays hidden while its auto row is snoozed or hidden after a tick', () => {
  for (const st of [auto(MILK, { snoozedUntil: '2026-12-30' }), auto(MILK, { checkedAt: daysAgo(3) })]) {
    const r = build({ predictions: [pred(MILK, 1, 10)], state: [st, manual('молоко ферма 2,5%')] });
    assert.deepEqual([r.toBuy, r.inBasket], [[], []]);
  }
});

test('hiddenUntil formats the undo toast', () => {
  assert.equal(ts.hiddenUntil('2027-01-05'), 'Сховано до 05.01');
});

test('snoozed items are listed as hidden, so they can be brought back', () => {
  const input = { predictions: [pred('хліб', 1.5), pred(MILK, 0.9)], state: [auto('хліб', { snoozedUntil: '2027-01-22' })] };
  const { toBuy, hidden } = build(input);
  assert.deepEqual(toBuy.map((r) => r.normName), [MILK]);
  assert.deepEqual(hidden.map((r) => [r.normName, r.subtitle]), [['хліб', 'Сховано до 22.01']]);
  // The store filter never hides them.
  assert.equal(build({ ...input, filter: 'atb' }).hidden.length, 1);
  assert.equal(build({ ...input, state: [] }).hidden.length, 0);
});

test('an item picked from a catalog shows its shop and price and follows the shop filter', () => {
  const state = [
    manual('Молоко Ферма 900г', { picked: { store: 'silpo', cents: 5490, perKg: false, day: '2026-12-22' } }),
    manual('Банан', { picked: { store: 'atb', cents: 5990, perKg: true, day: '2026-12-23' } }),
    manual('батарейки'),
  ];
  assert.deepEqual(build({ state }).toBuy.map((r) => r.subtitle), [
    'Сільпо · 54.90 ₴ (22.12)',
    'АТБ · 59.90 ₴/кг (23.12)',
    null,
  ]);
  assert.deepEqual(build({ state, filter: 'silpo' }).toBuy.map((r) => r.title), ['Молоко Ферма 900г', 'батарейки']);
  assert.deepEqual(build({ state, filter: 'atb' }).toBuy.map((r) => r.title), ['Банан', 'батарейки']);
});
