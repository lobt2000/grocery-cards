import { normalizeItemName } from '../db/frequency';

/**
 * Схожість українських назв товарів для каталогу.
 * Мета: «банан» ≠ пюре з бананом; свіже філе ≠ вʼялене/в/к; негазована ≠ сильногазована.
 */

function tokens(s: string): string[] {
  return normalizeItemName(s)
    .split(' ')
    .filter((t) => t.length >= 2);
}

/** Грубі стем-форми для укр. закінчень (досить для grocery). */
export function stemUk(token: string): string {
  const t = token.toLowerCase();
  if (t.length <= 4) return t;
  const endings = [
    'ями',
    'ами',
    'ові',
    'еві',
    'ая',
    'ої',
    'ою',
    'ую',
    'ий',
    'ій',
    'ів',
    'ей',
    'ам',
    'ом',
    'ем',
    'и',
    'і',
    'ї',
    'у',
    'ю',
    'а',
    'я',
    'е',
    'о',
  ];
  for (const e of endings) {
    if (t.endsWith(e) && t.length - e.length >= 3) return t.slice(0, -e.length);
  }
  return t;
}

function stemSet(name: string): Set<string> {
  return new Set(tokens(name).map(stemUk));
}

function hasStem(stems: Set<string>, raw: string): boolean {
  return stems.has(stemUk(raw));
}

function wordBoundaryHas(hayNorm: string, needle: string): boolean {
  const n = normalizeItemName(needle);
  if (!n) return false;
  const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, 'i').test(` ${hayNorm} `);
}

/** Атрибути обробки мʼяса/риби — якщо немає в запиті, хіт з ними = інший товар. */
const PROCESSING_SUBSTRINGS = [
  'вялен',
  'в ялен',
  'сушен',
  'копчен',
  'варен',
  'запечен',
  'марин',
  'слабосолен',
  'солен',
  'терияк',
  'sous vide',
  'пастрам',
  'балик',
  'грудинк',
  'кабанос',
  'сосис',
  'ковбас',
  'нарізка',
  'чипс',
  'снек',
  'слайс',
  'салат',
  'томлен',
  'по французьк',
  'фарш',
  'гомілк',
  'стегн',
] as const;

/** «в/к», «в.к.» як окремі токени — не плутати з «в курячим». */
const COOKED_VK_RE = /(?:^|\s)в\s*[./]?\s*к(?:\s|$)/i;

/** «Смак X» / дитячі продукти — банан як інгредієнт, не фрукт. */
const FLAVOR_OR_BABY_MARKERS = [
  'пюре',
  'йогурт',
  'сирок',
  'сирков',
  'біфідо',
  'актимель',
  'actimel',
  'напій',
  'молоко',
  'суміш',
  'каша',
  'печив',
  'шоколад',
  'цукер',
  'батончик',
  'smoothie',
  'смузі',
  'дитяч',
  'для дітей',
  'baby',
  'з бананом',
  'бананов',
  'бананом',
  'полуниця банан',
  'яблуко банан',
] as const;

const CARB_TYPES = [
  { id: 'still', markers: ['негазован', 'без газу', 'still'] },
  { id: 'mild', markers: ['слабогазован', 'середньогазован', 'легка газ'] },
  { id: 'strong', markers: ['сильногазован', 'газован'] },
] as const;

function detectCarb(norm: string): string | null {
  // Порядок важливий: спочатку специфічні
  if (CARB_TYPES[0].markers.some((m) => norm.includes(m))) return 'still';
  if (CARB_TYPES[1].markers.some((m) => norm.includes(m))) return 'mild';
  // «газована» без weakly/strongly — окремо від негазованої
  if (norm.includes('газован') && !norm.includes('негазован') && !norm.includes('слабогазован')) {
    return 'strong';
  }
  return null;
}

function hasAnyMarker(norm: string, markers: readonly string[]): boolean {
  return markers.some((m) => norm.includes(normalizeItemName(m)) || norm.includes(m));
}

function hasProcessing(norm: string): boolean {
  if (COOKED_VK_RE.test(norm)) return true;
  return hasAnyMarker(norm, PROCESSING_SUBSTRINGS);
}

function isProduceQuery(stems: Set<string>, norm: string): boolean {
  const produce = [
    'банан',
    'яблук',
    'груш',
    'апельсин',
    'мандар',
    'лимон',
    'картопл',
    'моркв',
    'огірок',
    'помідор',
    'томат',
    'цибул',
    'часник',
    'капуст',
  ];
  return produce.some((p) => hasStem(stems, p) || wordBoundaryHas(norm, p));
}

function isChickenFilletQuery(stems: Set<string>): boolean {
  return hasStem(stems, 'філе') && (hasStem(stems, 'куряч') || hasStem(stems, 'курк'));
}

/** Pack / truncated processing from receipts — optional for overlap ratio. */
function isNoiseStem(stem: string): boolean {
  if (/^\d+$/.test(stem) || /^\d+(г|кг|мл|л|шт)$/i.test(stem)) return true;
  if (
    stem.startsWith('швидкоз') ||
    stem.startsWith('заморож') ||
    stem.startsWith('охолодж') ||
    stem.startsWith('фасован')
  ) {
    return true;
  }
  return false;
}

function packDigits(stem: string): string | null {
  const m = stem.match(/^(\d+)/);
  return m ? m[1] : null;
}

function stemsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  const da = packDigits(a);
  const db = packDigits(b);
  return Boolean(da && db && da === db);
}

function coreOverlap(queryStems: Set<string>, hitStems: Set<string>): { hit: number; ratio: number } {
  const all = Array.from(queryStems);
  const required = all.filter((t) => !isNoiseStem(t));
  const pool = required.length ? required : all;
  let hit = 0;
  for (const t of pool) {
    let matched = false;
    for (const h of hitStems) {
      if (stemsMatch(t, h)) {
        matched = true;
        break;
      }
    }
    if (matched) hit += 1;
  }
  return { hit, ratio: pool.length ? hit / pool.length : 0 };
}

export type RelevanceResult = {
  ok: boolean;
  score: number;
  reason?: string;
};

/**
 * Чи хіт каталогу — той самий товар (не «схоже слово в іншій страві»).
 */
export function scoreProductRelevance(queryName: string, hitName: string): RelevanceResult {
  const qNorm = normalizeItemName(queryName);
  const hNorm = normalizeItemName(hitName);
  if (!qNorm || !hNorm) return { ok: false, score: 0, reason: 'empty' };

  const qStems = stemSet(queryName);
  const hStems = stemSet(hitName);

  // --- жорсткі атрибути ---
  const qProc = hasProcessing(qNorm);
  const hProc = hasProcessing(hNorm);
  if (!qProc && hProc) {
    return { ok: false, score: 0, reason: 'processing-mismatch' };
  }

  const qCarb = detectCarb(qNorm);
  const hCarb = detectCarb(hNorm);
  if (qCarb && hCarb && qCarb !== hCarb) {
    return { ok: false, score: 0, reason: 'carbonation-mismatch' };
  }
  // Запит «Моршинська» без типу газу — ок будь-який; але напій зі смаком лимона — інший SKU
  if (qNorm.includes('моршин') && hNorm.includes('напій') && !qNorm.includes('напій')) {
    return { ok: false, score: 0, reason: 'flavored-drink' };
  }

  // Фрукти/овочі: не приймати «з бананом» / дитячі суміші, якщо запит — просто банан
  if (isProduceQuery(qStems, qNorm)) {
    if (hasAnyMarker(hNorm, FLAVOR_OR_BABY_MARKERS) && !hasAnyMarker(qNorm, FLAVOR_OR_BABY_MARKERS)) {
      return { ok: false, score: 0, reason: 'flavor-or-baby' };
    }
    if (hNorm.includes('сушен') && !qNorm.includes('сушен')) {
      return { ok: false, score: 0, reason: 'dried-produce' };
    }
    // Заголовок має містити стем продукту як окреме слово / початок
    const produceStem = [...qStems].find((s) =>
      ['банан', 'яблук', 'груш', 'апельсин', 'мандар', 'лимон'].some((p) => s.startsWith(p) || p.startsWith(s)),
    );
    if (produceStem) {
      const asPrimary =
        wordBoundaryHas(hNorm, produceStem) ||
        hNorm.startsWith(produceStem) ||
        [...hStems].some((h) => h === produceStem || h.startsWith(produceStem));
      if (!asPrimary) return { ok: false, score: 0, reason: 'not-primary-produce' };
      // «Банан бебі» — ок; пюре вже відсіяли
    }
  }

  // Куряче філе: потрібні обидва концепти; відсікти яйця/рибу/індичку якщо не в запиті
  if (hasStem(qStems, 'філе') || hasStem(qStems, 'куряч')) {
    if (hasStem(qStems, 'філе') && !hasStem(hStems, 'філе') && !hNorm.includes('філе')) {
      return { ok: false, score: 0, reason: 'missing-fillet' };
    }
    if ((hasStem(qStems, 'куряч') || hasStem(qStems, 'курк')) && !hNorm.includes('куряч') && !hNorm.includes('кур')) {
      // «Філе кур» скорочення
      if (!hNorm.includes('кур')) return { ok: false, score: 0, reason: 'missing-chicken' };
    }
    if (hNorm.includes('яєц') || hNorm.includes('яйц')) {
      return { ok: false, score: 0, reason: 'eggs' };
    }
    if (!qNorm.includes('оселед') && hNorm.includes('оселед')) {
      return { ok: false, score: 0, reason: 'fish' };
    }
    if (!qNorm.includes('індич') && hNorm.includes('індич')) {
      return { ok: false, score: 0, reason: 'turkey' };
    }
    if (!qNorm.includes('сьомг') && !qNorm.includes('лосос') && (hNorm.includes('сьомг') || hNorm.includes('лосос'))) {
      return { ok: false, score: 0, reason: 'salmon' };
    }
  }

  // Бренд з запиту має бути в хіті
  const brandish = ['моршинськ', 'моршинска', 'яготинськ', 'наша ряба', 'премія'];
  for (const b of brandish) {
    if (qNorm.includes(b) && !hNorm.includes(b.replace('ськ', 'ськ')) && !hNorm.includes(b)) {
      // мʼяка перевірка префікса бренду
      const prefix = b.slice(0, 6);
      if (!hNorm.includes(prefix)) {
        return { ok: false, score: 0, reason: 'brand-missing' };
      }
    }
  }

  // Варіант смаку/рецепту з запиту (гавайська ≠ мексиканська) має бути в хіті
  const variantMarkers = [
    'гавайськ',
    'мексикан',
    'італій',
    'итальян',
    'іспан',
    'испан',
    'тайськ',
    'техас',
    'мароккан',
    'грецьк',
    'американ',
    'spanish',
    'italian',
    'thai',
  ];
  for (const m of variantMarkers) {
    const qHas =
      qNorm.includes(m) ||
      Array.from(qStems).some((s) => s.startsWith(m) || m.startsWith(s));
    if (!qHas) continue;
    const hHas =
      hNorm.includes(m) ||
      Array.from(hStems).some((s) => s.startsWith(m) || m.startsWith(s));
    if (!hHas) {
      return { ok: false, score: 0, reason: 'variant-mismatch' };
    }
  }

  const { hit, ratio } = coreOverlap(qStems, hStems);

  // Точне / майже точне входження цілої нормалізованої назви
  if (hNorm === qNorm) {
    return { ok: true, score: 100 };
  }
  if (wordBoundaryHas(hNorm, qNorm) || wordBoundaryHas(qNorm, hNorm)) {
    // «Банан» > «Банан бебі»: коротший заголовок ближче до сирого продукту
    const brevity = Math.max(0, 8 - Math.max(0, hStems.size - qStems.size));
    return { ok: true, score: 90 + Math.min(5, hit) + brevity };
  }

  if (hit === 0) return { ok: false, score: 0, reason: 'no-token-overlap' };

  // Короткий запит (1–2 токени): потрібен майже повний overlap
  if (qStems.size <= 2) {
    if (ratio < 0.99 && hit < qStems.size) {
      // для «банан» досить одного стема, але primary-produce вже відфільтрував
      if (!(isProduceQuery(qStems, qNorm) && hit >= 1)) {
        return { ok: false, score: 0, reason: 'short-query-weak' };
      }
    }
  } else if (ratio < 0.66) {
    return { ok: false, score: 0, reason: 'low-overlap' };
  }

  // Штраф за довгий «шумний» заголовок при короткому запиті
  let score = Math.round(ratio * 70) + hit * 8;
  if (qStems.size <= 2 && hStems.size > qStems.size + 3) score -= 15;
  if (isChickenFilletQuery(qStems) && !hProc) {
    score += hNorm.includes('охолод') ? 12 : 5;
  }
  if (qCarb && hCarb && qCarb === hCarb) score += 10;

  score = Math.max(0, Math.min(99, score));
  return { ok: score >= 40, score, reason: score >= 40 ? undefined : 'score-low' };
}

/** Альтернативні пошукові рядки, щоб каталог частіше знаходив «правильний» товар. */
export function expandSearchQueries(query: string): string[] {
  const q = query.trim();
  const n = normalizeItemName(q);
  const out: string[] = [];
  if (!n) return q ? [q] : out;

  // Без фасовки / обробки — коротші запити краще ранжує вітрина Сільпо
  // (повне «суміш овочева 400 г … швидкоз» ховає VICI «Гавайська»).
  // Увага: \w не покриває кирилицю; \b після цифр «зʼїдає» лише число без «г».
  const withoutNoise = n
    .replace(/\b\d+(?:\s*(?:г|кг|мл|л|шт))?(?=\s|$)/gi, ' ')
    .replace(
      /(?:^|\s)(?:швидкозаморож|швидкоз|заморожен|заморож|охолодж)[а-яіїєґa-z]*(?=\s|$)/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const contentTok = withoutNoise
    .split(' ')
    .filter((t) => t.length >= 2 && !isNoiseStem(stemUk(t)) && t !== 'г');
  // Сільпо: «гавайська» знаходить VICI; «суміш гавайська» ховає її за NAN/горіхами.
  const distinctive = contentTok[contentTok.length - 1];
  if (distinctive && distinctive.length >= 5) {
    out.push(distinctive);
    if (contentTok.length >= 2) {
      out.push(`${contentTok[contentTok.length - 2]} ${distinctive}`);
    }
  }
  if (contentTok.length >= 2) {
    out.push(`${contentTok[0]} ${contentTok[contentTok.length - 1]}`);
  }
  if (contentTok.length >= 3) {
    out.push(`${contentTok[0]} ${contentTok[1]} ${contentTok[contentTok.length - 1]}`);
  }
  if (withoutNoise && withoutNoise !== n) out.push(withoutNoise);
  out.push(q);

  if (n === 'банан' || n.startsWith('банан ')) {
    out.push('банани', 'банан кг');
  }
  if (n.includes('куряче філе') || n.includes('філе куряче') || (n.includes('філе') && n.includes('куряч'))) {
    out.push('філе куряче охолоджене', 'філе кур охолоджене', 'куряче філе свіже');
  }
  if (n.includes('моршин')) {
    if (!detectCarb(n)) {
      // без типу — хай будуть усі три, фільтр на UI розведе
      out.push('Моршинська негазована', 'Моршинська слабогазована', 'Моршинська сильногазована');
    }
  }

  // унікальні з збереженням порядку
  const seen = new Set<string>();
  const uniq: string[] = [];
  for (const x of out) {
    const k = normalizeItemName(x);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    uniq.push(x);
  }
  return uniq;
}
