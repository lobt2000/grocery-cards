/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  exportBackup,
  importBackup,
  mergeRestoredAlerts,
  parseBackup,
  restoredNotifySettings,
} from '../../src/backup/data';
import { migrate } from '../../src/db/migrations';
import { openDb } from '../data/sqliteAdapter';

const NOW = new Date('2026-12-23T10:00:00Z');
const EXTRAS = { priceAlerts: [], notifySettings: null };

async function fresh() {
  const { db, raw } = openDb();
  await migrate(db, true);
  return { db, raw };
}

async function seed() {
  const { db, raw } = await fresh();
  raw.exec(`
    INSERT INTO receipts (store, external_id, bought_at, total_cents, raw_json) VALUES
      ('atb', 'a1', '2026-12-01T10:00:00', 12000, '{"x":1}'),
      ('silpo', 's1', '2026-12-02T11:00:00', 5000, NULL);
    INSERT INTO receipt_items (receipt_id, name, qty, unit_price_cents, product_key) VALUES
      (1, 'ХЛІБ', 1, 3000, 'k1'), (1, 'МОЛОКО', 2, 4500, NULL), (2, 'СИР', 1, 5000, 'k2');
    INSERT INTO item_flags (norm_name, starred_at) VALUES ('хліб', '2026-12-01');
    INSERT INTO shopping_items (source, norm_name, display_name, created_at) VALUES ('manual', 'батарейки', 'Батарейки', '2026-12-20');
  `);
  return { db, raw };
}

const count = (raw: { prepare: (s: string) => { get: () => unknown } }, table: string) =>
  (raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

test('export → import into an empty install restores every table', async () => {
  const src = await seed();
  const file = await exportBackup(src.db, EXTRAS, NOW);
  assert.equal(file.app, 'grocery-cards');
  assert.equal(file.receipts.length, 2);
  assert.equal(file.receipts[0].items.length, 2);

  const dst = await fresh();
  const added = await importBackup(dst.db, parseBackup(JSON.stringify(file)));
  assert.deepEqual(added, { receipts: 2, items: 3, flags: 1, links: 0, shopping: 1 });
  assert.equal(count(dst.raw, 'receipt_items'), 3);
  assert.deepEqual(
    // node:sqlite rows have a null prototype; compare as plain objects.
    JSON.parse(JSON.stringify(dst.raw.prepare(`SELECT r.external_id, i.name, i.qty FROM receipt_items i JOIN receipts r ON r.id = i.receipt_id ORDER BY i.id`).all())),
    [
      { external_id: 'a1', name: 'ХЛІБ', qty: 1 },
      { external_id: 'a1', name: 'МОЛОКО', qty: 2 },
      { external_id: 's1', name: 'СИР', qty: 1 },
    ],
  );
});

test('importing twice, or into a device that has the receipts, adds nothing and deletes nothing', async () => {
  const src = await seed();
  const file = parseBackup(JSON.stringify(await exportBackup(src.db, EXTRAS, NOW)));
  const again = await importBackup(src.db, file);
  assert.deepEqual(again, { receipts: 0, items: 0, flags: 0, links: 0, shopping: 0 });
  assert.equal(count(src.raw, 'receipts'), 2);
  assert.equal(count(src.raw, 'receipt_items'), 3);
});

test('product links travel too (table created on demand)', async () => {
  const src = await seed();
  src.raw.exec(`CREATE TABLE IF NOT EXISTS product_links (item_norm TEXT NOT NULL, store TEXT NOT NULL, external_key TEXT NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('confirmed','rejected')), updated_at TEXT NOT NULL, PRIMARY KEY (item_norm, store, external_key));
    INSERT INTO product_links VALUES ('хліб', 'atb', 'x9', 'confirmed', '2026-12-01');`);
  const file = await exportBackup(src.db, EXTRAS, NOW);
  const dst = await fresh();
  assert.equal((await importBackup(dst.db, file)).links, 1);
});

test('parseBackup rejects files that are not our backups', () => {
  assert.throws(() => parseBackup('not json'), /не схожий на резервну копію/);
  assert.throws(() => parseBackup('{"app":"other"}'), /не схожий на резервну копію/);
  assert.throws(() => parseBackup('{"app":"grocery-cards","version":99}'), /новішою версією/);
});

test('parseBackup rejects a file whose lists are not lists, before anything is written', () => {
  const base = { app: 'grocery-cards', version: 1, exportedAt: 'x', receipts: [] };
  assert.throws(() => parseBackup(JSON.stringify({ ...base, priceAlerts: {} })), /не схожий на резервну копію/);
  assert.throws(() => parseBackup(JSON.stringify({ ...base, shopping: 'x' })), /не схожий на резервну копію/);
  assert.throws(() => parseBackup(JSON.stringify({ ...base, itemFlags: 1 })), /не схожий на резервну копію/);
});

test('restored price alerts are added re-armed, and never replace this phone’s alerts', () => {
  const local = [{ key: 'a', name: 'A', thresholdCents: 100, armed: false }];
  const fromFile = [
    { key: 'a', name: 'A', thresholdCents: 999, armed: true },
    { key: 'b', name: 'B', thresholdCents: 200, armed: false },
  ];
  assert.deepEqual(mergeRestoredAlerts(local, fromFile), [
    { key: 'a', name: 'A', thresholdCents: 100, armed: false },
    { key: 'b', name: 'B', thresholdCents: 200, armed: true },
  ]);
});

test('restored notification choices apply only on a phone never asked, and keep it un-asked', () => {
  const backup = { immediate: true, digest: false, monthly: false, prompted: true };
  const fresh = { immediate: false, digest: true, monthly: true, prompted: false };
  assert.deepEqual(restoredNotifySettings(fresh, backup), { ...backup, prompted: false });
  assert.equal(restoredNotifySettings({ ...fresh, prompted: true }, backup), null);
  assert.equal(restoredNotifySettings(fresh, null), null);
});

test('a damaged row is refused before anything is written', async () => {
  const src = await seed();
  const good = JSON.parse(JSON.stringify(await exportBackup(src.db, EXTRAS, NOW)));
  assert.equal(parseBackup(JSON.stringify(good)).receipts.length, 2);
  for (const bad of [
    { priceAlerts: [null] },
    { priceAlerts: [{ key: 'norm:сир', name: 'Сир' }] },
    { receipts: [{ ...good.receipts[0], store: 'other' }] },
    { receipts: [{ ...good.receipts[0], items: [{ name: 5 }] }] },
    { shopping: [{ source: 'manual' }] },
  ]) {
    assert.throws(() => parseBackup(JSON.stringify({ ...good, ...bad })), /пошкоджено/);
  }
});
