import type { SaleChange, SaleSnapshotRow } from './types';

export type MatchLike = {
  itemName: string;
  productKey: string | null;
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
  /** Normalised receipt item name (stable when the matched product changes). */
  itemNorm?: string;
};

export function itemKeyForMatch(m: MatchLike): string {
  if (m.productKey && m.productKey.trim()) return m.productKey.trim();
  return `name:${m.itemName.trim().toLowerCase()}`;
}

/** Keys are unique in the result: two often-buy items can share one product key. */
export function matchesToSnapshotRows(matches: MatchLike[]): SaleSnapshotRow[] {
  const byKey = new Map<string, SaleSnapshotRow>();
  for (const m of matches) {
    const itemKey = itemKeyForMatch(m);
    const silpo = m.silpoOnSale ? (m.silpoPriceCents ?? 0) : null;
    const atb = m.atbOnSale ? (m.atbPriceCents ?? 0) : null;
    if (silpo == null && atb == null) continue;
    const seen = byKey.get(itemKey);
    if (!seen) {
      byKey.set(itemKey, { itemKey, name: m.itemName, silpoSaleCents: silpo, atbSaleCents: atb });
    } else {
      seen.silpoSaleCents ??= silpo;
      seen.atbSaleCents ??= atb;
    }
  }
  return [...byKey.values()];
}

function shopMask(row: SaleSnapshotRow): number {
  return (row.silpoSaleCents != null ? 1 : 0) | (row.atbSaleCents != null ? 2 : 0);
}

/** A new sale in this shop, or a lower price; an ended sale or a higher price is no news. */
function better(prev: number | null, next: number | null): boolean {
  if (next == null) return false;
  return prev == null || (next > 0 && prev > 0 && next < prev);
}

/** Changes worth a «new sales» notification. */
export function diffSaleSnapshots(
  prev: SaleSnapshotRow[],
  next: SaleSnapshotRow[],
): SaleChange[] {
  const prevMap = new Map(prev.map((r) => [r.itemKey, r]));
  const changes: SaleChange[] = [];
  for (const n of next) {
    const p = prevMap.get(n.itemKey);
    if (!p) {
      changes.push({ ...n, kind: 'new' });
      continue;
    }
    if (!better(p.silpoSaleCents, n.silpoSaleCents) && !better(p.atbSaleCents, n.atbSaleCents)) continue;
    changes.push({ ...n, kind: shopMask(p) !== shopMask(n) ? 'shop' : 'price' });
  }
  return changes;
}

/**
 * `buildSaleMatches` swallows per-shop network errors, so a failed shop looks like
 * "all its sales ended" and would re-notify everything on the next good run.
 * If a shop had 2+ sales and now has none at all, keep its previous values.
 */
export function carryOverMissingShops(
  prev: SaleSnapshotRow[],
  next: SaleSnapshotRow[],
  /** Known fetch failures; when given, exactly these shops are carried over (any count). */
  failedStores?: readonly ('silpo' | 'atb')[],
): SaleSnapshotRow[] {
  const out = new Map(next.map((r) => [r.itemKey, { ...r }]));
  const shops = [
    ['silpo', 'silpoSaleCents'],
    ['atb', 'atbSaleCents'],
  ] as const;
  for (const [store, field] of shops) {
    if (failedStores) {
      if (!failedStores.includes(store)) continue;
    } else if (next.some((r) => r[field] != null)) continue;
    const had = prev.filter((r) => r[field] != null);
    if (!failedStores && had.length < 2) continue;
    for (const p of had) {
      const row = out.get(p.itemKey) ?? {
        itemKey: p.itemKey,
        name: p.name,
        silpoSaleCents: null,
        atbSaleCents: null,
      };
      row[field] = p[field];
      out.set(p.itemKey, row);
    }
  }
  return [...out.values()];
}
