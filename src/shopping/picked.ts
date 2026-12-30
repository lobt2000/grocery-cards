/** A catalog product added to the list: which shop it was picked in and what it cost that day. */
export type Store = 'silpo' | 'atb';
export type Picked = { store: Store; cents: number | null; perKg: boolean; /** 'YYYY-MM-DD' */ day: string };

/** shopping_items.picked (JSON). Null for typed items and unreadable values. */
export function parsePicked(json: string | null | undefined): Picked | null {
  if (!json) return null;
  try {
    const p = JSON.parse(json) as Partial<Picked> | null;
    if (p?.store !== 'silpo' && p?.store !== 'atb') return null;
    if (typeof p.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.day)) return null;
    return {
      store: p.store,
      cents: typeof p.cents === 'number' ? p.cents : null,
      perKg: p.perKg === true,
      day: p.day,
    };
  } catch {
    return null;
  }
}
