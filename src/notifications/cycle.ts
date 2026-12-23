/** Pure orchestration of one notify run; I/O is injected (see runner.ts). */
import { canSendImmediate, localToday, shouldSendDigest } from './antiSpam';
import {
  carryOverMissingShops,
  diffSaleSnapshots,
  matchesToSnapshotRows,
  type MatchLike,
} from './diff';
import type { NotifySettings, SaleChange, SaleNotifyMeta, SaleSnapshotRow } from './types';

export type BuiltMatches = { matches: MatchLike[]; failedStores: ('silpo' | 'atb')[] };

export type SaleNotifyResult = { immediate: boolean; digest: boolean; changes: number };

export type CycleDeps = {
  now: () => Date;
  getSettings: () => Promise<NotifySettings>;
  getPermissionGranted: () => Promise<boolean>;
  syncReceipts: () => Promise<unknown>;
  /** Plain list, or with the stores whose offers failed to load this run. */
  buildMatches: () => Promise<MatchLike[] | BuiltMatches>;
  loadSnapshot: () => Promise<SaleSnapshotRow[]>;
  replaceSnapshot: (rows: SaleSnapshotRow[]) => Promise<void>;
  loadMeta: () => Promise<SaleNotifyMeta>;
  saveMeta: (meta: SaleNotifyMeta) => Promise<void>;
  presentImmediate: (changes: SaleChange[]) => Promise<boolean>;
  presentDigest: (count: number, names: string[]) => Promise<boolean>;
};

export type CycleOptions = {
  /** Skip the receipt sync (the caller has just synced). */
  skipNetworkSync?: boolean;
  /** Already built matches (the caller has just called buildSaleMatches). */
  matches?: MatchLike[];
  /** With `matches`: stores whose offers failed to load in that build. */
  failedStores?: ('silpo' | 'atb')[];
};

export async function runCycle(deps: CycleDeps, opts: CycleOptions = {}): Promise<SaleNotifyResult> {
  const result: SaleNotifyResult = { immediate: false, digest: false, changes: 0 };
  const settings = await deps.getSettings();
  if (!settings.immediate && !settings.digest) return result;
  if (!(await deps.getPermissionGranted())) return result;

  let matches = opts.matches;
  let failedStores = opts.failedStores;
  if (!matches) {
    if (!opts.skipNetworkSync) {
      try {
        await deps.syncReceipts();
      } catch {
        // keep going with the cached DB
      }
    }
    try {
      const built = await deps.buildMatches();
      if (Array.isArray(built)) matches = built;
      else ({ matches, failedStores } = built);
    } catch {
      matches = undefined;
    }
  }

  const prev = await deps.loadSnapshot();
  const meta = await deps.loadMeta();
  const now = deps.now();
  const today = localToday(now);
  const nextMeta: SaleNotifyMeta = { ...meta, lastRunAt: now.toISOString() };

  // Build failed: the digest may still use the cached list; the snapshot stays untouched.
  const current = matches ? matchesToSnapshotRows(matches) : prev;
  const stored = matches ? carryOverMissingShops(prev, current, failedStores) : prev;
  const changes = matches ? diffSaleSnapshots(prev, stored) : [];
  result.changes = changes.length;

  if (settings.immediate && changes.length > 0) {
    const gate = canSendImmediate(meta.immediateCount, meta.immediateCountDate, today);
    if (gate.ok && (await deps.presentImmediate(changes))) {
      result.immediate = true;
      nextMeta.immediateCount = gate.nextCount;
      nextMeta.immediateCountDate = gate.nextDate;
    }
  }

  const digestDue = shouldSendDigest({
    enabled: settings.digest,
    now,
    lastDigestDate: meta.lastDigestDate,
    onSaleCount: current.length,
  });
  if (digestDue && (await deps.presentDigest(current.length, current.map((r) => r.name)))) {
    result.digest = true;
    nextMeta.lastDigestDate = today;
  }

  // Meta first: if the snapshot write fails, the daily limits still hold.
  await deps.saveMeta(nextMeta);
  if (matches) await deps.replaceSnapshot(stored);
  return result;
}
