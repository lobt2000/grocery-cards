import '../matching/stubExpo';
import { memoryStore } from '../widget/stubSecureStore';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { fetchAtbLoyaltyCodeWithFreshness } from '../../src/atb/profile';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function run(wallet: () => Response, profile: unknown) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input) => (String(input).includes('wallet') ? wallet() : json(profile));
  try {
    return await fetchAtbLoyaltyCodeWithFreshness();
  } finally {
    globalThis.fetch = original;
  }
}

beforeEach(() => {
  memoryStore.clear();
  memoryStore.set('atb_id_token', 'token');
});

test('ATB: wallet code is saved as fresh, also when it comes as a number', async () => {
  assert.deepEqual(await run(() => json({ result: { barcode: '21123456' } }), {}), { code: '21123456', fresh: true });
  assert.deepEqual(await run(() => json({ result: { barcode: 21123457 } }), {}), { code: '21123457', fresh: true });
});

test('ATB: a failed wallet request never replaces the saved code and is not fresh', async () => {
  memoryStore.set('atb_card_payload', '21123456');
  const got = await run(() => json({}, 500), { barcode: '999999', memberId: 'M-12345' });
  assert.deepEqual(got, { code: '21123456', fresh: false });
  assert.equal(memoryStore.get('atb_card_payload'), '21123456');
});

test('ATB: internal client ids are never shown as a till code', async () => {
  const got = await run(() => json({}, 500), { clientCode: 'C-12345', customerCode: 'X-12345', memberId: 'M-12345' });
  assert.deepEqual(got, { code: null, fresh: false });
});
