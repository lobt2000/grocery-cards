import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyFlagAction,
  applyPicks,
  canChoose,
  filterItems,
  oftenSlot,
  pickKey,
  createGeneration,
  dropExpired,
  effectiveVerdict,
  filterSales,
  applyLinks,
  isMaybeMatch,
  saveLine,
  verdictKey,
  visibleSales,
  type OftenItem,
  type Verdict,
} from '../../src/components/proposals/logic';
import type { ProductLink } from '../../src/sync/saleMatches/links';
import type { CatalogVariant, OftenBuyPrice, SaleMatch } from '../../src/sync/saleMatches/types';

const match = (patch: Partial<SaleMatch> = {}) =>
  ({
    itemName: 'Молоко',
    itemNorm: 'молоко',
    lastPriceCents: 5000,
    silpoOnSale: true,
    silpoPriceCents: 4000,
    silpoExternalKey: 's1',
    atbOnSale: true,
    atbPriceCents: 3000,
    atbExternalKey: 'a1',
    ...patch,
  }) as SaleMatch;

const variant = (externalKey: string, patch: Partial<CatalogVariant> = {}) =>
  ({ store: 'silpo', name: externalKey, externalKey, ...patch }) as CatalogVariant;

const overridesOf = (...entries: [string, Verdict][]) => new Map(entries);

test('generation: a newer request makes the older one stale', () => {
  const gen = createGeneration();
  const first = gen.next();
  assert.equal(gen.isCurrent(first), true);
  const second = gen.next();
  assert.equal(gen.isCurrent(first), false);
  assert.equal(gen.isCurrent(second), true);
});

test('override beats data, including undo of a confirmed match', () => {
  const key = verdictKey('молоко', 'silpo', 's1');
  assert.equal(effectiveVerdict(new Map(), 'молоко', 'silpo', 's1', true), 'confirmed');
  assert.equal(effectiveVerdict(overridesOf([key, null]), 'молоко', 'silpo', 's1', true), null);
});

test('maybe badge only for low unconfirmed confidence', () => {
  assert.equal(isMaybeMatch(0.59, null), true);
  assert.equal(isMaybeMatch(0.6, null), false);
  assert.equal(isMaybeMatch(0.1, 'confirmed'), false);
  assert.equal(isMaybeMatch(null, null), false);
});

test('rejected side disappears; card without any sale is dropped', () => {
  const rows = [match()];
  const atb = verdictKey('молоко', 'atb', 'a1');
  const silpo = verdictKey('молоко', 'silpo', 's1');

  assert.equal(visibleSales(rows, new Map())[0], rows[0]);

  const [one] = visibleSales(rows, overridesOf([atb, 'rejected']));
  assert.equal(one.atbPriceCents, null);
  assert.equal(one.silpoPriceCents, 4000);
  assert.match(saveLine(one) ?? '', /10 ₴ у Сільпо/);

  assert.deepEqual(visibleSales(rows, overridesOf([atb, 'rejected'], [silpo, 'rejected'])), []);
});

const price = (patch: Partial<OftenBuyPrice>) =>
  ({
    normName: 'молоко',
    silpoVariants: [],
    atbVariants: [],
    silpoPriceCents: null,
    atbPriceCents: null,
    ...patch,
  }) as OftenBuyPrice;

const two = [
  variant('v1', { priceCents: 5000 }),
  variant('v2', { priceCents: 3000, substitute: true }),
];

test('often slot: default follows the matcher price, pick overrides, rejection falls back', () => {
  const p = price({ silpoVariants: two, silpoAlternatives: two, silpoPriceCents: 3000 });
  const slot = oftenSlot('молоко', p, 'silpo', new Map(), new Map());
  assert.equal(slot.externalKey, 'v2');
  assert.equal(slot.substitute, true);
  assert.equal(canChoose(slot.alternatives, true), true);

  const picks = new Map([[pickKey('молоко', 'silpo'), two[0]]]);
  assert.equal(oftenSlot('молоко', p, 'silpo', picks, new Map()).priceCents, 5000);

  const rejected = overridesOf([verdictKey('молоко', 'silpo', 'v1'), 'rejected']);
  const after = oftenSlot('молоко', p, 'silpo', picks, rejected);
  assert.equal(after.externalKey, 'v2');
  assert.equal(canChoose(after.alternatives, true), false);
});

test('often slot: all variants rejected shows nothing; bare offer price is kept', () => {
  const p = price({ silpoVariants: [two[0]], silpoPriceCents: 5000 });
  const rejected = overridesOf([verdictKey('молоко', 'silpo', 'v1'), 'rejected']);
  assert.equal(oftenSlot('молоко', p, 'silpo', new Map(), rejected).priceCents, null);
  assert.equal(
    oftenSlot('молоко', price({ atbPriceCents: 900 }), 'atb', new Map(), new Map()).priceCents,
    900,
  );
});

test('picked variant updates the sale slot and savings; weighted uses price per kg', () => {
  const row = match();
  assert.equal(applyPicks(row, new Map(), new Map()), row);
  const listed = match({ silpoAlternatives: two });
  const noV1 = overridesOf([verdictKey('молоко', 'silpo', 'v1'), 'rejected']);
  assert.equal(applyPicks(listed, new Map(), noV1).silpoAlternatives?.length, 1);

  const weighted = variant('a2', {
    store: 'atb',
    byWeight: true,
    priceCents: 200,
    pricePerKgCents: 2000,
    oldPricePerKgCents: 2500,
  });
  const out = applyPicks(row, new Map([[pickKey('молоко', 'atb'), weighted]]), new Map());
  assert.equal(out.atbPriceCents, 2000);
  assert.equal(out.atbUnitLabel, '₴/кг');
  assert.equal(out.atbOnSale, true);
  assert.equal(out.atbExternalKey, 'a2');
  assert.equal(out.atbSubstitute, false);
  assert.match(saveLine(out) ?? '', /30 ₴ у АТБ/);
});

const stat = (name: string, patch: Partial<OftenItem> = {}): OftenItem => ({
  norm_name: name,
  display_name: name,
  receipt_count: 1,
  buy_count: 1,
  last_bought_at: null,
  last_price_cents: null,
  starred_at: null,
  bookmarked_at: null,
  hidden_from_often_at: null,
  ...patch,
});

test('flag actions mirror the database toggles', () => {
  const top = stat('a', { receipt_count: 9 });
  const rare = stat('b', { hidden_from_often_at: 'x' });

  const starred = applyFlagAction([top], [top, rare], 'b', 'star');
  assert.deepEqual(starred.often.map((i) => i.norm_name), ['a', 'b']);
  assert.equal(starred.all[1].hidden_from_often_at, null);

  const marked = applyFlagAction(starred.often, starred.all, 'b', 'bookmark');
  assert.deepEqual(marked.often.map((i) => i.norm_name), ['b', 'a']);

  const unstarred = applyFlagAction(marked.often, marked.all, 'b', 'star');
  assert.equal(unstarred.all[1].bookmarked_at, null);

  const removed = applyFlagAction(marked.often, marked.all, 'b', 'remove');
  assert.deepEqual(removed.often.map((i) => i.norm_name), ['a']);
  assert.equal(removed.all[1].starred_at, null);
  assert.ok(removed.all[1].hidden_from_often_at);
});

test('search matches every word, ignoring case and apostrophes', () => {
  const items = [stat('молоко яготинське 2 5'), stat('мясо куряче')];
  assert.equal(filterItems(items, ''), items);
  assert.equal(filterItems(items, 'Ягот МОЛОКО').length, 1);
  assert.equal(filterItems(items, "м'ясо")[0], items[1]);
  assert.equal(filterItems(items, 'хліб').length, 0);
});

const onlineTag = {
  key: 'silpo:only_online',
  label: 'Тільки онлайн',
  where: 'online' as const,
  startDate: null,
  endDate: null,
  note: null,
};

test('picked variant brings its promo tags and product id to the sale row', () => {
  const v = variant('s2', { priceCents: 3500, promos: [onlineTag], productId: '922210' });
  const out = applyPicks(match(), new Map([[pickKey('молоко', 'silpo'), v]]), new Map());
  assert.deepEqual(out.silpoPromos, [onlineTag]);
  assert.equal(out.silpoProductId, '922210');
});

test('rejected side drops its promo tags and product id', () => {
  const m = match({ silpoPromos: [onlineTag], silpoProductId: '922210' });
  const [row] = visibleSales([m], overridesOf([verdictKey('молоко', 'silpo', 's1'), 'rejected']));
  assert.deepEqual(row.silpoPromos, []);
  assert.equal(row.silpoProductId, null);
});

test('often slot shows the variant promo tags; bare price has none', () => {
  const v = variant('s1', { priceCents: 4000, promos: [onlineTag], productId: '922210' });
  const slot = oftenSlot('молоко', price({ silpoVariants: [v], silpoPriceCents: 4000 }), 'silpo', new Map(), new Map());
  assert.deepEqual(slot.promos, [onlineTag]);
  assert.equal(slot.productId, '922210');
  const bare = oftenSlot('молоко', price({ silpoPriceCents: 4000 }), 'silpo', new Map(), new Map());
  assert.deepEqual(bare.promos, []);
  assert.equal(bare.productId, null);
});

const ended = { ...onlineTag, key: 'silpo:cinotyzhyky', where: 'store' as const, endDate: '2026-12-23' };
const running = { ...ended, endDate: '2026-12-30' };
const appTag = { ...onlineTag, key: 'silpo:cinodidjiky', where: 'app' as const };

test('expired: a side whose dated tags all ended stops being a sale', () => {
  const m = match({ silpoPromos: [ended], silpoOldPriceCents: 4500, bestShop: 'silpo' });
  const [row] = dropExpired([m], '2026-12-24');
  assert.equal(row.silpoOnSale, false);
  assert.equal(row.silpoPriceCents, 4500);
  assert.equal(row.silpoOldPriceCents, null);
  assert.equal(row.bestShop, null);
  assert.equal(row.atbOnSale, true);
  assert.deepEqual(row.silpoPromos, [ended]);
});

test('expired: a card with no sale left is removed; untouched rows keep identity', () => {
  const gone = match({ silpoPromos: [ended], atbOnSale: false });
  const live = match({ silpoPromos: [ended, running] });
  const plain = match();
  const out = dropExpired([gone, live, plain], '2026-12-24');
  assert.equal(out.length, 2);
  assert.equal(out[0], live);
  assert.equal(out[1], plain);
});

test('filter by store', () => {
  const silpoOnly = match({ atbOnSale: false });
  const both = match();
  assert.deepEqual(filterSales([silpoOnly, both], { store: 'atb', inStore: false }), [both]);
  assert.deepEqual(filterSales([silpoOnly, both], { store: 'all', inStore: false }), [silpoOnly, both]);
});

test('in-store filter drops online-only sales, keeps app sales', () => {
  const online = match({ atbOnSale: false, silpoPromos: [onlineTag] });
  const app = match({ atbOnSale: false, silpoPromos: [appTag] });
  const mixed = match({ silpoPromos: [onlineTag] });
  assert.deepEqual(filterSales([online, app, mixed], { store: 'all', inStore: true }), [app, mixed]);
  assert.deepEqual(filterSales([online, app, mixed], { store: 'silpo', inStore: true }), [app]);
});

test('savings line says when the cheapest sale is online only', () => {
  const m = match({ atbOnSale: false, silpoPromos: [onlineTag] });
  assert.match(saveLine(m) ?? '', /у Сільпо \(лише онлайн\)/);
});

test('saved list: stored verdicts apply after a restart', () => {
  const links: ProductLink[] = [
    { itemNorm: 'молоко', store: 'silpo', externalKey: 's1', verdict: 'rejected' },
    { itemNorm: 'молоко', store: 'atb', externalKey: 'a1', verdict: 'confirmed' },
  ];
  const [row] = applyLinks([match()], links);
  assert.equal(row.silpoOnSale, false);
  assert.equal(row.silpoExternalKey, null);
  assert.equal(row.atbOnSale, true);
  assert.equal(row.atbConfirmed, true);
});

test('saved list: a ✓ cleared after the list was saved stays cleared', () => {
  const saved = match({ silpoConfirmed: true });
  const [row] = applyLinks([saved], []);
  assert.equal(row.silpoConfirmed, false);
  assert.equal(effectiveVerdict(new Map(), 'молоко', 'silpo', 's1', row.silpoConfirmed), null);
});

test('saved list: rejected alternatives go, a row with no sale left goes, untouched rows are kept as is', () => {
  const alts = [variant('s2'), variant('s3')];
  const links: ProductLink[] = [
    { itemNorm: 'молоко', store: 'silpo', externalKey: 's2', verdict: 'rejected' },
    { itemNorm: 'хліб', store: 'atb', externalKey: 'a1', verdict: 'rejected' },
  ];
  const plain = match({ itemNorm: 'сир' });
  const out = applyLinks(
    [match({ silpoAlternatives: alts }), match({ itemNorm: 'хліб', silpoOnSale: false }), plain],
    links,
  );
  assert.deepEqual(out[0].silpoAlternatives, [alts[1]]);
  assert.equal(out.length, 2);
  assert.equal(out[1], plain);
});
