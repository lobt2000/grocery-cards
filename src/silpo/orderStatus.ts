/**
 * Whether a Silpo order was really bought. The API documents no status list, so this reads every
 * status-like field (text, nested `{ name }`, flags and dates) and looks for a cancellation.
 */
type Json = Record<string, unknown>;

const STATUS_KEY = /^(order)?_?(status|state)_?(name|title|text|code|description|slug|key|value)?$/i;
const CANCEL_KEY = /^(is)?_?cancell?ed(_?(at|date|on))?$|^cancell?ation_?(date|reason)$/i;
const CANCELLED = /cancel|reject|declin|annul|скасов|відмін|відхил|анульов/i;
/** «not_cancelled», «cancellable»: the word is there, the cancellation is not. */
const NOT_CANCELLED = /\bnot?[\s_-]*cancel|cancell?able|не\s*скасов/i;

/** Status values of an order as text, for the filter and for diagnostics. */
export function orderStatuses(order: unknown): string[] {
  if (!order || typeof order !== 'object') return [];
  const out: string[] = [];
  for (const [key, value] of Object.entries(order as Json)) {
    if (!STATUS_KEY.test(key) || value == null) continue;
    if (typeof value === 'string' || typeof value === 'number') out.push(String(value));
    else if (typeof value === 'object' && !Array.isArray(value)) {
      for (const v of Object.values(value as Json)) if (typeof v === 'string') out.push(v);
    }
  }
  return out;
}

export function isCancelledOrder(order: unknown): boolean {
  if (!order || typeof order !== 'object') return false;
  const flagged = Object.entries(order as Json).some(
    ([k, v]) => CANCEL_KEY.test(k) && Boolean(v) && v !== 'false' && v !== '0',
  );
  return flagged || orderStatuses(order).some((s) => CANCELLED.test(s) && !NOT_CANCELLED.test(s));
}
