export type JsonRow = Record<string, unknown>;

/** Plain JSON object (not null, not an array). */
export const isRow = (v: unknown): v is JsonRow =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** Collect arrays nested under common API wrapper keys (depth-limited). */
export function collectArrays(root: unknown, depth = 0): unknown[][] {
  if (depth > 4 || root == null) return [];
  if (Array.isArray(root)) return [root];
  if (typeof root !== 'object') return [];
  const out: unknown[][] = [];
  for (const [k, v] of Object.entries(root as Record<string, unknown>)) {
    if (Array.isArray(v)) out.push(v);
    else if (v && typeof v === 'object') out.push(...collectArrays(v, depth + 1));
    void k;
  }
  return out;
}

export function summarizeShape(data: unknown): string {
  if (data == null) return 'null';
  if (typeof data === 'string') return `string:${data.slice(0, 80)}`;
  if (Array.isArray(data)) return `array(len=${data.length})`;
  if (typeof data === 'object') {
    const keys = Object.keys(data as object);
    const arrays = collectArrays(data);
    const lens = arrays.map((a) => a.length).join(',');
    return `object keys=[${keys.slice(0, 12).join(',')}] arrays=[${lens || 'none'}]`;
  }
  return typeof data;
}

/** Prefer the richest-looking list of objects for receipt/order rows. */
export function pickBestObjectArray(data: unknown): unknown[] {
  const arrays = collectArrays(data);
  let best: unknown[] = [];
  for (const arr of arrays) {
    const objects = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    if (objects.length > best.length) best = objects;
  }
  return best;
}

function looksLikeOrderRow(row: Record<string, unknown>): boolean {
  return (
    row.loyaltyFactId != null ||
    row.LoyaltyFactId != null ||
    row.chequeId != null ||
    row.checkId != null ||
    row.orderId != null ||
    row.orderNumber != null ||
    row.sumReg != null ||
    Array.isArray(row.chequeLines) ||
    Array.isArray(row.items) ||
    Array.isArray(row.products)
  );
}

/**
 * Prefer arrays of cheque/order headers over nested line arrays (chequeLines).
 * Picking the longest nested lines list was causing ~30 "skipped" in-store rows.
 */
export function pickBestOrderArray(data: unknown): unknown[] {
  const arrays = collectArrays(data);
  let best: unknown[] = [];
  let bestScore = -1;
  for (const arr of arrays) {
    const objects = arr.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Record<
      string,
      unknown
    >[];
    if (!objects.length) continue;
    const orderish = objects.filter(looksLikeOrderRow).length;
    const score = orderish * 1000 + objects.length;
    // Require at least one order-like row when any array has them
    if (orderish === 0 && bestScore >= 1000) continue;
    if (score > bestScore) {
      bestScore = score;
      best = objects;
    }
  }
  if (bestScore >= 1000) return best;
  return pickBestObjectArray(data);
}

/** First non-empty value stored under `key`, searching the whole tree depth-first. */
export function deepFind(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = deepFind(item, key);
      if (found != null && found !== '') return found;
    }
    return undefined;
  }
  const record = obj as Record<string, unknown>;
  if (record[key] != null && record[key] !== '') return record[key];
  for (const value of Object.values(record)) {
    const found = deepFind(value, key);
    if (found != null && found !== '') return found;
  }
  return undefined;
}
