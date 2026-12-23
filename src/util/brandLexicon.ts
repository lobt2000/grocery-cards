/**
 * Словник брендів, зібраний з каталогів обох мереж (поле `brand` / `brandTitle`).
 * У чеках бренду окремим полем немає: шукаємо в назві будь-який бренд, який уже бачили в каталозі.
 */
import { catalogBrandKey, isProductWord, type ProductName } from './productName';

/** Перше слово ключа → ключі (довші спершу). */
const byFirst = new Map<string, string[]>();
let version = 0;

/** Слова, які бувають і брендом, і звичайним словом у назві. */
const AMBIGUOUS = new Set([
  'україн', 'домашн', 'класичн', 'селянськ', 'фермерськ', 'свіж', 'смачн', 'натуральн', 'люкс', 'екстра',
  'преміум', 'чудо', 'мрія', 'корона', 'щедр', 'gold', 'premium', 'classic', 'extra', 'bio',
]);

function usable(key: string, raw: string): boolean {
  const words = key.split(' ');
  if (key.length < 3) return false;
  if (words.length === 1 && (AMBIGUOUS.has(key) || isProductWord(raw.trim()))) return false;
  return true;
}

export function rememberBrand(name: string | null | undefined): void {
  const key = catalogBrandKey(name);
  if (!key || !usable(key, name ?? '')) return;
  const first = key.split(' ')[0];
  const list = byFirst.get(first) ?? [];
  if (list.includes(key)) return;
  list.push(key);
  list.sort((a, b) => b.length - a.length);
  byFirst.set(first, list);
  version += 1;
}

const found = new WeakMap<ProductName, { version: number; brand: string | null }>();

/** Найдовший відомий бренд, що стоїть у назві підряд; null — немає. */
export function lexiconBrand(p: ProductName): string | null {
  const hit = found.get(p);
  if (hit && hit.version === version) return hit.brand;
  let best: string | null = null;
  p.stems.forEach((stem, i) => {
    for (const key of byFirst.get(stem) ?? []) {
      if (best && best.length >= key.length) break;
      const words = key.split(' ');
      if (words.every((w, j) => p.stems[i + j] === w)) best = key;
    }
  });
  found.set(p, { version, brand: best });
  return best;
}

/** Для тестів. */
export function clearBrandLexicon(): void {
  byFirst.clear();
  version += 1;
}
