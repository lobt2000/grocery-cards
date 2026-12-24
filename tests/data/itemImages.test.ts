/// <reference types="node" />
import '../matching/stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StoreId } from '../../src/db/database';
import { loadItemImages, needsImageLookup, saveItemImages } from '../../src/db/itemImages';
import { migrate } from '../../src/db/migrations';
import type { CatalogResults } from '../../src/sync/saleMatches/catalogProbe';
import type { CatalogHit, SaleMatch } from '../../src/sync/saleMatches/types';
import { imagesFromCatalog, preferExact, prioritizeQueue, takeBacklog } from '../../src/sync/itemImages';
import { openDb } from './sqliteAdapter';

async function fresh() {
  const { db, raw } = openDb();
  await migrate(db, true);
  return { db, raw };
}

test('a miss never erases a found picture', async () => {
  const { db } = await fresh();
  await saveItemImages(db, [{ normName: 'молоко', url: 'https://img/1.png' }], new Date('2026-12-20T00:00:00Z'));
  await saveItemImages(db, [{ normName: 'молоко', url: null }], new Date('2026-12-24T00:00:00Z'));
  assert.deepEqual((await loadItemImages(db, ['молоко'])).get('молоко'), {
    url: 'https://img/1.png',
    checkedAt: '2026-12-24T00:00:00.000Z',
  });
});

test('a miss is stored as none; unknown names are absent', async () => {
  const { db } = await fresh();
  await saveItemImages(db, [{ normName: 'кефір', url: null }], new Date('2026-12-24T00:00:00Z'));
  const got = await loadItemImages(db, ['кефір', 'хліб']);
  assert.deepEqual(got.get('кефір'), { url: null, checkedAt: '2026-12-24T00:00:00.000Z' });
  assert.equal(got.has('хліб'), false);
});

test('lookup needed: none yet, or a miss older than 7 days', () => {
  const now = new Date('2026-12-24T00:00:00Z');
  assert.equal(needsImageLookup(undefined, now), true);
  assert.equal(needsImageLookup({ url: null, checkedAt: '2026-12-20T00:00:00Z' }, now), false);
  assert.equal(needsImageLookup({ url: null, checkedAt: '2026-12-16T00:00:00Z' }, now), true);
  assert.equal(needsImageLookup({ url: null, checkedAt: 'garbage' }, now), true);
  assert.equal(needsImageLookup({ url: 'https://img/1.png', checkedAt: '2026-01-01T00:00:00Z' }, now), false);
});

const hit = (store: StoreId, imageUrl: string | null) =>
  ({ store, name: 'x', imageUrl, productKeys: [] }) as unknown as CatalogHit;

test('pictures from catalog: Silpo first, ATB when Silpo has none', () => {
  const catalog: CatalogResults = {
    silpo: new Map([['молоко', [hit('silpo', null), hit('silpo', 'https://s/1.png')]]]),
    atb: new Map([
      ['молоко', [hit('atb', 'https://a/9.png')]],
      ['кефір', [hit('atb', 'https://a/2.png')]],
    ]),
  };
  assert.deepEqual(imagesFromCatalog(catalog), [
    { normName: 'молоко', url: 'https://s/1.png' },
    { normName: 'кефір', url: 'https://a/2.png' },
  ]);
});

test('pictures from catalog: a sale row image fills an item the catalog missed', () => {
  const catalog: CatalogResults = { silpo: new Map(), atb: new Map() };
  const match = {
    itemNorm: 'сир',
    itemName: 'Сир',
    silpoImageUrl: null,
    atbImageUrl: 'https://a/3.png',
  } as unknown as SaleMatch;
  assert.deepEqual(imagesFromCatalog(catalog, [match]), [{ normName: 'сир', url: 'https://a/3.png' }]);
});

test('pictures: an exact ATB product beats a Silpo other-brand lookalike', () => {
  const sub = { ...hit('silpo', 'https://s/sub.png'), substitute: true } as CatalogHit;
  const catalog: CatalogResults = {
    silpo: new Map([['ковбаса', [sub]], ['сирок', [sub]]]),
    atb: new Map([['ковбаса', [hit('atb', 'https://a/own.png')]]]),
  };
  assert.deepEqual(imagesFromCatalog(catalog), [
    { normName: 'ковбаса', url: 'https://a/own.png' },
    // nothing exact anywhere: the lookalike is still better than a letter
    { normName: 'сирок', url: 'https://s/sub.png' },
  ]);
});

const queued = (name: string) => ({
  norm_name: name,
  display_name: name,
  product_key: null,
  receipt_count: 1,
  silpo_count: 0,
  atb_count: 0,
});

test('picture queue: rows scrolled past are dropped, visible rows go first', () => {
  const { queue, dropped } = prioritizeQueue(
    [queued('a'), queued('b'), queued('c')],
    new Set(['c']),
    new Set(['a', 'c']),
  );
  assert.deepEqual(queue.map((i) => i.norm_name), ['c', 'b']);
  assert.deepEqual(dropped, ['a']);
});

test('preferExact: the first exact picture, another brand only when no exact one has a picture', () => {
  assert.equal(
    preferExact([{ url: 'other.jpg', substitute: true }, { url: null }, { url: 'exact.jpg' }]),
    'exact.jpg',
  );
  assert.equal(preferExact([{ url: null }, { url: 'other.jpg', substitute: true }]), 'other.jpg');
  assert.equal(preferExact([{ url: undefined }]), null);
});

test('many pictures in one save, a repeated name keeps its found picture', async () => {
  const { db } = await fresh();
  const rows = Array.from({ length: 320 }, (_, i) => ({ normName: `n${i}`, url: `https://img/${i}.png` }));
  await saveItemImages(db, [...rows, { normName: 'n0', url: null }], new Date('2026-12-24T00:00:00Z'));
  const got = await loadItemImages(db, rows.map((r) => r.normName));
  assert.equal(got.size, 320);
  assert.equal(got.get('n0')?.url, 'https://img/0.png');
  assert.equal(got.get('n319')?.url, 'https://img/319.png');
});

test('background pictures: next names in list order, skipping ones already handled', () => {
  const row = (norm_name: string) => ({ norm_name });
  const backlog = ['a', 'b', 'c', 'd', 'e'].map(row);
  const known = new Set(['b', 'd']);
  const { take, rest } = takeBacklog(backlog, known, 2);
  assert.deepEqual(take.map((r) => r.norm_name), ['a', 'c']);
  assert.deepEqual(rest.map((r) => r.norm_name), ['d', 'e']);
  assert.deepEqual(takeBacklog(rest, known, 2).take.map((r) => r.norm_name), ['e']);
  assert.deepEqual(takeBacklog([row('b')], known, 2), { take: [], rest: [] });
});
