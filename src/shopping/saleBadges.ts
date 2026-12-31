import { matchesToSnapshotRows } from '../notifications/diff';
import type { SaleSnapshotRow } from '../notifications/types';
import { loadSavedSaleMatches } from '../sync/saleMatches/saved';

/** Older sales are likely over: better no badge than a wrong price. */
const MAX_AGE_MS = 3 * 86_400_000;

/**
 * Sales for the list's «акція» badges, from the last complete «Пропозиції» scan. Not from the
 * notification snapshot: that one is written only while sale notifications are on.
 */
export async function loadSaleBadges(now: Date): Promise<SaleSnapshotRow[]> {
  const saved = await loadSavedSaleMatches();
  if (!saved || now.getTime() - Date.parse(saved.builtAt) > MAX_AGE_MS) return [];
  return matchesToSnapshotRows(saved.matches);
}
