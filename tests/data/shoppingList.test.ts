/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../../src/db/migrations';
import {
  addManualItem,
  loadShoppingState,
  purgeShopping,
  removeManualItem,
  restoreAutoState,
  restoreManualItem,
  setChecked,
  snoozeAuto,
  undoManualAdd,
  unsnoozeAuto,
} from '../../src/db/shoppingList';
import { openDb } from './sqliteAdapter';

const DAY1 = new Date(2026, 11, 23, 12, 0);
const DAY2 = new Date(2026, 11, 24, 8, 0);

async function fresh() {
  const { db, raw } = openDb();
  await migrate(db, true);
  return { db, raw };
}

test('migration v5 creates shopping_items', async () => {
  const { raw } = await fresh();
  assert.deepEqual(raw.prepare('SELECT * FROM shopping_items').all(), []);
});

test('whitespace-only manual text is ignored', async () => {
  const { db } = await fresh();
  assert.equal(await addManualItem(db, '   ', DAY1), false);
  assert.deepEqual(await loadShoppingState(db), []);
});

test('manual add, tick, re-add un-ticks', async () => {
  const { db } = await fresh();
  assert.equal(await addManualItem(db, '  Батарейки ', DAY1), true);
  let [row] = await loadShoppingState(db);
  assert.deepEqual(row, {
    normName: 'батарейки',
    displayName: 'Батарейки',
    source: 'manual',
    checkedAt: null,
    snoozedUntil: null,
    picked: null,
  });
  await setChecked(db, row, true, DAY1);
  [row] = await loadShoppingState(db);
  assert.equal(row.checkedAt, DAY1.toISOString());
  await addManualItem(db, 'батарейки', DAY1);
  [row] = await loadShoppingState(db);
  assert.equal(row.checkedAt, null);
});

test('ticking an auto item creates its state row; unticking clears it', async () => {
  const { db } = await fresh();
  const item = { source: 'auto' as const, normName: 'хліб', displayName: 'ХЛІБ' };
  await setChecked(db, item, true, DAY1);
  assert.equal((await loadShoppingState(db))[0].checkedAt, DAY1.toISOString());
  await setChecked(db, item, false, DAY1);
  assert.equal((await loadShoppingState(db))[0].checkedAt, null);
});

test('state keeps insertion order', async () => {
  const { db } = await fresh();
  await addManualItem(db, 'Б', DAY1);
  await addManualItem(db, 'А', DAY1);
  assert.deepEqual((await loadShoppingState(db)).map((r) => r.displayName), ['Б', 'А']);
});

test('purge after midnight drops ticked manual items only', async () => {
  const { db } = await fresh();
  await addManualItem(db, 'Серветки', DAY1);
  await addManualItem(db, 'Батарейки', DAY1);
  const [napkins] = await loadShoppingState(db);
  await setChecked(db, napkins, true, DAY1);
  await purgeShopping(db, DAY1);
  assert.equal((await loadShoppingState(db)).length, 2, 'same day keeps it');
  await purgeShopping(db, DAY2);
  assert.deepEqual((await loadShoppingState(db)).map((r) => r.displayName), ['Батарейки']);
});

test('snoozeAuto stores the day and clears a tick', async () => {
  const { db } = await fresh();
  const item = { source: 'auto' as const, normName: 'хліб', displayName: 'ХЛІБ' };
  await setChecked(db, item, true, DAY1);
  await snoozeAuto(db, item, '2026-12-30', DAY1);
  const [row] = await loadShoppingState(db);
  assert.equal(row.snoozedUntil, '2026-12-30');
  assert.equal(row.checkedAt, null);
});

test('ticking an auto item also ticks its manual twin (so midnight purge clears it)', async () => {
  const { db } = await fresh();
  await addManualItem(db, 'хліб', DAY1);
  await setChecked(db, { source: 'auto', normName: 'хліб', displayName: 'ХЛІБ' }, true, DAY1);
  const rows = await loadShoppingState(db);
  assert.deepEqual(
    rows.map((r) => [r.source, r.checkedAt]),
    [
      ['manual', DAY1.toISOString()],
      ['auto', DAY1.toISOString()],
    ],
  );
});

test('restoreAutoState undoes a snooze of an item that had no state', async () => {
  const { db } = await fresh();
  const item = { normName: 'хліб', displayName: 'ХЛІБ' };
  await snoozeAuto(db, item, '2026-12-30', DAY1);
  await restoreAutoState(db, item.normName, null);
  assert.deepEqual(await loadShoppingState(db), []);
});

test('restoreAutoState puts back an earlier tick and snooze exactly', async () => {
  const { db } = await fresh();
  const item = { source: 'auto' as const, normName: 'хліб', displayName: 'ХЛІБ' };
  await setChecked(db, item, true, DAY1);
  const [before] = await loadShoppingState(db);
  await snoozeAuto(db, item, '2026-12-30', DAY2);
  await restoreAutoState(db, item.normName, before);
  assert.deepEqual(await loadShoppingState(db), [before]);
});

test('a hidden item comes back with unsnoozeAuto or by adding it again', async () => {
  const { db } = await fresh();
  const item = { normName: 'хліб', displayName: 'ХЛІБ' };
  const hiddenUntil = async () => (await loadShoppingState(db)).find((s) => s.source === 'auto')?.snoozedUntil;
  await snoozeAuto(db, item, '2027-01-22', DAY1);
  assert.equal(await hiddenUntil(), '2027-01-22');
  await unsnoozeAuto(db, 'хліб');
  assert.equal(await hiddenUntil(), null);
  await snoozeAuto(db, item, '2027-01-22', DAY1);
  await addManualItem(db, ' Хліб ', DAY1);
  assert.equal(await hiddenUntil(), null);
});

test('a catalog pick keeps its shop and price; undo removes it or restores what was there', async () => {
  const { db } = await fresh();
  const picked = { store: 'atb' as const, cents: 5990, perKg: true, day: '2026-12-23' };
  await addManualItem(db, 'Банан', DAY1, picked);
  assert.deepEqual((await loadShoppingState(db))[0].picked, picked);
  await addManualItem(db, 'банан', DAY1); // typed again: still the same pick
  assert.deepEqual((await loadShoppingState(db))[0].picked, picked);

  const [before] = await loadShoppingState(db);
  await addManualItem(db, 'Банан', DAY2, { ...picked, store: 'silpo', cents: 6490 });
  assert.equal((await loadShoppingState(db))[0].picked?.store, 'silpo');
  await undoManualAdd(db, 'банан', before);
  assert.deepEqual(await loadShoppingState(db), [before]);
  await undoManualAdd(db, 'банан', null);
  assert.deepEqual(await loadShoppingState(db), []);
});

test('an unreadable pick is ignored', async () => {
  const { db, raw } = await fresh();
  await addManualItem(db, 'Банан', DAY1);
  for (const bad of ['{', '[]', 'null', '{"store":"x","day":"2026-12-23"}', '{"store":"atb"}']) {
    raw.prepare('UPDATE shopping_items SET picked = ?').run(bad);
    assert.equal((await loadShoppingState(db))[0].picked, null, bad);
  }
});

test('removing a manual item: undo puts it back in place with its tick, shop and price', async () => {
  const { db } = await fresh();
  const picked = { store: 'silpo' as const, cents: 5490, perKg: false, day: '2026-12-23' };
  await addManualItem(db, 'Молоко', DAY1, picked);
  await addManualItem(db, 'Батарейки', DAY2);
  await setChecked(db, { source: 'manual', normName: 'молоко', displayName: 'Молоко' }, true, DAY1);
  // A predicted item with the same name keeps its own state.
  await snoozeAuto(db, { normName: 'молоко', displayName: 'Молоко' }, '2027-01-22', DAY2);
  const before = await loadShoppingState(db);

  const gone = await removeManualItem(db, 'молоко');
  assert.ok(gone);
  assert.deepEqual(
    (await loadShoppingState(db)).map((s) => `${s.source}:${s.normName}`),
    ['manual:батарейки', 'auto:молоко'],
  );
  assert.equal(await removeManualItem(db, 'молоко'), null);

  await restoreManualItem(db, gone);
  assert.deepEqual((await loadShoppingState(db)).filter((s) => s.source === 'manual'), before.filter((s) => s.source === 'manual'));
});

test('adding an item whose prediction is ticked brings it back to the list', async () => {
  const { db } = await fresh();
  await setChecked(db, { source: 'auto', normName: 'хліб', displayName: 'Хліб' }, true, DAY1);
  await addManualItem(db, 'хліб', DAY2);
  assert.deepEqual(
    (await loadShoppingState(db)).map((s) => [s.source, s.checkedAt]),
    [['auto', null], ['manual', null]],
  );
});
