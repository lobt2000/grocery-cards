/**
 * Regression pairs taken from the live Silpo and ATB catalogs (Dec 2026).
 * ATB writes «Молоко 0,9 кг Яготинське 2,6%»; Silpo writes «Молоко «Ферма» 2,5%» and keeps the
 * pack size in `displayRatio`. Hit brands come from the catalog `brand` / `brandTitle` field.
 */
import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookupSilpoVariantsBatch, searchSilpoEcom, silpoLookupKey, withPackSize } from '../../src/silpo/catalog';
import { buildLinkIndex } from '../../src/sync/saleMatches/links';
import { compareQuotes, quoteOf } from '../../src/sync/saleMatches/price';
import { rankHits } from '../../src/sync/saleMatches/rank';
import type { CatalogHit } from '../../src/sync/saleMatches/types';
import { clearBrandLexicon, rememberBrand } from '../../src/util/brandLexicon';
import { brandKey, fixScripts, parseProductName } from '../../src/util/productName';
import { expandSearchQueries, incompatibility, scoreProductRelevance } from '../../src/util/productRelevance';
import { catalogHitAcceptable, exclusiveStoreForName, stripExclusiveBrand } from '../../src/util/storeBrands';

type Pair = [query: string, hit: string, hitBrand?: string];

const MUST_MATCH: Pair[] = [
  ['Молоко 0,84 кг Ферма 2,5%', 'Молоко «Ферма» ультрапастеризоване 2,5% 900г', 'Ферма'],
  ['Кефір 0,9 кг Яготинський 2,5%', 'Кефір «Яготинський» 2,5%, пляшка 850г', 'Яготинське'],
  ['Сметана 300 г Яготинська 15% п/стакан', 'Сметана Яготинська 15% стакан 300г', 'Яготинське'],
  ['Яйце куряче 10 шт Квочка 1 категорія фас', 'Яйця курячі С1 «Квочка» 10шт', 'Квочка'],
  ['Масло 180 г Яготинське солодковершкове екстра 82,5% фольга', 'Масло солодковершкове «Яготинське» екстра 82,5% 180г', 'Яготинське'],
  ['Молоко 0,87 кг ПростоНаше Українське пастеризоване 2,5% п/бут', 'Молоко пастеризоване ПростоНаше 2,5%, пляшка 870г', 'Простонаше'],
  ['Ряжанка 0,75 кг ПростоНаше 3,2% п/бут', 'Ряжанка ПростоНаше 3,2% 750г', 'ПРОСТОНАШЕ'],
  ['Йогурт 280г Дольче Полуниця 3,2%', 'Йогурт «Дольче» полуниця 3,2% 280г', 'Дольче'],
  ['Йогурт 115 г Ростишка Банан 2%', 'Йогурт Ростишка банан 2%, стакан 115г', 'Ростишка'],
  ['Вода 1,5л Моршинська мінеральна негазована', 'Вода мінеральна «Моршинська» негазована 1,5л', 'Моршинська'],
  ['Молоко безлактозне 950г Яготинське для дітей 2,5%', 'Молоко безлактозне «Яготинське для дітей» 2,5% 950г', 'Яготинське для дітей'],
  ['Хліб 400 г Цар хліб Ризький половинка нарізаний', 'Хліб «Цар Хліб» Ризький половинка нарізаний 400г', 'Цар-Хліб'],
  ['Кефір 0,87 кг Галичина Карпатський нежирний', 'Кефір Галичина Карпатський 0,05% 870г', 'Галичина'],
  ['Банан', 'Банан', undefined],
  ['Пиво 0,5 л Stella Artois', 'Пиво Stella Artois з/б 0,5л', 'Stella Artois'],
  ['Вода 1,25л Боржомі мінеральна сильногазована', 'Вода мінеральна Borjomi сильногазована 1,25л', 'Borjomi'],
  ['Ковбаса Премія Брауншвейгська с/к нарізка 80г', 'Ковбаса Brunswick Брауншвейгська с/к 80г', 'PREMIA'],
  ['Суміш овочева 400г Гавайська швидкозаморожена', 'Суміш овочева «Рудь» Гавайська заморожена 400г', 'Рудь'],
];

const MUST_NOT_MATCH: Pair[] = [
  // Silpo pack size from displayRatio now gates
  ['Кефір 420г Галичина 2,5%', 'Кефір «Галичина» «Карпатський» 2,5% 250г', 'Галичина'],
  ['Ряжанка 450 г Яготинська 3,2% п/бут', 'Ряжанка Яготинська 3,2% пляшка 750г', 'Яготинське'],
  // The type word is not the product's head noun
  ['Молоко 0,9 кг', 'Тістечка Горішки зі згущеним молоком 290г', 'Власна Кондитерська'],
  ['Молоко 2,5%', 'Рулет бісквітний 175г Своя Лінія молоко', 'Своя Лінія'],
  ['Банан', 'Коктейль молочний «Яготинський для дітей» банан 2,5%', 'Яготинське для дітей'],
  ['Батон 50г шоколадний з начинкою', 'Шоколадний батончик Snickers зі смаженим арахісом 50г', 'Snickers'],
  ['Кальмар фарширований', 'Фарш 0,5 кг Глобино свинячий охолоджений газ/упак', 'Глобино'],
  ['Полуниця з вершками', 'Вершки 0,5 кг Яготинські 10%', 'Яготинський'],
  ['Білок яєчний курячий «Ясенсвіт» пастеризований', 'Яйце куряче 10 шт Ясенсвіт Справжні велетні вища категорія фас', 'Ясенсвіт'],
  ['Хліб 400 г Цар хліб Ризький', 'Лаваш «Цар Хліб» «Вірменський» 210г', 'Цар-Хліб'],
  ['Солянка зі свининою в упаковці', 'Рулет Своя лінія зі свинини к/в вак/упак', 'Своя Лінія'],
  ['Сосиска в тісті', 'Сосиски 450г М\'ясна лавка До пюрешки', 'М\'ясна лавка'],
  ['Яйця курячі С1 10 шт', 'Яйце 20 г Kinder Surprise', 'Kinder'],
  // Brand from the catalog field
  ['Сир твердий 150г Комо Сметанковий 50%', 'Сир Piatnica Twoj Smak сметанковий 150г', 'Piatnica'],
  // Flavour and named variety
  ['Йогурт 115 г Ростишка Полуничний 2%', 'Йогурт Ростишка банан 2%, стакан 115г', 'Ростишка'],
  ['Йогурт 280г Дольче Полуниця 3,2%', 'Йогурт «Дольче» персик-маракуйя 3,2% 280г', 'Дольче'],
  ['Кефір 0,9 кг Яготинський 2,5%', 'Кефір Яготинський з бананом 2,5% 900г', 'Яготинське'],
  ['Хліб 400 г Цар хліб Ризький половинка нарізаний', 'Хліб Цар-Хліб Старослов\'янський половинка нарізаний 350г', 'Цар-Хліб'],
  ['Ковбаса 80 г Сервелат с/к нарізка', 'Ковбаса «Премія»® Українська с/к в/ґ, нарізка 80г', 'Премія'],
  ['Ковбаса 420 г Салямі Фінська н/к', 'Ковбаса «Глобино» «Салямі Міланська» н/к в/ґ 420г', 'Глобино'],
  // Fat words and egg grade
  ['Кефір 0,87 кг Галичина Карпатський нежирний', 'Кефір «Галичина» «Карпатський» 1% 870г', 'Галичина'],
  ['Яйце куряче 10 шт Квочка 1 категорія фас', 'Яйця курячі «Квочка» XL відбірні СВ 10шт', 'Квочка'],
];

for (const [q, h, brand] of MUST_MATCH) {
  test(`cross-shop match: ${q} ~ ${h}`, () => {
    const r = scoreProductRelevance(q, h, { hitBrand: brand });
    assert.ok(r.ok && r.score >= 40, `rejected: ${r.reason}`);
  });
}
for (const [q, h, brand] of MUST_NOT_MATCH) {
  test(`cross-shop no match: ${q} !~ ${h}`, () => {
    const r = scoreProductRelevance(q, h, { hitBrand: brand });
    assert.equal(r.ok, false, `accepted with ${r.score}`);
  });
}

test('parse: head noun, quotes and brand words do not set the type', () => {
  assert.equal(parseProductName('Тістечка Горішки зі згущеним молоком').type, 'pastry');
  assert.equal(parseProductName('Лаваш «Цар Хліб» «Вірменський»').type, 'lavash');
  assert.equal(parseProductName('Хліб 400 г Цар хліб Ризький', 'Цар хліб').type, 'bread');
  assert.equal(parseProductName('Слайси РябChick з філе курячі сушені').type, null);
  assert.equal(parseProductName('Курячий фарш із філе подрібнений').type, 'mince');
  assert.equal(parseProductName('Яйце 20 г Kinder Joy').type, 'chocolate_egg');
  assert.equal(parseProductName('Сосиска в тісті').type, 'pastry');
});

test('parse: skim fat, egg grade, flavours', () => {
  assert.equal(parseProductName('Кефір Галичина нежирний').fatPct, 0);
  assert.equal(parseProductName('Яйце куряче 10 шт Квочка 1 категорія фас').grade, 'c1');
  assert.equal(parseProductName('Яйця курячі С1 «Квочка»').grade, 'c1');
  assert.equal(parseProductName('Яйце куряче 10 шт Своя лінія вища категорія фас').grade, 'c0');
  assert.deepEqual(parseProductName('Йогурт Ростишка Полуничний 2%').flavors, ['strawberry']);
  assert.deepEqual(parseProductName('Йогурт Дольче персик-маракуйя').flavors, ['passion_fruit', 'peach']);
  assert.deepEqual(parseProductName('Банан бебі').flavors, []);
});

test('brand key: spelling variants and countries', () => {
  assert.equal(brandKey('Яготинський'), brandKey('Яготинське'));
  assert.equal(brandKey('Яготинська'), brandKey('Яготинське'));
  assert.equal(brandKey('ПРОСТОНАШЕ'), brandKey('Простонаше'));
  assert.equal(brandKey('Еквадор'), null);
  assert.equal(brandKey('Без ТМ'), null);
});

test('brand lexicon: a brand seen in a catalog is recognised in a receipt name', () => {
  clearBrandLexicon();
  const receipt = 'Сир твердий Звенигора Сметанковий 50%';
  const other = 'Сир твердий 160г Комо Сметанковий 50%';
  assert.equal(scoreProductRelevance(receipt, 'Сир Piatnica сметанковий 50%', { hitBrand: 'Piatnica' }).ok, true);
  rememberBrand('Звенигора');
  assert.equal(scoreProductRelevance(receipt, 'Сир Piatnica сметанковий 50%', { hitBrand: 'Piatnica' }).ok, false);
  assert.equal(scoreProductRelevance(receipt, other, { hitBrand: 'Комо' }).ok, false);
  // Country of origin is not a brand
  rememberBrand('Еквадор');
  assert.equal(scoreProductRelevance('Банан', 'Банан', { hitBrand: 'Еквадор' }).ok, true);
  clearBrandLexicon();
});

test('brand lexicon: maker and product line in one name are one brand («Nestle Kit Kat»)', () => {
  clearBrandLexicon();
  rememberBrand('Nestle');
  rememberBrand('Kit Kat');
  const receipt = parseProductName('Батончик 64 г Nestle Kit Kat Chunky King Size м/');
  for (const brand of ['Nestle', 'KitKat', 'Kit Kat']) {
    const hit = parseProductName('Батончик 64 г Nestle Kit Kat Chunky King Size', brand);
    assert.equal(incompatibility(receipt, hit), null, `ATB brand field «${brand}»`);
  }
  // Another maker is still another brand
  const twix = parseProductName('Батончик 64 г Mars Twix Chunky King Size', 'Mars');
  assert.equal(incompatibility(receipt, twix), 'brand-mismatch');
  clearBrandLexicon();
});

test('silpo: pack size comes from displayRatio, not for weighted goods', () => {
  assert.equal(withPackSize('Молоко «Ферма» 2,5%', { ratio: 'шт', displayRatio: '900г' }), 'Молоко «Ферма» 2,5% 900г');
  assert.equal(withPackSize('Банан', { ratio: 'кг', displayRatio: '100г' }), 'Банан');
  assert.equal(withPackSize('Пиво 0,5л', { ratio: 'шт', displayRatio: '0,5л' }), 'Пиво 0,5л');
  assert.equal(parseProductName(withPackSize('Кефір', { ratio: 'шт', displayRatio: '4*100г' })).weightG, 400);
  assert.equal(parseProductName(withPackSize('Яйця', { ratio: 'шт', displayRatio: '15шт/уп' })).count, 15);
});

test('silpo: catalog hit carries the pack size, so per-kg comparison with ATB works', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        items: [{ title: 'Молоко «Ферма» ультрапастеризоване 2,5%', brandTitle: 'Ферма', price: 60, ratio: 'шт', displayRatio: '900г' }],
      }),
    );
  try {
    const [hit] = await searchSilpoEcom('Молоко Ферма 2,5%');
    assert.equal(hit.name, 'Молоко «Ферма» ультрапастеризоване 2,5% 900г');
    assert.equal(hit.byWeight, false);
    const silpo = quoteOf(hit.name, hit.priceCents, hit.byWeight, hit.pricePerKgCents)!;
    const atb = quoteOf('Молоко 2 кг Щоденний збір 2,5%', 12500, false, null)!;
    // 60 ₴ / 0.9 кг = 66.7 ₴/кг is dearer than 125 ₴ / 2 кг = 62.5 ₴/кг
    assert.ok(compareQuotes(silpo, atb)! > 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('private labels: ATB «Власна марка» brands and Silpo own brands', () => {
  for (const name of ['Молоко 2 кг Щоденний збір 2,5%', 'Вареники 400 г День у День з сиром', 'Пельмені Шеф-Кухар 800г']) {
    assert.equal(exclusiveStoreForName(name), 'atb', name);
  }
  assert.equal(exclusiveStoreForName('Яйце куряче Сільпо Різдво'), 'silpo');
  assert.equal(exclusiveStoreForName('Торт «Наполеон» Власна Кондитерська'), 'silpo');
  assert.equal(exclusiveStoreForName('Ковбаса Глобино Салямі'), null);
  assert.equal(stripExclusiveBrand('Пельмені Шеф-Кухар 800г'), 'Пельмені 800г');
});

const silpoHit = (name: string, brand: string | null): CatalogHit => ({
  store: 'silpo', name, brand, priceCents: 25000, oldPriceCents: null, productKeys: [], onSale: false,
  imageUrl: null, unitLabel: '₴/кг', pricePerKgCents: 25000, oldPricePerKgCents: null, byWeight: true,
  pricedPer100g: false, shelfPer100gCents: null,
});

test('strict brand not sold in this chain: other brand is accepted as a substitute', () => {
  const query = 'Філе куряче Наша Ряба охолоджене упаковка';
  const hit = 'Філе куряче «Епікур» охолоджене, малий лоток';
  const accept = (ignoreBrand: boolean) =>
    catalogHitAcceptable({ queryName: query, hitName: hit, hitBrand: 'Епікур', targetStore: 'silpo', ignoreBrand });
  assert.equal(accept(false), false);
  assert.equal(accept(true), true);
  // Brand-ignoring still keeps the other gates
  assert.equal(
    catalogHitAcceptable({ queryName: query, hitName: 'Філе куряче копчене', hitBrand: 'Епікур', targetStore: 'silpo', ignoreBrand: true }),
    false,
  );

  const item = {
    norm_name: 'філе куряче наша ряба охолоджене упаковка', display_name: query, product_key: null,
    receipt_count: 3, silpo_count: 0, atb_count: 3, last_price_cents: 22000,
  };
  const ranked = rankHits(item, [silpoHit(hit, 'Епікур')], buildLinkIndex([]));
  assert.equal(ranked[0].substitute, true);
  const same = rankHits(
    { ...item, display_name: 'Філе куряче Епікур охолоджене' },
    [silpoHit(hit, 'Епікур')],
    buildLinkIndex([]),
  );
  assert.equal(same[0].substitute, false);
});

test('silpo search falls back to another brand only when its own brand is absent', async () => {
  const original = globalThis.fetch;
  const rows = (titles: [string, string][]) =>
    JSON.stringify({ items: titles.map(([title, brandTitle]) => ({ title, brandTitle, price: 250, ratio: 'кг', displayRatio: '100г' })) });
  try {
    globalThis.fetch = async () => new Response(rows([['Філе куряче «Епікур» охолоджене', 'Епікур']]));
    const substitute = await searchSilpoEcom('Філе куряче Наша Ряба охолоджене');
    assert.deepEqual(substitute.map((h) => h.brand), ['Епікур']);

    globalThis.fetch = async () =>
      new Response(rows([['Філе куряче «Епікур» охолоджене', 'Епікур'], ['Філе куряче Галичина охолоджене', 'Галичина']]));
    const same = await searchSilpoEcom('Філе куряче Галичина охолоджене');
    assert.deepEqual(same.map((h) => h.brand), ['Галичина']);
  } finally {
    globalThis.fetch = original;
  }
});

// Receipt lines as they appear in the app (ATB receipt format: «Тип 350 г Бренд … п/ет»)
test('receipts: Silpo «безалкогольний» on soft drinks is not an alcohol mismatch', () => {
  const q = 'Напій 1,25 л Coca-Cola сильногазований ПЕТ';
  assert.equal(scoreProductRelevance(q, 'Напій Coca-Cola безалкогольний сильногазований 1,25л', { hitBrand: 'Coca-Cola' }).ok, true);
  assert.equal(scoreProductRelevance('Пиво Stella Artois 0,5л', 'Пиво Stella Artois безалкогольне 0,5л').ok, false);
});

test('receipts: fresh cucumbers are not pickles; «1 гат» is a grade, not a variety', () => {
  const q = 'Огірки 1 гат';
  assert.equal(scoreProductRelevance(q, 'Огірки', { hitBrand: 'Туреччина' }).ok, true);
  assert.equal(scoreProductRelevance(q, 'Огірки тепличні', { hitBrand: 'Україна' }).ok, true);
  assert.equal(scoreProductRelevance(q, 'Огірки «Премія»® солоні 500г', { hitBrand: 'Премія' }).ok, false);
  assert.equal(scoreProductRelevance(q, 'Огірки 300 г Верес Посольскі пікантні корнішони', { hitBrand: 'Верес' }).ok, false);
  assert.equal(scoreProductRelevance(q, 'Огірки «Ніжин» «По-ніжинськи» консервовані 920г', { hitBrand: 'Ніжин' }).ok, false);
  assert.equal(scoreProductRelevance(q, 'Айран Селянський огірок часник базилік 1,6% 420г', { hitBrand: 'Селянське' }).ok, false);
});

test('receipts: brand guessed from the word after the pack size or from Latin words', () => {
  assert.deepEqual(parseProductName('Батон 350 г Агробізнес нарізаний в/г п/ет').brandGuess, ['агробізнес']);
  assert.deepEqual(parseProductName('Цукерки Nuts Duo з цілими лісовими горіхами').brandGuess, ['nuts', 'duo']);
  assert.deepEqual(parseProductName('Хліб 290г Пшеничний бездріжджовий').brandGuess, []);
  assert.deepEqual(parseProductName('Сік 1 л Томатний відновлений').brandGuess, []);
  assert.equal(parseProductName('Сік 1 л День у день Томатний').brandText, 'день у день');
});

test('receipts: an unknown brand the other chain lacks still yields a same-size substitute', () => {
  const q = 'Батон 350 г Агробізнес нарізаний в/г п/ет';
  const hit = 'Батон Agrola Вінницький нарізний 350г';
  assert.equal(scoreProductRelevance(q, hit, { hitBrand: 'Agrola' }).ok, false);
  assert.equal(scoreProductRelevance(q, hit, { hitBrand: 'Agrola', ignoreBrand: true }).ok, true);
  assert.equal(scoreProductRelevance(q, 'Батон 0,5 кг Цар хліб Нива', { hitBrand: 'Цар хліб', ignoreBrand: true }).ok, false);
});

test('search queries: cleaned per chain, the raw receipt line first', () => {
  const atb = expandSearchQueries('Сік 1 л День у день Томатний відновлений тетра-п', 'atb');
  // 48 chars: an ATB receipt cut mid-word, so the cut word is dropped from the search
  assert.equal(atb[0], 'Сік 1 л День у день Томатний відновлений');
  assert.ok(atb.includes('сік день у день томатний відновлений'));
  assert.ok(atb.includes('сік томатний'));
  const silpo = expandSearchQueries('Хліб 0,6 кг Agrola Особливий нарізаний 1 г п/ет', 'silpo');
  assert.deepEqual(silpo.slice(1, 3), ['agrola', 'хліб особливий']);
  assert.ok(!silpo.some((x) => /(^| )(ет|гат)( |$)/.test(x)));
  assert.deepEqual(expandSearchQueries('Огірки 1 гат', 'atb'), ['Огірки 1 гат', 'огірки']);
  assert.ok(expandSearchQueries('Цукерки Nuts Duo з цілими лісовими горіхами').includes('цукерки горіхами'));
});

test('regressions from the brand-guess and type-window changes', () => {
  // Store-brand stripped: the word after the size is the variety, not a brand
  const cheese = 'Сир твердий 160г Голландський 45%';
  assert.deepEqual(parseProductName(cheese).brandGuess, []);
  assert.equal(scoreProductRelevance(cheese, 'Сир Ферма Фелата мʼякий 45% 180г', { hitBrand: 'Ферма', ignoreBrand: true }).ok, false);
  assert.equal(scoreProductRelevance('Майонез 180г Справжній 67%', 'Майонез Щедро Домашній 67% 190г', { hitBrand: 'Щедро', ignoreBrand: true }).ok, false);
  // Latin brand inside the head does not hide the type
  assert.equal(parseProductName('Крупа 1 кг Attuale гречана ядриця смажена').type, 'buckwheat');
  assert.equal(scoreProductRelevance('Крупа 1 кг Attuale гречана ядриця смажена', 'Крупа Аттуаль гречана ядриця смажена 1000г', { hitBrand: 'Аттуаль', ignoreBrand: true }).ok, true);
  // «солоний» cracker is a recipe, «томат» = «томатний»
  assert.equal(scoreProductRelevance('Крекер 100г Tuc зі смаком сметани та цибулі', 'Крекер Tuc солоний зі сметаною та цибулею 100г', { hitBrand: 'Tuc' }).ok, true);
  assert.equal(scoreProductRelevance('Сік 0,95 л Sandora Томатний з сіллю', 'Сік Galicia Гострий томат з сіллю 1л', { hitBrand: 'Galicia', ignoreBrand: true }).ok, true);
});

// Real receipt lines from the app database (Dec 2026)
test('receipt text: Latin look-alikes inside Cyrillic words, glued words and digits', () => {
  assert.equal(fixScripts('Батон 350 г Агpобізнеc наpізаний в/г п/ет'), 'Батон 350 г Агробізнес нарізаний в/г п/ет');
  assert.equal(fixScripts('Пивo 0,48 л Seth & Riley\'s GARAGE'), 'Пиво 0,48 л Seth & Riley\'s GARAGE');
  assert.equal(fixScripts('Набip пoдаpункoвий 599г Roshen'), 'Набір подарунковий 599г Roshen');
  assert.equal(fixScripts('Напій йогуртний Feels good ProbioActiveГранЕхін1,5'), 'Напій йогуртний Feels good ProbioActive ГранЕхін 1,5');
  assert.equal(parseProductName('Пивo 0,48 л Seth & Riley\'s GARAGE зі').type, 'beer');
  assert.equal(parseProductName('Зaпрaвкa 200г День у День бурякoвo-тoмaтнa дой/п').brand, brandKey('день у день'));
});

test('receipt text: Silpo abbreviations without dots', () => {
  assert.equal(parseProductName('Вода мінеральна Моршинська н/газ').flags.carbonation, 'still');
  assert.equal(
    scoreProductRelevance('Вода мінеральна Моршинська н/газ', 'Вода 1,5л Моршинська мінеральна сильногазована', { hitBrand: 'Моршинська' }).ok,
    false,
  );
  assert.ok(parseProductName('Свинячі реберця PREMIA Party line в марин охол в/у').flags.processing.includes('marinated'));
});

test('receipt text: an ATB line cut at 48 chars still matches the full catalog title', () => {
  const cut = 'Суміш овочева 400 г Своя Лінія Гавайська швидкоз';
  assert.equal(cut.length, 48);
  assert.equal(parseProductName(cut).truncatedTail, 'швидкоз');
  assert.equal(scoreProductRelevance(cut, 'Суміш овочева 400г Своя Лінія Гавайська швидкозаморожена', { hitBrand: 'Своя Лінія' }).ok, true);
  const yogurt = 'Продукт кисломолочний 100 г Актимель лісові ягод';
  assert.equal(scoreProductRelevance(yogurt, 'Продукт кисломолочний 100 г Актимель лісові ягоди 1,5%', { hitBrand: 'Актимель' }).ok, true);
  assert.ok(!expandSearchQueries(cut, 'atb').some((x) => /швидкоз($| )/.test(x)));
});

test('silpo: an ATB receipt barcode finds the exact product, ranked as an exact match', async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    const byCode = url.includes('search=5449000028921');
    const items = byCode
      ? [{ title: 'Напій Coca-Cola безалкогольний сильногазований', brandTitle: 'Coca-Cola', price: 49, ratio: 'шт', displayRatio: '1,25л', externalProductId: 1 }]
      : [];
    return new Response(JSON.stringify({ items }));
  };
  try {
    const lookup = { query: 'Напій 1,25 л Coca-Cola сильногазований ПЕТ', barcode: '5449000028921' };
    const map = await lookupSilpoVariantsBatch([lookup]);
    const hits = map.get(silpoLookupKey(lookup))!;
    assert.equal(hits.length, 1);
    assert.ok(hits[0].productKeys.includes('5449000028921'));
    assert.ok(urls[0].includes('search=5449000028921'));
    const item = {
      norm_name: 'напій 1 25 л coca cola сильногазований пет', display_name: lookup.query, product_key: lookup.barcode,
      receipt_count: 6, silpo_count: 0, atb_count: 6, last_price_cents: 5450,
    };
    const ranked = rankHits(item, hits.map((h) => ({ ...h, store: 'silpo' as const })), buildLinkIndex([]));
    assert.equal(ranked[0].confidence, 1);
    assert.equal(ranked[0].substitute, false);
  } finally {
    globalThis.fetch = original;
  }
});

test('live: rejects a different named salami of the same brand', () => {
    const q = parseProductName('Ковбаса Глобино Салямі Фуршетна в/к в/г');
    for (const h of ['Ковбаса «Глобино» «Салямі Міланська» н/к в/ґ', 'Ковбаса Глобино Салямі Італійська с/к в/ґ 330г']) {
      assert.notEqual(incompatibility(q, parseProductName(h, 'Глобино')), null, h);
    }
  });
test('live: treats white and light toast bread as the same variety', () => {
    const q = parseProductName('Хліб 330 г Кулиничі Тостовий білий з молоком нар');
    const h = parseProductName('Хліб «Премія»® Тостовий світлий нарізаний 350г', 'Премія');
    assert.equal(incompatibility(q, h, { ignoreBrand: true }), null);
  });
test('live: matches glued receipt words', () => {
    const q = parseProductName('Напій йогуртний Feels good ProbioActive малина1,5%');
    const h = parseProductName('Напій йогуртовий Feels good Probio Active малина 1,5% 100г', 'Feels good');
    assert.equal(incompatibility(q, h, { ignoreBrand: true }), null);
  });
test('live: splits a produce grade glued to the number', () => {
    const q = parseProductName('Банан 1гат');
    assert.equal(q.type, 'banana');
    assert.equal(incompatibility(q, parseProductName('Банан')), null);
    assert.equal(incompatibility(parseProductName('Апельсин ваговий 1гат'), parseProductName('Апельсин')), null);
  });
test('live: keeps beer styles apart and frying mixes away from Mexican mixes', () => {
    const wheat = parseProductName('Пиво 0,5 л Berliner Geschichte Hefeweizen');
    assert.notEqual(incompatibility(wheat, parseProductName('Пиво Eichbaum Lager світле з/б 0,5л', 'Eichbaum'), { ignoreBrand: true }), null);
    const wok = parseProductName('Суміш овочева 400 г Своя Лінія для смаження WOK');
    assert.notEqual(incompatibility(wok, parseProductName('Суміш овочева «Рудь» «Мексиканка» для смаження 400г', 'Рудь'), { ignoreBrand: true }), null);
  });
test('live: does not substitute a different seafood pasta', () => {
    const q = parseProductName('Паста 180 г Своя Лінія з кальмаром і креветками');
    const h = parseProductName('Паста з ікри мойви з креветками 180г', 'Санта Бремор');
    assert.notEqual(incompatibility(q, h, { ignoreBrand: true }), null);
  });
