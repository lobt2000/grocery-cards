/**
 * Чи це той самий товар: спершу жорсткі умови сумісності, потім ранжування за схожістю.
 * Мета: «банан» ≠ пюре з бананом; свіже філе ≠ вʼялене; 2,5% ≠ 3,2%; негазована ≠ сильногазована.
 */
import { normalizeItemName } from '../db/frequency';
import { lexiconBrand } from './brandLexicon';
import {
  brandKey,
  brandsCompatible,
  isFlavorWord,
  parseProductName,
  stemUk,
  type ProductName,
} from './productName';
import { similarity, type Idf } from './similarity';

export { stemUk };

export type RelevanceResult = {
  ok: boolean;
  score: number;
  reason?: string;
};

export type RelevanceOptions = {
  /** Поле бренду хіта з каталогу. */
  hitBrand?: string | null;
  /** Замінник іншого бренду: бренд не перевіряємо, решта умов діє. */
  ignoreBrand?: boolean;
};

/** Бренди, які в хіті мають бути обовʼязково, якщо вони є в запиті. */
const STRICT_BRANDS = new Set(['моршинська', 'яготинське', 'наша ряба', 'премія'].map((b) => brandKey(b)!));

/** Упаковка й ґатунок: АТБ «п/бут», «м/уп», «вак/упак», «фас», «1 гат»; Сільпо «стакан», «тетра», «лоток». */
const PACKAGING = [
  'фас', 'бут', 'пак', 'упак', 'вак', 'газ', 'ет', 'пет', 'жб', 'уп', 'стакан', 'пляшка', 'фольга', 'лоток',
  'малий', 'ванночка', 'тетра', 'фіна', 'брикет', 'стік', 'дой', 'упакований', 'упаковці', 'упаковка', 'пэт',
  'бутилка', 'гат', 'ґат', 'гатунок', 'ґатунок', 'фасований', 'фасована', 'фасоване',
];
const PACKAGING_STEMS = new Set(PACKAGING.map(stemUk));

/** Ознака «безалкогольний» важлива лише там, де буває алкоголь (Сільпо пише її й на Coca-Cola). */
const ALCOHOL_TYPES = new Set(['beer', 'wine', 'cider', 'sparkling_wine']);

/** Слова, відсутність яких у хіті не робить його іншим товаром. */
const GENERIC = new Set(
  [
    'пастеризоване', 'ультрапастеризоване', 'стерилізоване', 'охолоджене', 'охолоджена', 'свіже', 'свіжий',
    'відбірне', 'питне', 'питний', 'ваг', 'ваговий', 'вагова', 'фасоване', 'пляшка', 'пет', 'жб', 'скло',
    'уп', 'упаковка', 'тп', 'жирність', 'гатунок', 'сорт', 'вершкове', 'солодковершкове', 'перший', 'вищий',
    'український', 'домашній', 'класичний', 'традиційний', 'мінеральна', 'природна',
    'столова', 'газована', 'негазована', 'слабогазована', 'сильногазована', 'світле', 'фільтроване',
    'твердий', 'бройлер', 'без', 'газу', 'для', 'із', 'зі', 'та',
    'швидкозаморожена', 'швидкозаморожене', 'заморожена', 'заморожене', 'фасований',
    ...PACKAGING,
    'половинка', 'нарізаний', 'нарізний', 'нарізка', 'скибочки', 'слайси',
    // Яйця: категорію порівнює `grade`
    'категорія', 'категорії', 'вища', 'вищої', 'перша', 'першої', 'відбірні', 'харчові', 'столові',
    'с0', 'с1', 'с2', 'c0', 'c1', 'c2', 'св', 'xl',
  ].map(stemUk),
);

/** Смак / рецепт із запиту мусить бути в хіті: гавайська суміш ≠ мексиканська. */
const VARIANT_MARKERS = [
  'гавайськ', 'мексикан', 'італійськ', 'вок', 'wok', 'іспанськ', 'тайськ', 'техас', 'мароккан', 'грецьк',
  'американськ', 'spanish', 'italian', 'thai',
];
/** Назва сорту прикметником: «Ризький», «Голландський», «Лікарська», «Фінська». */
const NAMED_VARIETY_RE = /(ськ|зьк|цьк)$/;

/** Стиль пива: лагер ≠ пшеничне ≠ темне. */
const BEER_STYLES: [string, RegExp][] = [
  ['wheat', /(^| )(hefe|weiss|weizen|пшенич|blanche|white|біле|witbier)/],
  ['stout', /(^| )(стаут|stout|porter|портер)/],
  ['ipa', /(^| )(ipa|іпа|пейл|pale)/],
  ['dark', /(^| )(темн|dark|dunkel|brune)/],
  ['lager', /(^| )(lager|лагер|світл|helles|pils|пілс)/],
];
function beerStyle(p: ProductName): string | null {
  return BEER_STYLES.find(([, re]) => re.test(p.norm))?.[0] ?? null;
}

const FAT_TOLERANCE = 0.3;
const SIZE_TOLERANCE = 0.15;

function sizeOf(p: ProductName): number | null {
  // мл і г вважаємо співмірними (молоко 900 г vs 900 мл)
  return p.volumeMl ?? p.weightG;
}

/** Та сама основа; префікс лише для довгих основ і з невеликою різницею (батон ≠ батончик). */
function stemsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!long.startsWith(short)) return false;
  const extra = long.length - short.length;
  return (short.length >= 5 && extra <= 2) || (short.length >= 4 && extra <= 1);
}

/** `tail` — обрізане останнє слово чека: досить, щоб слово хіта з нього починалось. */
/** Слова, що в назвах різних магазинів означають одне: «білий» / «світлий» хліб. */
const SYNONYMS: Record<string, string> = { світл: 'біл', йогуртн: 'йогуртов' };
const canon = (s: string) => SYNONYMS[s] ?? s;

function found(needle: string, hay: string[], tail: string | null = null): boolean {
  if (needle === tail && needle.length >= 3) return hay.some((h) => h.startsWith(needle) || stemsMatch(needle, h));
  const n = canon(needle);
  if (hay.some((h) => stemsMatch(n, canon(h)))) return true;
  // Злите в чеку: «ProbioActive» = «Probio Active»
  return hay.some((h, i) => i + 1 < hay.length && n === h + hay[i + 1]);
}

function covered(needles: string[], hay: string[], tail: string | null = null): number {
  if (!needles.length) return 1;
  return needles.filter((n) => found(n, hay, tail)).length / needles.length;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Бренд стоїть у назві підряд; злите й розділене однакові («KitKat» = «Kit Kat»). */
function namesBrand(p: ProductName, brand: string): boolean {
  const want = brand.replace(/ /g, '');
  return p.stems.some((_, i) => {
    let joined = '';
    for (let j = i; j < p.stems.length && joined.length < want.length; j++) joined += p.stems[j];
    return joined === want;
  });
}

/** Той самий бренд, або виробник і лінійка в одній назві: «Nestle Kit Kat» з брендом «KitKat». */
function brandsAgree(q: ProductName, qb: string, h: ProductName, hb: string): boolean {
  return brandsCompatible(qb, hb) || namesBrand(h, qb) || namesBrand(q, hb);
}

/** Причина несумісності або null, якщо це може бути той самий товар. */
export function incompatibility(q: ProductName, h: ProductName, opts?: { ignoreBrand?: boolean }): string | null {
  const ignoreBrand = Boolean(opts?.ignoreBrand);
  const qb = q.brand ?? lexiconBrand(q);
  const hb = h.brand ?? lexiconBrand(h);
  const sameBrand = !ignoreBrand && qb != null && hb != null && brandsAgree(q, qb, h, hb);

  if (q.type && h.type && q.type !== h.type) return 'type-mismatch';
  if (q.meat && (q.type || h.type) && q.meat !== h.meat && (h.meat != null || h.type !== 'eggs')) {
    if (q.type !== 'eggs') return 'meat-mismatch';
  }
  if (!q.meat && h.meat && h.meat !== 'chicken' && q.type === h.type && q.type?.endsWith('fillet')) {
    return 'meat-mismatch';
  }
  if (q.fatPct != null && h.fatPct != null && Math.abs(q.fatPct - h.fatPct) > FAT_TOLERANCE + 1e-9) {
    return 'fat-mismatch';
  }
  const qs = sizeOf(q);
  const hs = sizeOf(h);
  if (qs && hs && Math.abs(hs - qs) / qs > SIZE_TOLERANCE + 1e-9) return 'size-mismatch';
  if (q.grade && h.grade && q.grade !== h.grade) return 'grade-mismatch';

  const a = q.flags;
  const b = h.flags;
  if (a.lactoseFree !== b.lactoseFree) return 'lactose-mismatch';
  const alcoholMatters = ALCOHOL_TYPES.has(q.type ?? '') || ALCOHOL_TYPES.has(h.type ?? '') || (!q.type && !h.type);
  if (a.nonAlcoholic !== b.nonAlcoholic && alcoholMatters) return 'alcohol-mismatch';
  // Овочеві суміші заморожені завжди, чек це часто не пише
  if (a.frozen !== b.frozen && q.type !== 'mix') return 'frozen-mismatch';
  if (b.processing.some((p) => !a.processing.includes(p))) return 'processing-mismatch';
  if (a.processing.some((p) => (p === 'smoked' || p.startsWith('dried')) && !b.processing.includes(p))) {
    return 'processing-mismatch';
  }
  if (a.carbonation && b.carbonation && a.carbonation !== b.carbonation) return 'carbonation-mismatch';
  // Чек обрізав назву, а хіт її продовжує («…з цілими» → «…з цілими лісовими горіхами»):
  // смак міг бути в обрізаній частині, тож зайвий смак хіта не робить його іншим товаром
  const continuesCut = q.truncatedTail != null && found(q.truncatedTail, h.stems, q.truncatedTail);
  if (continuesCut) {
    if (!q.flavors.every((f) => h.flavors.includes(f))) return 'flavor-mismatch';
  } else {
    if (b.flavored && !a.flavored) return 'flavored';
    if (!sameList(q.flavors, h.flavors)) return 'flavor-mismatch';
  }

  // В обидва боки: «для смаження» ≠ «Мексиканка»
  const marker = (p: ProductName, m: string) => p.stems.some((s) => s.startsWith(m));
  if (VARIANT_MARKERS.some((m) => marker(q, m) !== marker(h, m))) return 'variant-mismatch';
  if (q.type === 'beer' || h.type === 'beer') {
    const qs = beerStyle(q);
    const hs = beerStyle(h);
    if (qs && hs && qs !== hs) return 'variant-mismatch';
  }

  if (!ignoreBrand) {
    if (qb && hb && !brandsAgree(q, qb, h, hb)) return 'brand-mismatch';
    if (qb && STRICT_BRANDS.has(qb) && !(hb && brandsAgree(q, qb, h, hb))) return 'brand-missing';
  }

  // Тип визначає голова назви: слово «молоко» в «тістечках зі згущеним молоком» не рахується
  if (q.type && !h.type && !sameBrand) {
    if (!q.typeStems.every((t) => h.head.includes(t))) return 'type-missing';
  }
  if (!q.type && h.type && !sameBrand) return 'type-missing';

  // Бренд уже звірено (або свідомо ігноруємо) — його слова не рахуємо як відмінні.
  // Замінник: ігноруємо й ймовірний бренд з чека («Агробізнес»), якого словник ще не знає.
  const brandStems = new Set([
    ...(qb && (hb || ignoreBrand) ? qb.split(' ') : []),
    ...(ignoreBrand ? q.brandGuess : []),
  ]);
  const own = q.stems.filter((s) => !brandStems.has(s));

  const named = own.filter((s) => s.length >= 5 && NAMED_VARIETY_RE.test(s) && !GENERIC.has(s));
  if (named.some((s) => !found(s, h.stems, q.truncatedTail))) return 'variant-mismatch';

  if (q.type || h.type) {
    // Відмінні слова запиту (сорт, лінійка) мають здебільшого бути в хіті
    const skip = [...q.typeStems, ...(q.meat ? ['куряч', 'індич', 'свин', 'ялович'] : [])];
    const distinctive = own.filter((s) => !GENERIC.has(s) && !skip.some((k) => s.startsWith(k)));
    // І навпаки: у хіта інший названий сорт, а в чеку свій («Салямі Фуршетна» ≠ «Салямі Міланська»)
    const hNamed = h.stems.filter((s) => s.length >= 5 && NAMED_VARIETY_RE.test(s) && !GENERIC.has(s));
    const qOwnMissing = distinctive.filter((s) => !found(s, h.stems, q.truncatedTail));
    if (hNamed.some((s) => !found(s, q.stems)) && qOwnMissing.length) return 'variant-mismatch';
    // Замінник іншого бренду — сорт мусить збігатися суворіше («з кальмаром і креветками» ≠ «з ікрою і креветками»)
    if (covered(distinctive, h.stems, q.truncatedTail) < (ignoreBrand ? 0.66 : 0.5)) return 'low-overlap';
  } else {
    // Обидва без типу: голови мають збігатися («солянка зі свининою» ≠ «рулет зі свинини»)
    // («Пресерви оселедець» ~ «Оселедець філе»: дивимось на перші два слова)
    if (q.head.length && !q.head.slice(0, 2).some((s) => h.head.some((x) => stemsMatch(s, x)))) return 'low-overlap';
    const meaningful = own.filter((s) => !GENERIC.has(s));
    const ratio = covered(meaningful, h.stems, q.truncatedTail);
    if (ratio < (meaningful.length <= 2 ? 0.99 : 0.66)) return 'low-overlap';
  }
  return null;
}

/** Підходить лише без бренду: товар іншого виробника як замінник. */
export function isBrandSubstitute(q: ProductName, h: ProductName): boolean {
  return incompatibility(q, h) != null && incompatibility(q, h, { ignoreBrand: true }) == null;
}

/** Оцінка 40..100 для сумісної пари. */
export function rankCompatible(q: ProductName, h: ProductName, idf?: Idf): number {
  if (q.norm === h.norm) return 100;
  let score = 40 + Math.round(similarity(q, h, idf) * 55);
  const qs = sizeOf(q);
  const hs = sizeOf(h);
  if (qs && !hs) score -= 3;
  if (qs && hs) score += qs === hs ? 4 : 2;
  if (q.count && h.count !== q.count) score -= h.count ? 8 : 3;
  if (q.fatPct != null && h.fatPct === q.fatPct) score += 3;
  if (q.flags.organic !== h.flags.organic) score -= 6;
  return Math.max(40, Math.min(99, score));
}

/** Чи хіт каталогу — той самий товар (не «схоже слово в іншій страві»). */
export function scoreProductRelevance(
  queryName: string,
  hitName: string,
  opts?: RelevanceOptions,
): RelevanceResult {
  const q = parseProductName(queryName);
  const h = parseProductName(hitName, opts?.hitBrand);
  if (!q.norm || !h.norm) return { ok: false, score: 0, reason: 'empty' };
  const reason = incompatibility(q, h, { ignoreBrand: opts?.ignoreBrand });
  if (reason) return { ok: false, score: 0, reason };
  return { ok: true, score: rankCompatible(q, h) };
}

const SEARCH_NOISE = /^(швидкоз|швидкозаморож|заморож|охолодж)/;

/** Найкраще слово сорту для пошуку: «Ризький» → смак («томатний», «горіхами») → перше відмінне. */
function varietyWord(p: ProductName, skip: Set<string>): string | null {
  const candidates = p.tokens.filter((t) => {
    const s = stemUk(t);
    return t.length >= 4 && !skip.has(s) && !GENERIC.has(s) && !p.typeStems.includes(s) && !SEARCH_NOISE.test(t);
  });
  return (
    candidates.find((t) => NAMED_VARIETY_RE.test(stemUk(t))) ??
    candidates.find(isFlavorWord) ??
    candidates[0] ??
    null
  );
}

/**
 * Пошукові рядки для вітрини, найкорисніші спереду (мережі беруть лише перші кілька).
 * Повний рядок чека («… 1 г п/ет», «тетра-п») обидві вітрини часто не знаходять, тож далі — чисті варіанти.
 * АТБ шукає всі слова разом і любить коротке «тип + ознака»; Сільпо — нечіткий пошук,
 * найкраще знаходить за брендом або одним рідкісним словом («гавайська»).
 * Тип окремо — останнім: дає замінники, коли бренду в мережі немає.
 */
export function expandSearchQueries(query: string, store: 'silpo' | 'atb' = 'silpo'): string[] {
  const p = parseProductName(query.trim());
  // Обрізане слово чека («швидкоз») вітрина не знайде — прибираємо його з усіх рядків
  const tokens = p.truncatedTail ? p.tokens.slice(0, -1) : p.tokens;
  const q = p.truncatedTail ? query.trim().replace(/\s+\S+$/, '') : query.trim();
  const n = normalizeItemName(q);
  const out: string[] = [q];
  if (!n) return out;

  if (n === 'банан' || n.startsWith('банан ')) out.push('банани', 'банан кг');
  if (n.includes('філе') && n.includes('куряч')) out.push('філе куряче охолоджене', 'куряче філе свіже');
  // без типу газу — хай будуть усі три, фільтр на UI розведе
  if (n.includes('моршин') && !p.flags.carbonation) {
    out.push('Моршинська негазована', 'Моршинська слабогазована', 'Моршинська сильногазована');
  }

  const brandStems = new Set(p.brandGuess);
  const brand = p.brandText ?? '';
  const rest = tokens.filter(
    (t) => !PACKAGING_STEMS.has(stemUk(t)) && !SEARCH_NOISE.test(t) && !brandStems.has(stemUk(t)),
  );
  // Бренд цілою фразою: АТБ шукає «день у день», а не «день день»
  const clean = [rest[0], brand, ...rest.slice(1)].filter(Boolean).join(' ');
  const typeWord = p.typeWord ?? tokens.find((t) => !brandStems.has(stemUk(t))) ?? null;
  const variety = varietyWord({ ...p, tokens }, brandStems);
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(' ');

  if (store === 'atb') {
    out.push(clean, join(typeWord, variety), join(typeWord, brand), typeWord ?? '');
  } else {
    out.push(brand, join(typeWord, variety), variety ?? '', clean, typeWord ?? '');
  }

  const seen = new Set<string>();
  return out.filter((x) => {
    const k = normalizeItemName(x);
    if (!k || k.length < 3 || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
