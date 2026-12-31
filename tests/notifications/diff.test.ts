import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSendImmediate, shouldSendDigest } from '../../src/notifications/antiSpam';
import { formatDigestBody, formatImmediateBody } from '../../src/notifications/copy';
import {
  carryOverMissingShops,
  diffSaleSnapshots,
  matchesToSnapshotRows,
} from '../../src/notifications/diff';
import { isSaleNotifyData, SALE_NOTIFY_DATA } from '../../src/notifications/payload';

const base = {
  itemName: 'Молоко',
  productKey: 'pk1' as string | null,
  silpoPriceCents: 4500 as number | null,
  atbPriceCents: null as number | null,
  silpoOnSale: true,
  atbOnSale: false,
};
const bread = { ...base, itemName: 'Хліб', productKey: 'pk2' };

test('snapshot rows', () => {
  assert.deepEqual(matchesToSnapshotRows([base]), [
    { itemKey: 'pk1', name: 'Молоко', silpoSaleCents: 4500, atbSaleCents: null },
  ]);
  assert.equal(matchesToSnapshotRows([{ ...base, productKey: null }])[0].itemKey, 'name:молоко');
  assert.equal(matchesToSnapshotRows([{ ...base, silpoPriceCents: null }])[0].silpoSaleCents, 0);
  const merged = matchesToSnapshotRows([
    base,
    { ...base, silpoOnSale: false, atbOnSale: true, atbPriceCents: 3900 },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].atbSaleCents, 3900);
});

test('diff kinds', () => {
  const prev = matchesToSnapshotRows([base]);
  const price = matchesToSnapshotRows([{ ...base, silpoPriceCents: 4000 }]);
  assert.equal(diffSaleSnapshots(prev, price)[0].kind, 'price');
  const shop = matchesToSnapshotRows([
    { ...base, silpoOnSale: false, atbOnSale: true, atbPriceCents: 3900 },
  ]);
  assert.equal(diffSaleSnapshots(prev, shop)[0].kind, 'shop');
  assert.equal(diffSaleSnapshots([], prev)[0].kind, 'new');
  assert.equal(diffSaleSnapshots(prev, []).length, 0);
  assert.equal(diffSaleSnapshots(prev, prev).length, 0);
});

test('a shop that vanished entirely keeps its previous sales', () => {
  const prev = matchesToSnapshotRows([base, bread]);
  assert.deepEqual(carryOverMissingShops(prev, []), prev);
  // one of two ended: genuine
  const one = matchesToSnapshotRows([base]);
  assert.deepEqual(carryOverMissingShops(prev, one), one);
  // a single previous sale may simply have ended
  assert.deepEqual(carryOverMissingShops(one, []), []);
});

test('known fetch failure carries over even a single sale; success does not', () => {
  const one = matchesToSnapshotRows([base]);
  const field = one[0].silpoSaleCents != null ? 'silpo' : 'atb';
  assert.deepEqual(carryOverMissingShops(one, [], [field]), one);
  assert.deepEqual(carryOverMissingShops(one, [], []), []);
});

test('immediate body', () => {
  const body = formatImmediateBody([
    { itemKey: 'a', name: 'Молоко', silpoSaleCents: 40, atbSaleCents: null, kind: 'new' },
    { itemKey: 'b', name: 'Хліб', silpoSaleCents: null, atbSaleCents: 20, kind: 'new' },
    { itemKey: 'c', name: 'Сир', silpoSaleCents: 10, atbSaleCents: null, kind: 'price' },
  ]);
  assert.equal(body, 'Молоко, Хліб та ще 1');
  const one = { itemKey: 'a', name: 'Сир', atbSaleCents: null, kind: 'new' as const };
  assert.equal(formatImmediateBody([{ ...one, silpoSaleCents: 4550 }]), 'Сир · Сільпо 45.50 ₴');
  assert.equal(formatImmediateBody([{ ...one, silpoSaleCents: 0 }]), 'Сир · Сільпо');
});

test('digest body plurals', () => {
  assert.equal(formatDigestBody(5, ['Молоко']), '5 товарів з вашого списку на акції · Молоко');
  assert.match(formatDigestBody(1, []), /^1 товар /);
  assert.match(formatDigestBody(3, []), /^3 товари /);
  assert.match(formatDigestBody(12, []), /^12 товарів /);
});

test('daily immediate limit', () => {
  assert.deepEqual(canSendImmediate(2, '2026-12-08', '2026-12-08'), {
    ok: true,
    nextCount: 3,
    nextDate: '2026-12-08',
  });
  assert.equal(canSendImmediate(3, '2026-12-08', '2026-12-08').ok, false);
  assert.equal(canSendImmediate(3, '2026-12-07', '2026-12-08').nextCount, 1);
});

test('digest window', () => {
  const due = (time: string, lastDigestDate: string | null = null, onSaleCount = 2) =>
    shouldSendDigest({
      enabled: true,
      now: new Date(`2026-12-08T${time}:00`),
      lastDigestDate,
      onSaleCount,
    });
  assert.equal(due('09:00'), true);
  assert.equal(due('08:30'), true);
  assert.equal(due('10:30'), true);
  assert.equal(due('08:29'), false);
  assert.equal(due('10:31'), false);
  assert.equal(due('09:00', '2026-12-08'), false);
  assert.equal(due('09:00', null, 0), false);
});

test('tap payload', () => {
  assert.equal(isSaleNotifyData(SALE_NOTIFY_DATA), true);
  assert.equal(isSaleNotifyData({}), false);
  assert.equal(isSaleNotifyData(null), false);
});

test('an ended sale or a higher price is not a new sale', () => {
  const both = matchesToSnapshotRows([{ ...base, atbOnSale: true, atbPriceCents: 3900 }]);
  const onlySilpo = matchesToSnapshotRows([base]);
  assert.deepEqual(diffSaleSnapshots(both, onlySilpo), []);
  assert.deepEqual(diffSaleSnapshots(onlySilpo, matchesToSnapshotRows([{ ...base, silpoPriceCents: 5000 }])), []);
  assert.equal(diffSaleSnapshots(onlySilpo, both).length, 1);
});
