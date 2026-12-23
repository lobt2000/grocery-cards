import { getDb, withWriteLock, withWriteTransaction } from '../db/database';
import { secrets } from '../storage/secrets';

const LEGACY_KEY = 'sync_diagnostics_json';
const KEEP = 50;
const INSERT = `INSERT INTO diagnostics (store, at, summary, sample) VALUES (?, ?, ?, ?)`;

export type SyncDiagnostic = {
  store: 'silpo' | 'atb';
  at: string;
  summary: string;
  sample?: string;
};

let legacyImport: Promise<void> | null = null;

/** Move entries from the old SecureStore blob into SQLite, once. */
function importLegacy(): Promise<void> {
  legacyImport ??= (async () => {
    const raw = await secrets.getRaw(LEGACY_KEY);
    if (!raw) return;
    let list: SyncDiagnostic[] = [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed as SyncDiagnostic[];
    } catch {
      // unreadable: just drop it
    }
    if (list.length) {
      await withWriteTransaction(async (txn) => {
        // Stored newest first; insert oldest first so ids follow time.
        for (const e of [...list].reverse()) {
          if (!e?.store || !e.at || !e.summary) continue;
          await txn.runAsync(INSERT, e.store, e.at, e.summary, e.sample ?? null);
        }
      });
    }
    await secrets.setRaw(LEGACY_KEY, null);
  })().catch((e) => {
    legacyImport = null;
    console.warn('diagnostics import failed', e);
  });
  return legacyImport;
}

/** Never throws: diagnostics must not break the sync that reports them. */
export async function appendDiagnostic(entry: SyncDiagnostic): Promise<void> {
  try {
    await importLegacy();
    await withWriteLock(async () => {
      const db = await getDb();
      await db.runAsync(INSERT, entry.store, entry.at, entry.summary, entry.sample ?? null);
      await db.runAsync(
        `DELETE FROM diagnostics WHERE id NOT IN (SELECT id FROM diagnostics ORDER BY id DESC LIMIT ?)`,
        KEEP,
      );
    });
  } catch (e) {
    console.warn('appendDiagnostic failed', e);
  }
}

export async function getDiagnostics(): Promise<SyncDiagnostic[]> {
  try {
    await importLegacy();
    const db = await getDb();
    const rows = await db.getAllAsync<Omit<SyncDiagnostic, 'sample'> & { sample: string | null }>(
      `SELECT store, at, summary, sample FROM diagnostics ORDER BY id DESC LIMIT ?`,
      KEEP,
    );
    return rows.map((r) => ({ ...r, sample: r.sample ?? undefined }));
  } catch (e) {
    console.warn('getDiagnostics failed', e);
    return [];
  }
}
