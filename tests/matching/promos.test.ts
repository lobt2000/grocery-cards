import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allDatedTagsEnded,
  atbActionTag,
  atbProductTags,
  isOnlineOnly,
  isTagEnded,
  mergeTags,
  parseAtbPeriod,
  silpoDetailTags,
  silpoListTags,
} from '../../src/sync/saleMatches/promos';
import type { PromoTag } from '../../src/sync/saleMatches/types';

// Fixtures: trimmed real responses from 2026-12-24.
const silpoRow = (promotions: { id: string; type: string }[], specialPrices: unknown[] = []) => ({
  externalProductId: 922210,
  promotions,
  specialPrices,
});

test('silpo list: known promo ids become tags, set-type ids are ignored', () => {
  const tags = silpoListTags(
    silpoRow([
      { id: 'only_online', type: 'promo' },
      { id: 'national-cashback', type: 'set' },
    ]),
  );
  assert.deepEqual(tags, [
    {
      key: 'silpo:only_online',
      label: 'Тільки онлайн',
      where: 'online',
      startDate: null,
      endDate: null,
      note: null,
    },
  ]);
});

test('silpo list: unknown promo id is hidden until the detail names it', () => {
  assert.deepEqual(silpoListTags(silpoRow([{ id: 'new-thing', type: 'promo' }])), []);
});

test('silpo list: «Гуртом дешевше» and «Купуй та заощаджуй» notes from specialPrices', () => {
  assert.equal(
    silpoListTags(
      silpoRow([{ id: 'melkoopt', type: 'promo' }], [{ price: 33.9, count: 2, type: 'from' }]),
    )[0].note,
    'від 2 шт — 33.90 ₴',
  );
  assert.equal(
    silpoListTags(
      silpoRow([{ id: 'kupuy_ta_zaoshadjuy', type: 'promo' }], [{ price: 0.19, count: 3, type: 'every' }]),
    )[0].note,
    '3-тя — 0.19 ₴',
  );
});

test('silpo detail: dates, last day is the day before stopAt midnight', () => {
  const [tag] = silpoDetailTags({
    ...silpoRow([{ id: 'cinotyzhyky', type: 'promo' }]),
    promotionsDetails: [
      {
        id: 'cinotyzhyky',
        name: 'Цінотижики',
        type: 'promo',
        startAt: '2026-12-24T00:00:00+00:00',
        stopAt: '2026-12-31T00:00:00+00:00',
      },
    ],
  });
  assert.deepEqual(tag, {
    key: 'silpo:cinotyzhyky',
    label: 'Цінотижики',
    where: 'store',
    startDate: '2026-12-24',
    endDate: '2026-12-30',
    note: null,
  });
});

test('silpo detail: unknown id takes the detail name, where unknown', () => {
  const [tag] = silpoDetailTags({
    ...silpoRow([]),
    promotionsDetails: [
      {
        id: 'x',
        name: 'Нова акція',
        type: 'promo',
        startAt: '2026-12-20T00:00:00+00:00',
        stopAt: '2026-12-27T12:00:00+00:00',
      },
    ],
  });
  assert.equal(tag.label, 'Нова акція');
  assert.equal(tag.where, null);
  assert.equal(tag.endDate, '2026-12-27'); // not midnight → same day
});

test('atb period: numeric, month-name and capitalised forms', () => {
  assert.deepEqual(parseAtbPeriod('<p>Акція діє з 25.12.2026 по 26.12.2026 у магазинах АТБ.</p>'), {
    startDate: '2026-12-25',
    endDate: '2026-12-26',
  });
  assert.deepEqual(parseAtbPeriod('Пропозиція діє з 23 до 29 грудня 2026 року включно'), {
    startDate: '2026-12-23',
    endDate: '2026-12-29',
  });
  assert.deepEqual(parseAtbPeriod('З 01.12.2026 до 12.01.2027'), {
    startDate: '2026-12-01',
    endDate: '2027-01-12',
  });
  assert.equal(parseAtbPeriod('Добірка популярних товарів за зниженими цінами'), null);
});

test('atb group: card / app / store labels', () => {
  const at = (title: string) =>
    atbActionTag({ id: 1, title, endDate: '06.01.2027 00:00:00', description: null }, '2026-12-24');
  const card = at('Ексклюзивна знижка з Карткою АТБ!');
  assert.deepEqual([card.label, card.where], ['З карткою АТБ', 'card']);
  const app = at('Знижки -10% з програмою лояльності АТБ');
  assert.deepEqual([app.label, app.where], ['−10% з додатком АТБ', 'app']);
  const store = at('Суперціна');
  assert.deepEqual([store.label, store.where, store.key, store.endDate], [
    'Суперціна',
    'store',
    'atb:1',
    '2027-01-06',
  ]);
  assert.equal(at('Pepsi 2 л за вигідною ціною!').label, 'Pepsi 2 л за вигідною ціною');
});

test('atb group: current description period wins, stale one falls back to endDate', () => {
  const pepsi = atbActionTag(
    {
      id: 595,
      title: 'Pepsi',
      endDate: '27.12.2026 00:00:00',
      description: 'Акція діє з 25.12.2026 по 26.12.2026',
    },
    '2026-12-24',
  );
  assert.deepEqual([pepsi.startDate, pepsi.endDate], ['2026-12-25', '2026-12-26']);
  const card = atbActionTag(
    {
      id: 581,
      title: 'Ексклюзивна знижка з Карткою АТБ!',
      endDate: '30.12.2026 00:00:00',
      description: 'з 02.12.2026 по 08.12.2026',
    },
    '2026-12-24',
  );
  assert.deepEqual([card.startDate, card.endDate], [null, '2026-12-30']);
});

test('atb product flags: card price and online-only', () => {
  assert.deepEqual(
    atbProductTags({ cardPrice: '15.50', isOnlineOnly: false }).map((t) => [t.key, t.where, t.note]),
    [['atb:card', 'card', 'з карткою 15.50 ₴']],
  );
  assert.deepEqual(
    atbProductTags({ cardPrice: 0, isOnlineOnly: true }).map((t) => [t.key, t.where]),
    [['atb:online', 'online']],
  );
  assert.deepEqual(atbProductTags({ cardPrice: 0, isOnlineOnly: false }), []);
});

test('mergeTags: same key keeps one tag and fills its dates', () => {
  const bare = silpoListTags(silpoRow([{ id: 'only_online', type: 'promo' }]));
  const dated = [{ ...bare[0], startDate: '2026-12-24', endDate: '2026-12-30' }];
  assert.deepEqual(mergeTags(bare, dated), dated);
});

test('ended tags, online-only', () => {
  const tag = (endDate: string | null, where: PromoTag['where'] = 'store'): PromoTag => ({
    key: endDate ?? 'x',
    label: 'x',
    where,
    startDate: null,
    endDate,
    note: null,
  });
  assert.equal(isTagEnded(tag('2026-12-23'), '2026-12-24'), true);
  assert.equal(isTagEnded(tag('2026-12-24'), '2026-12-24'), false);
  assert.equal(allDatedTagsEnded([tag('2026-12-23'), tag(null)], '2026-12-24'), true);
  assert.equal(allDatedTagsEnded([tag(null)], '2026-12-24'), false);
  assert.equal(allDatedTagsEnded([tag('2026-12-23'), tag('2026-12-31')], '2026-12-24'), false);
  assert.equal(isOnlineOnly([tag(null, 'store'), tag(null, 'online')]), true);
  assert.equal(isOnlineOnly([tag(null, 'app')]), false);
});

test('mergeTags: a card group and the product card price become one tag, in any order', () => {
  const cardPrice: PromoTag = {
    key: 'atb:card', label: 'З карткою АТБ', where: 'card', startDate: null, endDate: null, note: 'з карткою 15.50 ₴',
  };
  const group: PromoTag = {
    key: 'atb:581', label: 'З карткою АТБ', where: 'card', startDate: '2026-12-24', endDate: '2026-12-30', note: null,
  };
  for (const merged of [mergeTags([cardPrice], [group]), mergeTags([group], [cardPrice])]) {
    assert.deepEqual(merged, [{ ...group, note: 'з карткою 15.50 ₴' }]);
  }
  assert.deepEqual(mergeTags([cardPrice]), [cardPrice]);
});
