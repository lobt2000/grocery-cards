import './stubExpo';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brandKey, parseProductName } from '../../src/util/productName';
import { scoreProductRelevance } from '../../src/util/productRelevance';

const MUST_MATCH: [string, string][] = [
  ['Молоко Яготинське 2,5% 900г', 'Молоко «Яготинське» пастеризоване 2.5 % 900 г'],
  ['Молоко 2,5% 0.9л', 'Молоко Галичина 2,6% 900 мл'],
  ['Молоко', 'Молоко Селянське 2,5% 900г'],
  ['Філе куряче охолоджене', 'Філе кур. охол. Наша Ряба'],
  ['Куряче філе', 'Філе куриное охлажденное'],
  ['Сир твердий', 'Сир Комо Голландський твердий 45%'],
  ['Банан', 'Банани, кг'],
  ['Банан', 'Банан бебі'],
  ['Ковбаса Лікарська', 'Ковбаса Лікарська варена'],
  ['Хліб нарізний 600г', 'Хліб Київхліб нарізний, нарізка 600г'],
  ['Моршинська негазована 1,5л', 'Вода мінеральна Моршинська негазована 1.5 л'],
  ['Яйця курячі С1 10 шт', 'Яйця Ясенсвіт С1 10шт'],
  ['Яйця курячі С1 10 шт', 'Яйця курячі С1 20 шт'],
  ['Пиво Львівське світле 0,5л', 'Пиво Львівське світле 4,3% 0.5 л'],
  ['Кефір 2,5% 900г', 'Кефір Яготинський 2,5% 870г'],
  ['Масло вершкове 82% 200г', 'Масло Селянське солодковершкове 82,0% 200 г'],
];

const MUST_NOT_MATCH: [string, string][] = [
  ['Молоко 2,5% 900г', 'Молоко 3,2% 900г'],
  ['Молоко Яготинське ж.2,5', 'Молоко Яготинське 3,2%'],
  ['Молоко 2,5 900г', 'Молоко 1% 900г'],
  ['Молоко', 'Молоко згущене з цукром'],
  ['Молоко', 'Молоко кокосове'],
  ['Молоко', 'Шоколад молочний'],
  ['Молоко', 'Печиво з молоком'],
  ['Молоко 900г', 'Молоко 2л'],
  ['Молоко Яготинське 2,5%', 'Молоко Селянське 2,5%'],
  ['Молоко Яготинське 2,5% 900г', 'Молоко'],
  ['Молоко безлактозне 2,5%', 'Молоко 2,5%'],
  ['Кефір', 'Кефірний напій полуниця'],
  ['Сир твердий', 'Сирок глазурований ванільний'],
  ['Сир твердий', 'Сир кисломолочний 5%'],
  ['Сир кисломолочний', 'Сир плавлений'],
  ['Філе куряче охолоджене', 'Гомілка куряча охолоджена'],
  ['Філе куряче охолоджене', 'Стегно куряче'],
  ['Філе куряче', 'Філе індиче'],
  ['Філе куряче', 'Філе куряче копчене'],
  ['Філе куряче', 'Філе куряче заморожене'],
  ['Пиво світле 0,5л', 'Пиво безалкогольне світле 0,5л'],
  ['Пиво Львівське 0,5л', 'Пиво Чернігівське 0,5л'],
  ['Банан', 'Пюре банан дитяче'],
  ['Банан', 'Йогурт з бананом'],
  ['Банан', 'Сік банановий'],
  ['Моршинська негазована', 'Моршинська сильногазована'],
  ['Моршинська', 'Напій Моршинська лимон'],
  ['Сметана 20%', 'Вершки 20%'],
  ['Ковбаса Лікарська', 'Ковбаса Лікарська копчена'],
];

for (const [a, b] of MUST_MATCH) {
  test(`match: ${a} ~ ${b}`, () => {
    const r = scoreProductRelevance(a, b);
    assert.ok(r.ok && r.score >= 40, `rejected: ${r.reason} ${r.score}`);
  });
}
for (const [a, b] of MUST_NOT_MATCH) {
  test(`no match: ${a} !~ ${b}`, () => {
    const r = scoreProductRelevance(a, b);
    assert.equal(r.ok, false, `accepted with ${r.score}`);
  });
}

test('ranking: same pack count beats a different one', () => {
  const same = scoreProductRelevance('Яйця С1 10 шт', 'Яйця Ясенсвіт С1 10 шт');
  const other = scoreProductRelevance('Яйця С1 10 шт', 'Яйця Ясенсвіт С1 20 шт');
  assert.ok(same.score > other.score);
});

test('ranking: identical name scores 100, a bare query scores low', () => {
  assert.equal(scoreProductRelevance('Молоко 2,5%', 'молоко 2,5 %').score, 100);
  assert.ok(scoreProductRelevance('Молоко', 'Молоко Селянське особливе 2,5% 900г').score < 90);
});

test('parse: percent, volume, weight, count', () => {
  const p = (s: string) => parseProductName(s);
  assert.equal(p('Молоко 2,5% 0.9л').fatPct, 2.5);
  assert.equal(p('Молоко 2.5 % 900 мл').fatPct, 2.5);
  assert.equal(p('Молоко 2,5% 0.9л').volumeMl, 900);
  assert.equal(p('Молоко 900 мл').volumeMl, 900);
  assert.equal(p('Цукор 1 кг').weightG, 1000);
  assert.equal(p('Сир 200г').weightG, 200);
  assert.equal(p('Яйця 10 шт').count, 10);
  assert.equal(p('Пиво 6х0,5л').volumeMl, 3000);
  assert.equal(p('Банани кг').weightG, null);
  assert.equal(p('Ковбаса за 100 г').weightG, null);
});

test('parse: brand, flags, abbreviations', () => {
  const p = parseProductName('Молоко ж.2,6 пастер. безлактозне Яготинське');
  assert.equal(p.fatPct, 2.6);
  assert.equal(p.brand, brandKey('Яготинське'));
  assert.equal(p.flags.lactoseFree, true);
  assert.ok(p.tokens.includes('пастеризоване'));
  assert.equal(parseProductName('Філе куряче с/м').flags.frozen, true);
});
