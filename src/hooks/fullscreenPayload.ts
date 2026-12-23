import type { TillStore } from '../util/tillSymbol';

/** A code loaded by the fullscreen screen, tagged with the store it belongs to. */
export type HeldCode = { store: TillStore; payload: string } | null;

/**
 * What the fullscreen screen may show for `store`. A code held for another store is never shown
 * (the route is reused when the widget switches store while fullscreen is open).
 */
export function visiblePayload(held: HeldCode, store: TillStore, paramPayload: string | undefined): string | null {
  if (held && held.store === store) return held.payload;
  return paramPayload || null;
}
