import './stubSecureStore';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onCardPayloadChange, secrets } from '../../src/storage/secrets';

test('setAtbCardPayload stamps the refresh time', async () => {
  await secrets.setAtbCardPayload('CODE');
  const at = await secrets.getAtbCardUpdatedAt();
  assert.ok(at != null && Math.abs(at - Date.now()) < 1000);
});

test('clearing the ATB code clears its time and notifies', async () => {
  let calls = 0;
  const off = onCardPayloadChange(() => {
    calls += 1;
  });
  await secrets.setAtbCardPayload('CODE');
  await secrets.setAtbCardPayload(null);
  off();
  assert.equal(await secrets.getAtbCardUpdatedAt(), null);
  assert.equal(calls, 2);
});

test('setSilpoCardPayload notifies once; unsubscribe stops it', async () => {
  let calls = 0;
  const off = onCardPayloadChange(() => {
    calls += 1;
  });
  await secrets.setSilpoCardPayload('4820000000000');
  off();
  await secrets.setSilpoCardPayload('4820000000000');
  assert.equal(calls, 1);
});

test('a throwing listener does not break the setter', async () => {
  const off = onCardPayloadChange(() => {
    throw new Error('boom');
  });
  await assert.doesNotReject(secrets.setSilpoCardPayload('1'));
  off();
});

test('setSilpoCardPayload stamps its refresh time; clearing removes it', async () => {
  await secrets.setSilpoCardPayload('4820000000000');
  const at = await secrets.getSilpoCardUpdatedAt();
  assert.ok(at != null && Math.abs(at - Date.now()) < 1000);
  await secrets.setSilpoCardPayload(null);
  assert.equal(await secrets.getSilpoCardUpdatedAt(), null);
});
