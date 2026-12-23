/**
 * Чи це той самий товар: спершу жорсткі умови сумісності, потім ранжування за схожістю.
 * Мета: «банан» ≠ пюре з бананом; свіже філе ≠ вʼялене; 2,5% ≠ 3,2%; негазована ≠ сильногазована.
 */
import { normalizeItemName } from '../db/frequency';
import { parseProductName, stemUk, type ProductName } from './productName';
import { similarity, type Idf } from './similarity';

export { stemUk };

export type RelevanceResult = {
  ok: boolean;
  score: number;
  reason?: string;
};

/** Бренди, які в хіті мають бути обовʼязково, якщо вони є в запиті. */
const STRICT_BRANDS = new Set(['моршинська', 'яготинське', 'наша ряба', 'премія']);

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
  ].map(stemUk),
);

/** Смак / рецепт із запиту мусить бути в хіті: гавайська суміш ≠ мексиканська. */
const VARIANT_MARKERS = [
  'гавайськ', 'мексикан', 'італійськ', 'іспанськ', 'тайськ', 'техас', 'мароккан', 'грецьк',
  'американськ', 'spanish', 'italian', 'thai',
];

const FAT_TOLERANCE = 0.3;
const SIZE_TOLERANCE = 0.15;

function sizeOf(p: ProductName): number | null {
  // мл і г вважаємо співмірними (молоко 900 г vs 900 мл)
  return p.volumeMl ?? p.weightG;
}

function stemsMatch(a: string, b: string): boolean {
  return a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));
}

function covered(needles: string[], hay: string[]): number {
  if (!needles.length) return 1;
  return needles.filter((n) => hay.some((h) => stemsMatch(n, h))).length / needles.length;
}

/** Причина несумісності або null, якщо це може бути той самий товар. */
export function incompatibility(q: ProductName, h: ProductName): string | null {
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

  const a = q.flags;
  const b = h.flags;
  if (a.lactoseFree !== b.lactoseFree) return 'lactose-mismatch';
  if (a.nonAlcoholic !== b.nonAlcoholic) return 'alcohol-mismatch';
  // Овочеві суміші заморожені завжди, чек це часто не пише
  if (a.frozen !== b.frozen && q.type !== 'mix') return 'frozen-mismatch';
  if (b.processing.some((p) => !a.processing.includes(p))) return 'processing-mismatch';
  if (a.processing.some((p) => (p === 'smoked' || p.startsWith('dried')) && !b.processing.includes(p))) {
    return 'processing-mismatch';
  }
  if (a.carbonation && b.carbonation && a.carbonation !== b.carbonation) return 'carbonation-mismatch';
  if (b.flavored && !a.flavored) return 'flavored';

  if (VARIANT_MARKERS.some((m) => q.stems.some((s) => s.startsWith(m)) && !h.norm.includes(m))) {
    return 'variant-mismatch';
  }

  if (q.brand && h.brand && q.brand !== h.brand) return 'brand-mismatch';
  if (q.brand && STRICT_BRANDS.has(q.brand) && h.brand !== q.brand) return 'brand-missing';

  if (q.type && !h.type && !(q.brand && q.brand === h.brand)) {
    if (covered(q.typeStems, h.stems) < 1) return 'type-missing';
  }

  if (q.type || h.type) {
    // Відмінні слова запиту (бренд, сорт) мають здебільшого бути в хіті
    const skip = new Set([...q.typeStems, ...(q.meat ? ['куряч', 'індич', 'свин', 'ялович'] : [])]);
    const distinctive = q.stems.filter(
      (s) => !GENERIC.has(s) && ![...skip].some((k) => s.startsWith(k)),
    );
    if (covered(distinctive, h.stems) < 0.5) return 'low-overlap';
    // Невідомий тип з боку запиту: потрібна хоч якась спільна основа
    if (!q.type && covered(q.stems, h.stems) === 0 && q.brand !== h.brand) return 'no-token-overlap';
  } else {
    const ratio = covered(q.stems, h.stems);
    if (ratio < (q.stems.length <= 2 ? 0.99 : 0.66)) return 'low-overlap';
  }
  return null;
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
export function scoreProductRelevance(queryName: string, hitName: string): RelevanceResult {
  const q = parseProductName(queryName);
  const h = parseProductName(hitName);
  if (!q.norm || !h.norm) return { ok: false, score: 0, reason: 'empty' };
  const reason = incompatibility(q, h);
  if (reason) return { ok: false, score: 0, reason };
  return { ok: true, score: rankCompatible(q, h) };
}

const SEARCH_NOISE = /^(швидкоз|швидкозаморож|заморож|охолодж|фасован)/;

/**
 * Альтернативні пошукові рядки, щоб каталог частіше знаходив «правильний» товар.
 * Каталоги беруть лише перші кілька, тому найкорисніші — спереду: повна назва, цільові варіанти,
 * найвідмінніше слово («гавайська»), потім назва без фасовки й обробки.
 */
export function expandSearchQueries(query: string): string[] {
  const q = query.trim();
  const n = normalizeItemName(q);
  const out: string[] = [q];
  if (!n) return out;
  const parsed = parseProductName(q);

  if (n === 'банан' || n.startsWith('банан ')) {
    out.push('банани', 'банан кг');
  }
  if (n.includes('філе') && n.includes('куряч')) {
    out.push('філе куряче охолоджене', 'куряче філе свіже');
  }
  // без типу газу — хай будуть усі три, фільтр на UI розведе
  if (n.includes('моршин') && !parsed.flags.carbonation) {
    out.push('Моршинська негазована', 'Моршинська слабогазована', 'Моршинська сильногазована');
  }

  const words = parsed.tokens.filter((t) => !SEARCH_NOISE.test(t));
  const last = words[words.length - 1];
  // Повна назва ховає товар за випадковими збігами, а рідкісне слово знаходить його одразу
  if (words.length >= 2 && last.length >= 5) out.push(last, `${words[0]} ${last}`);
  out.push(words.join(' '));

  const seen = new Set<string>();
  return out.filter((x) => {
    const k = normalizeItemName(x);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
