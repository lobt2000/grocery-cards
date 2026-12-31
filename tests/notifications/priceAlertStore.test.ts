import { asyncStore } from './stubAsyncStorage';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  loadPriceAlerts,
  removePriceAlert,
  saveArmedStates,
  upsertPriceAlert,
} from '../../src/notifications/priceAlertStore';

beforeEach(() => asyncStore.clear());

test('upsert replaces an existing alert and re-arms it', async () => {
  await upsertPriceAlert({ key: 'p1', name: 'Кава', thresholdCents: 30000 });
  await saveArmedStates([{ key: 'p1', name: 'Кава', thresholdCents: 30000, armed: false }]);
  await upsertPriceAlert({ key: 'p1', name: 'Кава', thresholdCents: 25000 });
  assert.deepEqual(await loadPriceAlerts(), [{ key: 'p1', name: 'Кава', thresholdCents: 25000, armed: true }]);
});

test('saveArmedStates keeps alerts added, removed or changed meanwhile', async () => {
  await upsertPriceAlert({ key: 'p1', name: 'Кава', thresholdCents: 30000 });
  await upsertPriceAlert({ key: 'p2', name: 'Сир', thresholdCents: 10000 });
  const evaluated = [
    { key: 'p1', name: 'Кава', thresholdCents: 30000, armed: false },
    { key: 'p2', name: 'Сир', thresholdCents: 10000, armed: false },
  ];
  // Meanwhile in the UI: p2's threshold changed, p3 added.
  await upsertPriceAlert({ key: 'p2', name: 'Сир', thresholdCents: 9000 });
  await upsertPriceAlert({ key: 'p3', name: 'Хліб', thresholdCents: 3000 });
  await saveArmedStates(evaluated);
  assert.deepEqual(
    (await loadPriceAlerts()).map((a) => [a.key, a.thresholdCents, a.armed]),
    [
      ['p1', 30000, false],
      ['p2', 9000, true],
      ['p3', 3000, true],
    ],
  );
  await removePriceAlert('p1');
  assert.deepEqual((await loadPriceAlerts()).map((a) => a.key), ['p2', 'p3']);
});

test('corrupt storage reads as no alerts', async () => {
  asyncStore.set('priceAlerts.v1', '{oops');
  assert.deepEqual(await loadPriceAlerts(), []);
});

test('changes made at the same time do not overwrite each other', async () => {
  await Promise.all(
    ['a', 'b', 'c'].map((key) => upsertPriceAlert({ key, name: key, thresholdCents: 100 })),
  );
  assert.deepEqual((await loadPriceAlerts()).map((a) => a.key).sort(), ['a', 'b', 'c']);
});
