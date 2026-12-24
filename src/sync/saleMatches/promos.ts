/** Умови акцій (де діє, коли) з даних каталогів Сільпо й АТБ. Чиста логіка. */
import { addDays } from '../../db/insightsMath';
import { formatMoneyUah } from '../../util/units';
import type { AtbAction, PromoTag, PromoWhere } from './types';
import { isRow, type JsonRow as Row } from '../../util/jsonShape';

/** Відомі акції Сільпо (`promotions[].id`, лише type 'promo'). */
const SILPO: Record<string, { label: string; where: PromoWhere | null }> = {
  only_online: { label: 'Тільки онлайн', where: 'online' },
  melkoopt: { label: 'Гуртом дешевше', where: 'online' },
  kupuy_ta_zaoshadjuy: { label: 'Купуй та заощаджуй', where: 'online' },
  cinodidjiky: { label: 'Цінодіджики', where: 'app' },
  cinotyzhyky: { label: 'Цінотижики', where: 'store' },
  znyzhkonyk: { label: 'Знижконик', where: 'store' },
  'katalog-tarilka': { label: 'Каталог «Тарілка»', where: 'store' },
  additional: { label: 'Додаткові пропозиції', where: null },
};

const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(isRow) : []);

function tag(
  key: string,
  label: string,
  where: PromoWhere | null,
  patch: Partial<Pick<PromoTag, 'startDate' | 'endDate' | 'note'>> = {},
): PromoTag {
  return { key, label, where, startDate: null, endDate: null, note: null, ...patch };
}

/** Гривні (число або рядок) → копійки; 0 і сміття → null. */
function cents(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** «3-тя», «2-га»: порядковий жіночого роду. */
function ordinal(n: number): string {
  const end: Record<number, string> = { 1: 'ша', 2: 'га', 3: 'тя', 7: 'ма', 8: 'ма' };
  return `${n}-${end[n % 10] ?? 'та'}`;
}

function silpoNote(id: string, special: Row[]): string | null {
  const find = (type: string) => special.find((s) => s.type === type);
  const line = (s: Row | undefined, text: (count: number, price: string) => string) => {
    const price = cents(s?.price);
    const count = Number(s?.count);
    return price != null && Number.isFinite(count) && count > 0 ? text(count, formatMoneyUah(price)) : null;
  };
  if (id === 'melkoopt') return line(find('from'), (n, p) => `від ${n} шт — ${p}`);
  if (id === 'kupuy_ta_zaoshadjuy') return line(find('every'), (n, p) => `${ordinal(n)} — ${p}`);
  return null;
}

/** Теги з рядка списку Сільпо (без дат; невідомі акції — лише після деталей). */
export function silpoListTags(row: Row): PromoTag[] {
  const special = rows(row.specialPrices);
  const out: PromoTag[] = [];
  for (const p of rows(row.promotions)) {
    if (p.type !== 'promo') continue;
    const id = String(p.id ?? '');
    const known = SILPO[id];
    if (known) out.push(tag(`silpo:${id}`, known.label, known.where, { note: silpoNote(id, special) }));
  }
  return mergeTags(out);
}

const dayOf = (v: unknown): string | null =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;

/** `stopAt` опівночі — це вже наступний день після останнього. */
function lastDayOf(v: unknown): string | null {
  const day = dayOf(v);
  if (!day) return null;
  return /T00:00(:00)?/.test(String(v)) ? addDays(day, -1) : day;
}

/** Теги з деталей товару Сільпо (`products/{id}`): назви й дати акцій. */
export function silpoDetailTags(detail: Row): PromoTag[] {
  const special = rows(detail.specialPrices);
  const dated: PromoTag[] = [];
  for (const p of rows(detail.promotionsDetails)) {
    if (p.type != null && p.type !== 'promo') continue;
    const id = String(p.id ?? '');
    const known = SILPO[id];
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    if (!id || (!known && !name)) continue;
    dated.push(
      tag(`silpo:${id}`, known?.label ?? name, known ? known.where : null, {
        startDate: dayOf(p.startAt),
        endDate: lastDayOf(p.stopAt),
        note: silpoNote(id, special),
      }),
    );
  }
  return mergeTags(silpoListTags(detail), dated);
}

const MONTHS = [
  'січня',
  'лютого',
  'березня',
  'квітня',
  'травня',
  'червня',
  'липня',
  'серпня',
  'вересня',
  'жовтня',
  'листопада',
  'грудня',
];
const MONTH_RE = MONTHS.join('|');

function dayKeyOf(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000)) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Період акції з опису АТБ: «з 25.12.2026 по 26.12.2026», «з 23 до 29 грудня 2026». */
export function parseAtbPeriod(descriptionHtml: string): { startDate: string; endDate: string } | null {
  const text = descriptionHtml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ');
  const from = "(?:^|[^a-zа-яіїєґ'’])з\\s+";
  const numeric = text.match(
    new RegExp(`${from}(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})\\s+(?:по|до)\\s+(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})`, 'i'),
  );
  if (numeric) {
    const [, d1, m1, y1, d2, m2, y2] = numeric.map(Number);
    const startDate = dayKeyOf(y1, m1, d1);
    const endDate = dayKeyOf(y2, m2, d2);
    return startDate && endDate ? { startDate, endDate } : null;
  }
  const named = text.match(
    new RegExp(
      `${from}(\\d{1,2})(?:\\s+(${MONTH_RE}))?\\s+(?:по|до)\\s+(\\d{1,2})\\s+(${MONTH_RE})\\s+(\\d{4})`,
      'i',
    ),
  );
  if (!named) return null;
  const endMonth = MONTHS.indexOf(named[4].toLowerCase()) + 1;
  const startMonth = named[2] ? MONTHS.indexOf(named[2].toLowerCase()) + 1 : endMonth;
  const year = Number(named[5]);
  const startDate = dayKeyOf(startMonth > endMonth ? year - 1 : year, startMonth, Number(named[1]));
  const endDate = dayKeyOf(year, endMonth, Number(named[3]));
  return startDate && endDate ? { startDate, endDate } : null;
}

/** 'DD.MM.YYYY HH:MM:SS' → 'YYYY-MM-DD'. */
function atbDate(v: string | null): string | null {
  const m = v?.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  return m ? dayKeyOf(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** Тег групи акцій АТБ. Період з опису — якщо він ще чинний, інакше `endDate`. */
export function atbActionTag(action: AtbAction, today: string): PromoTag {
  const title = action.title.trim();
  let label: string;
  let where: PromoWhere;
  if (/картк/i.test(title)) {
    label = 'З карткою АТБ';
    where = 'card';
  } else if (/лояльн|додат/i.test(title)) {
    const pct = title.match(/[-−–]\s?(\d+)\s?%/)?.[1] ?? '10';
    label = `−${pct}% з додатком АТБ`;
    where = 'app';
  } else {
    label = title.replace(/[!\s]+$/, '');
    where = 'store';
  }
  const period = action.description ? parseAtbPeriod(action.description) : null;
  const dates =
    period && period.endDate >= today ? period : { startDate: null, endDate: atbDate(action.endDate) };
  return tag(`atb:${action.id}`, label, where, dates);
}

/** Прапорці товару АТБ (zakaz): ціна з карткою, лише онлайн. */
export function atbProductTags(row: Row): PromoTag[] {
  const out: PromoTag[] = [];
  const card = cents(row.cardPrice);
  if (card != null) {
    out.push(tag('atb:card', 'З карткою АТБ', 'card', { note: `з карткою ${formatMoneyUah(card)}` }));
  }
  if (row.isOnlineOnly === true) out.push(tag('atb:online', 'Тільки онлайн', 'online'));
  return out;
}

/** Без повторів за `key`: перший тег лишається, порожні поля заповнюються з наступних. */
export function mergeTags(...lists: (readonly PromoTag[] | null | undefined)[]): PromoTag[] {
  const out: PromoTag[] = [];
  const index = new Map<string, number>();
  for (const list of lists) {
    for (const t of list ?? []) {
      const i = index.get(t.key);
      if (i == null) {
        index.set(t.key, out.length);
        out.push(t);
        continue;
      }
      const cur = out[i];
      out[i] = {
        ...cur,
        where: cur.where ?? t.where,
        startDate: cur.startDate ?? t.startDate,
        endDate: cur.endDate ?? t.endDate,
        note: cur.note ?? t.note,
      };
    }
  }
  return withoutDuplicateCard(out);
}

/** Група «з карткою» і ціна з карткою — одна умова: лишаємо тег групи з ціною в примітці. */
function withoutDuplicateCard(tags: PromoTag[]): PromoTag[] {
  const card = tags.find((t) => t.key === 'atb:card');
  const group = tags.find((t) => t.where === 'card' && t.key !== 'atb:card');
  if (!card || !group) return tags;
  return tags.filter((t) => t !== card).map((t) => (t === group ? { ...t, note: t.note ?? card.note } : t));
}

export function isTagEnded(tag: PromoTag, today: string): boolean {
  return tag.endDate != null && tag.endDate < today;
}

/** Є дати, і всі вже минули: акція закінчилась. */
export function allDatedTagsEnded(tags: readonly PromoTag[] | null | undefined, today: string): boolean {
  const dated = (tags ?? []).filter((t) => t.endDate != null);
  return dated.length > 0 && dated.every((t) => isTagEnded(t, today));
}

/** Знижка діє лише онлайн. */
export function isOnlineOnly(tags: readonly PromoTag[] | null | undefined): boolean {
  return (tags ?? []).some((t) => t.where === 'online');
}
