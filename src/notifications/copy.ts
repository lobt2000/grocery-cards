import type { SaleChange } from './types';

export const IMMEDIATE_TITLE = 'Нові акції для тебе';
export const DIGEST_TITLE = 'Акції на сьогодні';

export function formatImmediateBody(changes: SaleChange[]): string {
  if (changes.length === 0) return '';
  if (changes.length === 1) {
    const c = changes[0];
    const shop =
      c.silpoSaleCents != null && c.atbSaleCents != null
        ? 'Сільпо/АТБ'
        : c.silpoSaleCents != null
          ? 'Сільпо'
          : 'АТБ';
    const known = [c.silpoSaleCents, c.atbSaleCents].filter(
      (v): v is number => v != null && v > 0,
    );
    if (!known.length) return `${c.name} · ${shop}`;
    const cents = Math.min(...known);
    return `${c.name} · ${shop} ${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)} ₴`;
  }
  const names = changes.slice(0, 2).map((c) => c.name);
  const rest = changes.length - names.length;
  return rest > 0 ? `${names.join(', ')} та ще ${rest}` : names.join(', ');
}

/** Ukrainian plural of «товар». */
function itemsWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'товар';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'товари';
  return 'товарів';
}

export function formatDigestBody(count: number, names: string[]): string {
  const head = `${count} ${itemsWord(count)} з твого списку на акції`;
  const sample = names.filter(Boolean).slice(0, 2);
  return sample.length ? `${head} · ${sample.join(', ')}` : head;
}
