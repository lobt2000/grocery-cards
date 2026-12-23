import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickCardPayload } from '../../src/silpo/cardPicker';

test('top-level cardNumber', () => {
  assert.deepEqual(pickCardPayload({ cardNumber: '2700000123456', personId: 'abc' }), {
    value: '2700000123456',
    field: 'cardNumber',
  });
});

test('never uses personId / memberId', () => {
  assert.equal(pickCardPayload({ personId: 'p-1', memberId: 42, status: 'Active' }), null);
});

test('phone number is not a card', () => {
  assert.equal(pickCardPayload({ phone: { number: '380501112233' }, balance: 10 }), null);
});

test('nested number under a card object is accepted', () => {
  assert.deepEqual(pickCardPayload({ card: { number: 1234567890123 } }), {
    value: '1234567890123',
    field: 'number',
  });
});

test('coupon barcode does not beat the card number', () => {
  assert.deepEqual(
    pickCardPayload({ cardNumber: '111', coupons: [{ barcode: '999' }] }),
    { value: '111', field: 'cardNumber' },
  );
});

test('card barcode preferred over card number', () => {
  assert.deepEqual(pickCardPayload({ loyaltyCard: { cardNumber: '111', barcode: '222' } }), {
    value: '222',
    field: 'barcode',
  });
});

test('generic nested number outside card context is ignored', () => {
  assert.equal(pickCardPayload({ level: { number: 3 } }), null);
});
