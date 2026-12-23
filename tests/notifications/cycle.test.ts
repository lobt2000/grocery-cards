import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runCycle, type CycleDeps } from '../../src/notifications/cycle';
import type { SaleNotifyMeta, SaleSnapshotRow } from '../../src/notifications/types';

const match = {
  itemName: 'Молоко',
  productKey: 'pk1',
  silpoPriceCents: 4500,
  atbPriceCents: null,
  silpoOnSale: true,
  atbOnSale: false,
};

function fake(overrides: Partial<CycleDeps> = {}) {
  const state = {
    snapshot: [] as SaleSnapshotRow[],
    meta: {
      immediateCountDate: null,
      immediateCount: 0,
      lastDigestDate: null,
      lastRunAt: null,
    } as SaleNotifyMeta,
    sent: [] as string[],
    synced: 0,
  };
  const deps: CycleDeps = {
    now: () => new Date('2026-12-08T09:00:00'),
    getSettings: async () => ({ immediate: true, digest: true, monthly: false, prompted: true }),
    getPermissionGranted: async () => true,
    syncReceipts: async () => {
      state.synced++;
    },
    buildMatches: async () => [match],
    loadSnapshot: async () => state.snapshot,
    replaceSnapshot: async (rows) => {
      state.snapshot = rows;
    },
    loadMeta: async () => state.meta,
    saveMeta: async (meta) => {
      state.meta = meta;
    },
    presentImmediate: async () => {
      state.sent.push('immediate');
      return true;
    },
    presentDigest: async () => {
      state.sent.push('digest');
      return true;
    },
    ...overrides,
  };
  return { deps, state };
}

test('first run sends both, second run sends nothing', async () => {
  const { deps, state } = fake();
  assert.deepEqual(await runCycle(deps), { immediate: true, digest: true, changes: 1 });
  assert.deepEqual(await runCycle(deps), { immediate: false, digest: false, changes: 0 });
  assert.equal(state.meta.immediateCount, 1);
  assert.equal(state.meta.lastDigestDate, '2026-12-08');
});

test('disabled or unpermitted does nothing', async () => {
  for (const override of [
    { getSettings: async () => ({ immediate: false, digest: false, monthly: false, prompted: true }) },
    { getPermissionGranted: async () => false },
  ]) {
    const { deps, state } = fake(override);
    await runCycle(deps);
    assert.equal(state.synced, 0);
    assert.deepEqual(state.sent, []);
  }
});

test('provided matches skip sync and build', async () => {
  const { deps, state } = fake({
    buildMatches: async () => {
      throw new Error('must not be called');
    },
  });
  assert.equal((await runCycle(deps, { matches: [match] })).changes, 1);
  assert.equal(state.synced, 0);
});

test('fourth immediate of the day is suppressed but snapshot updates', async () => {
  const { deps, state } = fake();
  state.meta = { ...state.meta, immediateCount: 3, immediateCountDate: '2026-12-08' };
  const result = await runCycle(deps);
  assert.equal(result.immediate, false);
  assert.equal(state.snapshot.length, 1);
});

test('failed send leaves counters unchanged', async () => {
  const { deps, state } = fake({
    presentImmediate: async () => false,
    presentDigest: async () => false,
  });
  await runCycle(deps);
  assert.equal(state.meta.immediateCount, 0);
  assert.equal(state.meta.lastDigestDate, null);
});

test('build failure keeps the snapshot and digests from it', async () => {
  const { deps, state } = fake({
    buildMatches: async () => {
      throw new Error('offline');
    },
  });
  state.snapshot = [{ itemKey: 'a', name: 'Сир', silpoSaleCents: 1, atbSaleCents: null }];
  assert.deepEqual(await runCycle(deps), { immediate: false, digest: true, changes: 0 });
  assert.equal(state.snapshot.length, 1);
});

test('nothing on sale sends no digest', async () => {
  const { deps, state } = fake({ buildMatches: async () => [] });
  await runCycle(deps);
  assert.deepEqual(state.sent, []);
});
