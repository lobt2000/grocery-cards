/**
 * Picks the scannable loyalty code out of `silpo_get_loyalty_info`.
 * Pure (no expo imports) so it can be unit-tested.
 */

/**
 * Priority order. A literal QR/barcode string (if the API ever exposes one) wins over the card
 * number. Internal ids (personId, memberId) are NOT scannable — never use them.
 */
export const CARD_FIELDS = [
  'qr',
  'qrCode',
  'rawQr',
  'raw_qr',
  'barcode',
  'cardBarcode',
  'cardNumber',
  'card_number',
  'loyaltyCardNumber',
  'number',
] as const;

/** Subtrees that hold other numbers/barcodes (phone, coupons, offers…) — never a card. */
const EXCLUDED_KEY = /phone|coupon|offer|promo|voucher|address|gift|certificate|discount|product|order/i;
/** Ancestors that make a generic `number` trustworthy. */
const CARDISH_KEY = /card|loyal|account|rahun|рахун/i;

type Candidate = { value: string; field: string; priority: number; cardish: boolean; depth: number };

function asCode(v: unknown): string | null {
  if (typeof v === 'string' && v.trim()) return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

function walk(node: unknown, depth: number, cardish: boolean, out: Candidate[]): void {
  if (depth > 6 || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walk(item, depth + 1, cardish, out);
    return;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (EXCLUDED_KEY.test(key)) continue;
    const priority = (CARD_FIELDS as readonly string[]).indexOf(key);
    const code = priority >= 0 ? asCode(value) : null;
    // `number` alone is too generic: accept only at top level or under a card-like object.
    if (code && (key !== 'number' || depth === 0 || cardish)) {
      out.push({ value: code, field: key, priority, cardish, depth });
    }
    if (value && typeof value === 'object') {
      walk(value, depth + 1, cardish || CARDISH_KEY.test(key), out);
    }
  }
}

export function pickCardPayload(loyalty: unknown): { value: string; field: string } | null {
  const found: Candidate[] = [];
  walk(loyalty, 0, false, found);
  if (!found.length) return null;
  found.sort(
    (a, b) =>
      a.priority - b.priority ||
      Number(b.cardish) - Number(a.cardish) ||
      a.depth - b.depth,
  );
  return { value: found[0].value, field: found[0].field };
}
