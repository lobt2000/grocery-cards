/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { migrate } from '../../src/db/migrations';
import { openDb } from './sqliteAdapter';

/** Latest schema version (bump with each new migration). */
const LATEST = 10;

const version = (raw: DatabaseSync) =>
  (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

test('fresh install reaches the latest version with item_flags and an empty cache', async () => {
  const { db, raw } = openDb();
  await migrate(db, true);
  assert.equal(version(raw), LATEST);
  assert.deepEqual(raw.prepare('SELECT * FROM item_flags').all(), []);
  // Idempotent: running again is a no-op.
  await migrate(db, true);
  assert.equal(version(raw), LATEST);
});

test('database from the local-apk branch build keeps its flags (re-keyed) and drops its cache', async () => {
  const { db, raw } = openDb();
  // Branch schema: unversioned, flags as item_stats columns, its own cache rows.
  raw.exec(`
    CREATE TABLE item_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT, norm_name TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
      buy_count INTEGER NOT NULL DEFAULT 0, receipt_count INTEGER NOT NULL DEFAULT 0,
      last_bought_at TEXT, last_price_cents INTEGER, silpo_count INTEGER NOT NULL DEFAULT 0,
      atb_count INTEGER NOT NULL DEFAULT 0, product_key TEXT,
      pinned_at TEXT, starred_at TEXT, bookmarked_at TEXT, hidden_from_often_at TEXT);
    CREATE TABLE often_buy_cache (norm_name TEXT NOT NULL, store TEXT NOT NULL,
      variants_json TEXT NOT NULL DEFAULT '[]', is_miss INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL, PRIMARY KEY (norm_name, store));
    INSERT INTO item_stats (norm_name, display_name, pinned_at) VALUES ('молоко', 'Молоко', '2026-12-01');
    INSERT INTO item_stats (norm_name, display_name, bookmarked_at, starred_at)
      VALUES ('м ясо', 'М’ясо куряче', '2026-12-02', '2026-12-02');
    INSERT INTO item_stats (norm_name, display_name, hidden_from_often_at)
      VALUES ('пиво', 'Пиво O''Hara', '2026-12-03');
    INSERT INTO item_stats (norm_name, display_name) VALUES ('хліб', 'Хліб');
    INSERT INTO often_buy_cache VALUES ('молоко', 'silpo', '[{"name":"x"}]', 0, '2026-12-20');
  `);
  await migrate(db, true);
  assert.equal(version(raw), LATEST);
  const flags = raw
    .prepare('SELECT norm_name, starred_at, bookmarked_at, hidden_from_often_at FROM item_flags ORDER BY norm_name')
    .all();
  assert.deepEqual(flags.map((f) => ({ ...f })), [
    { norm_name: 'молоко', starred_at: '2026-12-01', bookmarked_at: null, hidden_from_often_at: null },
    // Branch key was 'м ясо' (apostrophe → space); re-keyed to our normalization.
    { norm_name: 'мясо куряче', starred_at: '2026-12-02', bookmarked_at: '2026-12-02', hidden_from_often_at: null },
    { norm_name: 'пиво ohara', starred_at: null, bookmarked_at: null, hidden_from_often_at: '2026-12-03' },
  ]);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM often_buy_cache').get() as { n: number }).n, 0);
});

test('database from our previous build (v2) upgrades without touching data', async () => {
  const { db, raw } = openDb();
  await migrate(db, true);
  raw.exec(`INSERT INTO item_stats (norm_name, display_name) VALUES ('сир', 'Сир')`);
  raw.exec('PRAGMA user_version = 2');
  await migrate(db, true);
  assert.equal(version(raw), LATEST);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM item_stats').get() as { n: number }).n, 1);
});

test('v3 → v4 drops the catalog cache (matching rework) and keeps user data', async () => {
  const { db, raw } = openDb();
  await migrate(db, true);
  raw.exec(`INSERT INTO item_stats (norm_name, display_name) VALUES ('сир', 'Сир')`);
  raw.exec(`INSERT INTO often_buy_cache VALUES ('сир', 'atb', '[]', 1, '2026-12-22')`);
  raw.exec('PRAGMA user_version = 3');
  await migrate(db, true);
  assert.equal(version(raw), LATEST);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM often_buy_cache').get() as { n: number }).n, 0);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM item_stats').get() as { n: number }).n, 1);
});

test('v9 → v10 removes cancelled and product-less Silpo orders only', async () => {
  const { db, raw } = openDb();
  await migrate(db, true);
  raw.exec(`
    INSERT INTO receipts (id, store, external_id, total_cents, raw_json) VALUES
      (1, 'silpo', 'ok', 100, '{"status":"delivered"}'),
      (2, 'silpo', 'cancelled', 100, '{"status":{"name":"Скасовано"}}'),
      (3, 'silpo', 'empty', 100, '{"id":3}'),
      (4, 'silpo', 'broken', 100, 'not json'),
      (5, 'atb', 'atb-empty', 100, NULL);
    INSERT INTO receipt_items (receipt_id, name) VALUES (1, 'Сир'), (2, 'Хліб'), (4, 'Кава');
    PRAGMA user_version = 9;
  `);
  await migrate(db, true);
  const ids = (sql: string) => raw.prepare(sql).all().map((r) => Object.values(r)[0]);
  assert.deepEqual(ids('SELECT id FROM receipts ORDER BY id'), [1, 4, 5]);
  assert.deepEqual(ids('SELECT receipt_id FROM receipt_items ORDER BY receipt_id'), [1, 4]);
});
