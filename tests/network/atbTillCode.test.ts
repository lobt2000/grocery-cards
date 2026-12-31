import '../widget/stubSecureStore';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atbValidity, parseAtbTillCode } from '../../src/atb/tillCode';
import { secrets } from '../../src/storage/secrets';
import { memoryStore } from '../widget/stubSecureStore';

// Made-up code with the shape of a real one: 128 bytes, 28.06.2027, suffix.
const EXPIRES = new Date(2027, 5, 28, 12, 0).getTime();
const CODE = `atb-qr|${Buffer.alloc(128, 7).toString('base64')}|${EXPIRES / 1000}|12A3B4`;
const OLD_PIN = 'AB12'.repeat(16);
const NOW = new Date(2026, 11, 30, 12, 0);

test('parseAtbTillCode reads the official code and ignores pasted whitespace', () => {
  assert.deepEqual(parseAtbTillCode(CODE), { code: CODE, expiresAt: EXPIRES });
  assert.equal(parseAtbTillCode(` ${CODE.slice(0, 60)}\n${CODE.slice(60)} `)?.code, CODE);
});

test('parseAtbTillCode rejects the wallet PIN and other codes', () => {
  for (const v of [OLD_PIN, '4820000000000', '', null, undefined, 'atb-qr|short|1813000000|x', `${CODE}|more`]) {
    assert.equal(parseAtbTillCode(v), null, String(v));
  }
});

test('atbValidity: valid until its day, then expired', () => {
  assert.deepEqual(atbValidity(CODE, NOW), { expired: false, text: 'діє до 28.06.2027' });
  assert.equal(atbValidity(CODE, new Date(EXPIRES + 1))?.expired, true);
  assert.equal(atbValidity(OLD_PIN, NOW), null);
});

test('a wallet PIN saved by an older version is not offered as a till code', async () => {
  memoryStore.set('atb_card_payload', OLD_PIN);
  assert.equal(await secrets.getAtbCardPayload(), null);
  await secrets.setAtbCardPayload(CODE);
  assert.equal(await secrets.getAtbCardPayload(), CODE);
});
