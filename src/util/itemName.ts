/** Pure item-name helpers (no DB imports — safe for migrations and tests). */

/** Normalize product names for frequency / promo matching. */
export function normalizeItemName(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/['’ʼ‘`´]/g, '')
    .replace(/[^a-zа-яіїєґ0-9\s]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Skip checkout noise (bags, etc.) from often-buy / proposals. */
export function isJunkItemName(name: string): boolean {
  const n = normalizeItemName(name);
  if (!n) return true;
  if (/^(пакет|пакетик|пакети|торба|сумка|пакет\s*майка|майка)(\s|$)/i.test(n)) return true;
  if (n === 'пакет' || n.startsWith('пакет ') || n.endsWith(' пакет')) return true;
  if (/пакет\s*(майка|поліетилен|поліетиленовий)/i.test(n)) return true;
  return false;
}
