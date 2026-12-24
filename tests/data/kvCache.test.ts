/// <reference types="node" />
import '../matching/stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readKv, readKvMany, writeKv } from '../../src/db/kvCache';
import { migrate } from '../../src/db/migrations';
import { parseSavedMatches, shouldAutoRefresh } from '../../src/sync/saleMatches/saved';
import { openDb } from './sqliteAdapter';

async function fresh() {
  const { db, raw } = openDb();
  await migrate(db, true);
  return { db, raw };
}

test('kv: write then read; bad JSON reads as missing', async () => {
  const { db, raw } = await fresh();
  await writeKv(db, 'k', { a: 1 }, new Date('2026-12-24T10:00:00Z'));
  assert.deepEqual(await readKv(db, 'k'), { value: { a: 1 }, updatedAt: '2026-12-24T10:00:00.000Z' });
  raw.prepare(`UPDATE kv_cache SET json = '{oops' WHERE key = 'k'`).run();
  assert.equal(await readKv(db, 'k'), null);
  assert.equal(await readKv(db, 'missing'), null);
});

test('kv: overwrite and read many', async () => {
  const { db } = await fresh();
  const at = new Date('2026-12-24T10:00:00Z');
  await writeKv(db, 'a', 1, at);
  await writeKv(db, 'a', 2, at);
  await writeKv(db, 'b', [3], at);
  const many = await readKvMany(db, ['a', 'b', 'c']);
  assert.deepEqual([...many.keys()].sort(), ['a', 'b']);
  assert.equal(many.get('a')?.value, 2);
  assert.deepEqual(many.get('b')?.value, [3]);
});

test('saved matches: older or broken shapes are not a saved list', () => {
  assert.equal(parseSavedMatches({ matches: [] }), null);
  assert.equal(parseSavedMatches([{ itemName: 1 }]), null);
  assert.deepEqual(parseSavedMatches([{ itemName: 'Молоко' }]), [{ itemName: 'Молоко' }]);
});

test('auto refresh: none, old, future → yes; recent → no', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  assert.equal(shouldAutoRefresh(null, now), true);
  assert.equal(shouldAutoRefresh('2026-12-24T05:59:00Z', now), true);
  assert.equal(shouldAutoRefresh('2026-12-24T07:00:00Z', now), false);
  assert.equal(shouldAutoRefresh('2026-12-25T07:00:00Z', now), true);
  assert.equal(shouldAutoRefresh('garbage', now), true);
});
