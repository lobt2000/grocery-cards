/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SILPO_CONTEXT_TTL_MS,
  clearSilpoContextCache,
  resolveSilpoContext,
} from '../../src/silpo/context';
import { AuthError } from '../../src/util/http';
import { deepFind } from '../../src/util/jsonShape';

test('deepFind skips empty values and searches nested arrays', () => {
  assert.equal(deepFind({ a: [{ id: '' }, { b: { id: 7 } }] }, 'id'), 7);
  assert.equal(deepFind('text', 'id'), undefined);
});

const branchOnly = async (tool: string) =>
  tool === 'silpo_list_branches' ? { branches: [{ branchId: 'b1' }] } : null;

test('context is shared, cached for the TTL and clearable', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  clearSilpoContextCache();
  let lists = 0;
  const call = async (tool: string) => {
    if (tool === 'silpo_list_branches') lists += 1;
    return branchOnly(tool);
  };
  const [a, b] = await Promise.all([resolveSilpoContext(call), resolveSilpoContext(call)]);
  assert.equal(a.branchId, 'b1');
  assert.equal(a, b);
  assert.equal(lists, 1);
  t.mock.timers.tick(SILPO_CONTEXT_TTL_MS);
  await resolveSilpoContext(call);
  assert.equal(lists, 2);
  clearSilpoContextCache();
  await resolveSilpoContext(call);
  assert.equal(lists, 3);
});

test('auth errors are not swallowed by the fallbacks', async () => {
  clearSilpoContextCache();
  await assert.rejects(
    resolveSilpoContext(async () => {
      throw new AuthError('expired');
    }),
    AuthError,
  );
});
