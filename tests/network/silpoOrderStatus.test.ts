/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCancelledOrder, orderStatuses } from '../../src/silpo/orderStatus';

test('cancelled orders in any of the likely shapes', () => {
  for (const o of [
    { status: 'canceled' },
    { status: 'CANCELLED_BY_CLIENT' },
    { orderStatus: 'Скасовано' },
    { statusName: 'Відмінено покупцем' },
    { state: { code: 'x', name: 'Замовлення скасоване' } },
    { isCanceled: true },
    { canceledAt: '2024-02-04T15:48:00' },
  ]) {
    assert.equal(isCancelledOrder(o), true, JSON.stringify(o));
  }
});

test('real purchases are kept', () => {
  for (const o of [
    {},
    null,
    { status: 'delivered' },
    { status: 'Виконано', isCanceled: false, canceledAt: null, cancellationReason: null },
    { status: 3 },
    { status: 'not_cancelled' },
    { comment: 'скасувати не можна', canCancel: true },
    { sumReg: 100, chequeId: 1, createdAt: '2026-12-31' },
  ]) {
    assert.equal(isCancelledOrder(o), false, JSON.stringify(o));
  }
});

test('statuses for diagnostics', () => {
  assert.deepEqual(orderStatuses({ status: { id: 4, name: 'Доставлено' }, orderState: 7, total: 5 }), ['Доставлено', '7']);
});
