import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  discountPercent,
  promoDateText,
  purchasesLine,
  refreshFailedText,
  salesEmptyText,
  salesStatusText,
  soonestTag,
  updatedText,
  variantMeta,
} from '../../src/components/proposals/display';
import type { PromoTag } from '../../src/sync/saleMatches/types';
import { pluralUk } from '../../src/util/plural';

const tag = (startDate: string | null, endDate: string | null, key = 'k'): PromoTag => ({
  key,
  label: 'x',
  where: null,
  startDate,
  endDate,
  note: null,
});

test('plural', () => {
  const f = ['покупка', 'покупки', 'покупок'] as const;
  assert.deepEqual(
    [0, 1, 2, 5, 11, 21, 22, 112].map((n) => pluralUk(n, f)),
    ['покупок', 'покупка', 'покупки', 'покупок', 'покупок', 'покупка', 'покупки', 'покупок'],
  );
});

test('purchases line', () => {
  assert.equal(purchasesLine({ receipt_count: 3, last_price_cents: 5590 }), '3 покупки · востаннє 55.90 ₴');
  assert.equal(purchasesLine({ receipt_count: 1, last_price_cents: null }), '1 покупка');
});

test('discount percent', () => {
  assert.equal(discountPercent(6390, 9840), 35);
  assert.equal(discountPercent(9840, 9840), null);
  assert.equal(discountPercent(6390, null), null);
});

test('promo dates', () => {
  assert.equal(promoDateText(tag('2026-12-24', '2026-12-30'), '2026-12-24'), '24.12–30.12 · ще 6 днів');
  assert.equal(promoDateText(tag(null, '2027-01-06'), '2026-12-24'), 'до 06.01 · ще 13 днів');
  assert.equal(promoDateText(tag(null, '2026-12-25'), '2026-12-24'), 'до 25.12 · ще 1 день');
  assert.equal(promoDateText(tag(null, '2026-12-24'), '2026-12-24'), 'до 24.12 · останній день');
  assert.equal(promoDateText(tag(null, '2026-12-23'), '2026-12-24'), null);
  assert.equal(promoDateText(tag(null, null), '2026-12-24'), null);
});

test('soonest tag: earliest end among those not ended', () => {
  const tags = [tag(null, '2026-12-23', 'a'), tag(null, null, 'b'), tag(null, '2026-12-30', 'c'), tag(null, '2026-12-26', 'd')];
  assert.equal(soonestTag(tags, '2026-12-24')?.key, 'd');
  assert.equal(soonestTag([tag(null, null)], '2026-12-24'), null);
});

test('updated text', () => {
  const now = new Date(2026, 11, 24, 12, 0);
  assert.equal(updatedText(new Date(2026, 11, 24, 10, 22).toISOString(), now), 'Оновлено 10:22');
  assert.equal(updatedText(new Date(2026, 11, 23, 22, 10).toISOString(), now), 'Оновлено вчора 22:10');
  assert.equal(updatedText(new Date(2026, 11, 21, 9, 5).toISOString(), now), 'Оновлено 21.12 09:05');
  assert.equal(updatedText(null, now), null);
  assert.equal(updatedText('garbage', now), null);
});

test('a failed refresh is a plain line, never the raw error', () => {
  assert.equal(refreshFailedText(true), 'Не вдалося оновити — показую попередні дані');
  assert.equal(refreshFailedText(false), 'Не вдалося оновити. Перевірте інтернет і спробуйте ще раз');
});

test('salesStatusText: the first scan says it is searching, not «0 акцій»', () => {
  const now = new Date(2026, 11, 24, 15, 0);
  assert.equal(salesStatusText(null, 0, true, now), 'Шукаю акції…');
  assert.equal(salesStatusText(null, 0, false, now), '0 акцій');
  const saved = new Date(2026, 11, 24, 14, 48).toISOString();
  assert.equal(salesStatusText(saved, 41, true, now), 'Оновлено 14:48 · 41 акція');
  assert.equal(salesStatusText(saved, 0, true, now), 'Оновлено 14:48 · 0 акцій');
});

test('salesEmptyText: searching, nothing found, or hidden by the filter', () => {
  assert.equal(salesEmptyText(true, false), 'Шукаю акції в Сільпо та АТБ… Це може тривати кілька хвилин.');
  assert.match(salesEmptyText(false, false), /^Поки немає акцій/);
  assert.equal(salesEmptyText(true, true), 'Немає акцій за цим фільтром');
  assert.equal(salesEmptyText(false, true), 'Немає акцій за цим фільтром');
});

test('variantMeta: a plain pack price adds no lone «₴» after the brand', () => {
  const plain = { brand: 'Моршинська', byWeight: false, pricedPer100g: false, substitute: false };
  assert.equal(variantMeta(plain, '₴', false), 'Моршинська');
  assert.equal(variantMeta({ ...plain, brand: null }, '₴', false), '');
  assert.equal(variantMeta(plain, '₴/уп.', false), 'Моршинська · ₴/уп.');
  assert.equal(
    variantMeta({ brand: null, byWeight: true, pricedPer100g: true, substitute: true }, '₴/кг', true),
    'вагове · ₴/кг · з ₴/100 г ×10 · акція · інша марка',
  );
});
