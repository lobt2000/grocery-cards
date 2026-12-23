import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatClock, staleCodeLine } from '../../src/util/savedAt';

const NOW = new Date(2026, 11, 23, 18, 0);

test('formatClock: today, yesterday, older, unknown', () => {
  assert.equal(formatClock(new Date(2026, 11, 23, 14, 32).getTime(), NOW), 'о 14:32');
  assert.equal(formatClock(new Date(2026, 11, 22, 21, 5).getTime(), NOW), 'вчора о 21:05');
  assert.equal(formatClock(new Date(2026, 11, 20, 9, 5).getTime(), NOW), '20.12 о 09:05');
  assert.equal(formatClock(null, NOW), null);
  assert.equal(formatClock(Number.NaN, NOW), null);
});

test('staleCodeLine says the code is the saved one and when it was saved', () => {
  assert.equal(
    staleCodeLine(new Date(2026, 11, 23, 14, 32).getTime(), NOW),
    'Не вдалося оновити · код збережено о 14:32',
  );
  assert.equal(staleCodeLine(null, NOW), 'Не вдалося оновити · показано збережений код');
});
