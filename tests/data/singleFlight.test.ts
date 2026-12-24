/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBackoff, createCoalescer, createSerialQueue, singleFlight } from '../../src/util/singleFlight';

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

test('createCoalescer: calls during a run collapse into one trailing run', async () => {
  let runs = 0;
  let release!: () => void;
  const run = createCoalescer(async () => {
    runs += 1;
    if (runs === 1) await new Promise<void>((r) => (release = r));
  });
  const first = run();
  const a = run();
  const b = run();
  assert.equal(runs, 1);
  release();
  await Promise.all([first, a, b]);
  assert.equal(runs, 2); // one trailing run sees the latest state, not one per call
  await run();
  assert.equal(runs, 3);
});

test('createCoalescer: a failing run does not block the next', async () => {
  let runs = 0;
  const run = createCoalescer(async () => {
    runs += 1;
    if (runs === 1) throw new Error('boom');
  });
  await assert.rejects(run());
  await run();
  assert.equal(runs, 2);
});

test('backoff: a failed key waits out the delay; success clears it', () => {
  const backoff = createBackoff(10_000);
  assert.equal(backoff.blocked('a', 0), false);
  backoff.fail('a', 1_000);
  assert.equal(backoff.blocked('a', 5_000), true);
  assert.equal(backoff.blocked('b', 5_000), false);
  assert.equal(backoff.blocked('a', 11_000), false);
  backoff.fail('a', 20_000);
  backoff.ok('a');
  assert.equal(backoff.blocked('a', 21_000), false);
});
