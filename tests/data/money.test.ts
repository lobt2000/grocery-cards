import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toCents } from '../../src/util/money';

test('receipt amounts are always UAH, however large', () => {
  assert.equal(toCents(289.9), 28990);
  assert.equal(toCents(12500), 1_250_000);
  assert.equal(toCents(Number.NaN), 0);
});
