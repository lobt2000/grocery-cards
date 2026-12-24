import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildAtbPromoIndex,
  dropEndedTags,
  silpoPromoTargets,
  withMatchPromos,
  withPricePromos,
  type PromoSources,
} from '../../src/sync/saleMatches/attachPromos';
import { dropExpired } from '../../src/components/proposals/logic';
import type { CatalogVariant, OftenBuyPrice, PromoTag, SaleMatch } from '../../src/sync/saleMatches/types';

const tag = (key: string, patch: Partial<PromoTag> = {}): PromoTag => ({
  key,
  label: key,
  where: 'store',
  startDate: null,
  endDate: null,
  note: null,
  ...patch,
});
const sale = (patch: Partial<SaleMatch>) =>
  ({ itemName: 'x', itemNorm: 'x', silpoOnSale: false, atbOnSale: false, ...patch }) as SaleMatch;
const none: PromoSources = { silpo: new Map(), atb: {} };

test('silpo detail dates fill the list tag; missing detail keeps the bare tag', () => {
  const m = sale({
    silpoOnSale: true,
    silpoProductId: '922210',
    silpoPromos: [tag('silpo:only_online', { where: 'online' })],
  });
  const dated = tag('silpo:only_online', { where: 'online', startDate: '2026-12-24', endDate: '2026-12-30' });
  const out = withMatchPromos([m], { silpo: new Map([['922210', [dated]]]), atb: {} });
  assert.equal(out[0].silpoPromos?.[0].endDate, '2026-12-30');
  const same = withMatchPromos([m], none);
  assert.equal(same[0], m);
  assert.equal(same[0].silpoPromos?.[0].endDate, null);
});

test('atb index tags attach by product code', () => {
  const m = sale({ atbOnSale: true, atbProductId: '168789', atbPromos: [] });
  const out = withMatchPromos([m], {
    silpo: new Map(),
    atb: { '168789': [tag('atb:547', { label: 'Суперціна' })] },
  });
  assert.deepEqual(out[0].atbPromos?.map((t) => t.label), ['Суперціна']);
});

test('often prices: variants get their tags, untouched rows keep identity', () => {
  const v = { store: 'atb', name: 'Молоко', productId: '168789', promos: [] } as unknown as CatalogVariant;
  const p = { normName: 'молоко', silpoVariants: [], atbVariants: [v] } as unknown as OftenBuyPrice;
  const q = { normName: 'кефір', silpoVariants: [], atbVariants: [] } as unknown as OftenBuyPrice;
  const prices = new Map([
    ['молоко', p],
    ['кефір', q],
  ]);
  const out = withPricePromos(prices, { silpo: new Map(), atb: { '168789': [tag('atb:547')] } });
  assert.deepEqual(out.get('молоко')?.atbVariants[0].promos?.map((t) => t.key), ['atb:547']);
  assert.equal(out.get('кефір'), q);
  assert.equal(withPricePromos(prices, none), prices);
});

test('index: card group and product card price become one tag', () => {
  const index = buildAtbPromoIndex(
    [
      {
        action: { id: 581, title: 'Ексклюзивна знижка з Карткою АТБ!', endDate: '30.12.2026 00:00:00', description: null },
        products: [{ productCode: 105267, cardPrice: '15.50', isOnlineOnly: false }],
      },
    ],
    '2026-12-24',
  );
  assert.deepEqual(index['105267'].map((t) => [t.key, t.note]), [['atb:581', 'з карткою 15.50 ₴']]);
});

test('targets: only on-sale Silpo ids with tags, deduped, capped', () => {
  const t1 = [tag('silpo:only_online')];
  const rows = [
    sale({ silpoOnSale: true, silpoProductId: '922210', silpoPromos: t1 }),
    sale({ silpoOnSale: true, silpoProductId: '922210', silpoPromos: t1 }),
    sale({ silpoOnSale: false, silpoProductId: '111', silpoPromos: t1 }),
    sale({ silpoOnSale: true, silpoProductId: '222', silpoPromos: [] }),
    sale({ silpoOnSale: true, silpoProductId: '333', silpoPromos: t1 }),
  ];
  assert.deepEqual(silpoPromoTargets(rows, []), ['922210', '333']);
  assert.deepEqual(silpoPromoTargets(rows, [], 1), ['922210']);
});

test('an old cached tag that already ended does not hide a sale the scan still sees', () => {
  const ended = tag('atb:547', { endDate: '2026-12-20' });
  const stale: PromoSources = { silpo: new Map([['922210', [ended]]]), atb: { '333': [ended] } };
  const m = sale({
    atbOnSale: true,
    atbProductId: '333',
    atbPriceCents: 3000,
    silpoOnSale: true,
    silpoProductId: '922210',
    silpoPriceCents: 4000,
  });
  const src = dropEndedTags(stale, '2026-12-24');
  const [row] = dropExpired(withMatchPromos([m], src), '2026-12-24');
  assert.equal(row?.atbOnSale, true);
  assert.equal(row?.silpoOnSale, true);
  // a tag still running is kept
  const live = dropEndedTags({ silpo: new Map(), atb: { '333': [tag('atb:547', { endDate: '2026-12-30' })] } }, '2026-12-24');
  assert.equal(live.atb['333'].length, 1);
});
