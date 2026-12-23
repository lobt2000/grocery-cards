/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSerialQueue, singleFlight } from '../../src/util/singleFlight';

test('same key shares one run, then runs again after settling', async () => {
  let calls = 0;
  const fn = async () => ++calls;
  const [a, b, other] = await Promise.all([
    singleFlight('k', fn),
    singleFlight('k', fn),
    singleFlight('other', async () => 'x'),
  ]);
  assert.deepEqual([a, b, other], [1, 1, 'x']);
  assert.equal(await singleFlight('k', fn), 2);
});

test('rejections are shared and not cached', async () => {
  const boom = () => Promise.reject(new Error('boom'));
  const first = singleFlight('e', boom);
  assert.equal(singleFlight('e', boom), first);
  await assert.rejects(first, /boom/);
  assert.equal(await singleFlight('e', async () => 1), 1);
});

test('serial queue runs one at a time and survives failures', async () => {
  const queue = createSerialQueue();
  const log: string[] = [];
  const task = (id: string, fail = false) => async () => {
    log.push(`start ${id}`);
    await new Promise((r) => setTimeout(r, 1));
    log.push(`end ${id}`);
    if (fail) throw new Error(id);
  };
  const a = queue(task('a', true));
  const b = queue(task('b'));
  await assert.rejects(a);
  await b;
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b']);
});
