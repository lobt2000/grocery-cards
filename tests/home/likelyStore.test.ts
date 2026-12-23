import assert from 'node:assert/strict';
import { test } from 'node:test';
import { likelyFirstStore, storeScores } from '../../src/home/likelyStore';

// Wednesday 23.12.2026, 18:00
const NOW = new Date(2026, 11, 23, 18, 0);
const at = (daysAgo: number, hour: number) => new Date(2026, 11, 23 - daysAgo, hour, 0).getTime();

test('no receipts keeps Silpo first', () => {
  assert.equal(likelyFirstStore([], NOW), 'silpo');
});

test('weights: same weekday ×2, within 2 h of now ×2; older than 90 days ignored', () => {
  const s = storeScores(
    [
      { store: 'atb', time: at(7, 17) }, // same weekday, 1 h away → 4
      { store: 'atb', time: at(1, 9) }, // other day, far hour → 1
      { store: 'silpo', time: at(2, 19) }, // other day, close hour → 2
      { store: 'silpo', time: at(120, 18) }, // too old → 0
    ],
    NOW,
  );
  assert.deepEqual(s, { silpo: 2, atb: 5 });
});

test('hour distance wraps around midnight', () => {
  const late = new Date(2026, 11, 23, 23, 30);
  assert.deepEqual(storeScores([{ store: 'atb', time: at(1, 1) }], late), { silpo: 0, atb: 2 });
});

test('ATB goes first only with a clear lead (≥ 1.5×)', () => {
  const atbWeekday = [at(7, 18), at(14, 18)].map((time) => ({ store: 'atb' as const, time })); // 8
  assert.equal(likelyFirstStore(atbWeekday, NOW), 'atb');
  const close = [...atbWeekday, ...[at(7, 18), at(21, 17)].map((time) => ({ store: 'silpo' as const, time }))];
  assert.equal(likelyFirstStore(close, NOW), 'silpo'); // 8 vs 8
});
