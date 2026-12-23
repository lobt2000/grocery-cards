import { getAtbBearer } from '../atb/auth';
import { syncAtbReceipts } from '../atb/receipts';
import { rebuildItemStats } from '../db/frequency';
import { t } from '../i18n/uk';
import { syncSilpoOfflineOrders } from '../silpo/mcpClient';
import { secrets } from '../storage/secrets';

export type ReceiptSyncResult = {
  notes: string[];
  silpoInserted: number;
  atbInserted: number;
  atbUpdated: number;
  atbFetched: number;
  statsCount: number;
};

/** Run Silpo + ATB receipt sync in parallel, then rebuild often-buy stats. */
export async function syncAllReceipts(opts?: {
  rebuildStats?: boolean;
}): Promise<ReceiptSyncResult> {
  const rebuildStats = opts?.rebuildStats !== false;
  const notes: string[] = [];
  let silpoInserted = 0;
  let atbInserted = 0;
  let atbUpdated = 0;
  let atbFetched = 0;

  const silpoToken = await secrets.getSilpoAccessToken();
  const atbBearer = await getAtbBearer();

  const jobs: Promise<void>[] = [];

  if (silpoToken) {
    jobs.push(
      (async () => {
        try {
          const r = await syncSilpoOfflineOrders();
          silpoInserted = r.inserted;
          notes.push(t.sync.silpoInserted(r.inserted));
          if (r.note) notes.push(`Сільпо: ${r.note}`);
        } catch (e) {
          notes.push(t.sync.silpoErr(e instanceof Error ? e.message : String(e)));
        }
      })(),
    );
  } else {
    notes.push(t.sync.silpoNotLogged);
  }

  if (atbBearer) {
    jobs.push(
      (async () => {
        try {
          const r = await syncAtbReceipts();
          atbInserted = r.inserted;
          atbUpdated = r.updated;
          atbFetched = r.fetched;
          notes.push(t.sync.atbLine(r.inserted, r.updated, r.fetched));
        } catch (e) {
          notes.push(t.sync.atbErr(e instanceof Error ? e.message : String(e)));
        }
      })(),
    );
  } else {
    notes.push(t.sync.atbNotLogged);
  }

  await Promise.all(jobs);

  let statsCount = 0;
  if (rebuildStats) {
    try {
      statsCount = await rebuildItemStats();
      notes.push(t.sync.oftenBuy(statsCount));
    } catch {
      // non-fatal
    }
  }

  return { notes, silpoInserted, atbInserted, atbUpdated, atbFetched, statsCount };
}
