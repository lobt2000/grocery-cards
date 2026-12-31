import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MonthlySpend } from '../../src/db/insightsMath';
import { runMonthlySummaryWith, type MonthlyDeps } from '../../src/notifications/monthly';

const NOW = new Date(2027, 0, 2, 9, 0);
const spend: MonthlySpend[] = [{ month: '2026-12', store: 'silpo', totalCents: 845000, receipts: 23 }];

function deps(over: Partial<MonthlyDeps> = {}): { d: MonthlyDeps; calls: string[]; sent: string[] } {
  const calls: string[] = [];
  const sent: string[] = [];
  let last: string | null = '2026-11';
  const d: MonthlyDeps = {
    enabled: async () => true,
    getLastSent: async () => last,
    setLastSent: async (m) => {
      last = m;
      calls.push(`set:${m}`);
    },
    syncReceipts: async () => {
      calls.push('sync');
      return true;
    },
    getSpend: async () => {
      calls.push('spend');
      return spend;
    },
    getRows: async () => [],
    present: async (_t, b) => {
      sent.push(b);
      return true;
    },
    ...over,
  };
  return { d, calls, sent };
}

test('syncs receipts before reading spend, then sends and records the month', async () => {
  const { d, calls, sent } = deps();
  assert.equal(await runMonthlySummaryWith(d, NOW), true);
  assert.deepEqual(calls, ['sync', 'spend', 'set:2026-12']);
  assert.equal(sent.length, 1);
});

test('already sent for last month: no sync, no queries', async () => {
  const { d, calls } = deps({ getLastSent: async () => '2026-12' });
  assert.equal(await runMonthlySummaryWith(d, NOW), false);
  assert.deepEqual(calls, []);
});

test('a failed sync postpones the summary, then day 4 sends from what is stored', async () => {
  for (const syncReceipts of [
    async () => false,
    async () => {
      throw new Error('offline');
    },
  ]) {
    const { d, calls, sent } = deps({ syncReceipts });
    assert.equal(await runMonthlySummaryWith(d, NOW), false);
    assert.deepEqual([sent, calls], [[], []]);
    assert.equal(await runMonthlySummaryWith(d, new Date(2027, 0, 4, 9, 0)), true);
    assert.equal(sent.length, 1);
  }
});

test('nothing goes out in the first hours of the month', async () => {
  const { d, calls } = deps();
  assert.equal(await runMonthlySummaryWith(d, new Date(2027, 0, 1, 0, 20)), false);
  assert.deepEqual(calls, []);
  assert.equal(await runMonthlySummaryWith(d, new Date(2027, 0, 1, 9, 0)), true);
});

test('a month without receipts stops asking after the waiting days', async () => {
  const { d, calls } = deps({ getSpend: async () => [] });
  await runMonthlySummaryWith(d, NOW);
  assert.deepEqual(calls, ['sync']);
  await runMonthlySummaryWith(d, new Date(2027, 0, 4, 9, 0));
  assert.ok(calls.includes('set:2026-12'));
});

test('first run only records the previous month', async () => {
  const { d, calls, sent } = deps({ getLastSent: async () => null });
  assert.equal(await runMonthlySummaryWith(d, NOW), false);
  assert.deepEqual(calls, ['set:2026-12']);
  assert.equal(sent.length, 0);
});

test('a notification that fails to show is not recorded as sent', async () => {
  const { d, calls } = deps({ present: async () => false });
  assert.equal(await runMonthlySummaryWith(d, NOW), false);
  assert.ok(!calls.some((c) => c.startsWith('set:')));
});
