import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getAtbBearer } from '../atb/auth';
import { fetchAtbLoyaltyCodeWithFreshness } from '../atb/profile';
import { t } from '../i18n/uk';
import { runSaleNotifyCycle } from '../notifications/runner';
import { runMonthlySummary } from '../notifications/monthlyRunner';
import { CARD_SOURCE_MANUAL, secrets } from '../storage/secrets';
import { fetchAndStoreSilpoLoyaltyCard } from '../silpo/mcpClient';
import { syncAllReceipts } from '../sync/receipts';
import { likelyFirstStore } from '../home/likelyStore';
import { loadRecentReceiptTimes } from '../home/loadReceiptTimes';
import { staleCodeLine } from '../util/savedAt';
import { singleFlight } from '../util/singleFlight';
import type { TillStore } from '../util/tillSymbol';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Auto-refresh intervals: ATB's wallet code may rotate; a Silpo card number does not. */
const AUTO_REFRESH_MS: Record<TillStore, number> = { atb: 60_000, silpo: 6 * 60 * 60_000 };
/** Module-level so remounting Home doesn't re-trigger fetches. */
const lastAutoAt: Record<TillStore, number> = { silpo: 0, atb: 0 };
/** After a failed fetch, retry automatically this soon (not after the full interval). */
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;

/** Fetch one store's code. Concurrent callers (focus, resume, ↻) share one request. */
export function fetchTillCode(store: TillStore, auto: boolean): Promise<boolean> {
  return singleFlight(`till-code:${store}:${auto ? 'auto' : 'manual'}`, async () => {
    if (store === 'silpo') {
      if (!(await secrets.getSilpoAccessToken())) return false;
      await fetchAndStoreSilpoLoyaltyCard({ keepManual: auto });
      return true;
    }
    if (!(await getAtbBearer())) return false;
    // A cached code is not an update — only report a fresh one.
    return (await fetchAtbLoyaltyCodeWithFreshness()).fresh;
  });
}

/** Whether a background refresh is due (never clobbers a manually entered Silpo code). */
async function autoRefreshDue(store: TillStore, now: number): Promise<boolean> {
  if (store === 'silpo') {
    const source = await secrets.getSilpoCardSource();
    if (source === CARD_SOURCE_MANUAL) return false;
    // Untagged = saved by the old picker (may be an internal id): refresh right away.
    if (source == null && (await secrets.getSilpoCardPayload())) return lastAutoAt.silpo === 0;
  }
  return now - lastAutoAt[store] >= AUTO_REFRESH_MS[store];
}

export function useHomeCards() {
  const [silpo, setSilpo] = useState<string | null>(null);
  const [atb, setAtb] = useState<string | null>(null);
  const [silpoLoggedIn, setSilpoLoggedIn] = useState(false);
  const [atbLoggedIn, setAtbLoggedIn] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codeBusy, setCodeBusy] = useState<Record<TillStore, boolean>>({ silpo: false, atb: false });
  /** Last refresh attempt failed while logged in: the saved code is shown (offline at the till). */
  const [codeStale, setCodeStale] = useState<Record<TillStore, boolean>>({ silpo: false, atb: false });
  /** Card shown on top: the store you're more likely to be in right now. */
  const [firstStore, setFirstStore] = useState<TillStore>('silpo');
  const [updatedAt, setUpdatedAt] = useState<Record<TillStore, number | null>>({ silpo: null, atb: null });

  const load = useCallback(async () => {
    setSilpo(await secrets.getSilpoCardPayload());
    setAtb(await secrets.getAtbCardPayload());
    setSilpoLoggedIn(Boolean(await secrets.getSilpoAccessToken()));
    setAtbLoggedIn(Boolean(await getAtbBearer()));
    setUpdatedAt({
      silpo: await secrets.getSilpoCardUpdatedAt(),
      atb: await secrets.getAtbCardUpdatedAt(),
    });
    // Best-effort: no receipts or a DB error keeps the default order.
    setFirstStore(likelyFirstStore(await loadRecentReceiptTimes().catch(() => []), new Date()));
  }, []);

  /** Refresh one store's code with a spinner; errors keep the cached code. */
  const refreshCode = useCallback(
    async (store: TillStore, auto = false): Promise<boolean> => {
      setCodeBusy((b) => ({ ...b, [store]: true }));
      const started = Date.now();
      lastAutoAt[store] = started; // stamped first so focus + resume don't double-fire
      let ok = false;
      try {
        ok = await fetchTillCode(store, auto);
        return ok;
      } catch {
        // Offline etc.: allow another automatic try soon instead of after the full interval.
        lastAutoAt[store] = started - AUTO_REFRESH_MS[store] + RETRY_AFTER_FAILURE_MS;
        return false;
      } finally {
        // Only a logged-in store can fail to refresh; a manual Silpo code is never "stale".
        const loggedIn = await (store === 'silpo'
          ? (async () =>
              Boolean(await secrets.getSilpoAccessToken()) &&
              (await secrets.getSilpoCardSource()) !== CARD_SOURCE_MANUAL)()
          : getAtbBearer().then(Boolean)
        ).catch(() => false);
        setCodeStale((c) => ({ ...c, [store]: loggedIn && !ok }));
        setCodeBusy((b) => ({ ...b, [store]: false }));
        await load().catch(() => {});
      }
    },
    [load],
  );

  const autoRefreshCodes = useCallback(async () => {
    const now = Date.now();
    const due = await Promise.all(
      (['silpo', 'atb'] as const).map(async (s) => ((await autoRefreshDue(s, now)) ? s : null)),
    );
    await Promise.all(
      due.filter((s): s is TillStore => s != null).map((s) => refreshCode(s, true)),
    );
  }, [refreshCode]);

  useFocusEffect(
    useCallback(() => {
      // Once a month, on the first open after the 1st (backup for the background task).
      void runMonthlySummary();
      load()
        .then(autoRefreshCodes)
        .catch((e) => setSyncMsg(errorText(e)));
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') autoRefreshCodes().catch(() => {});
      });
      return () => sub.remove();
    }, [load, autoRefreshCodes]),
  );

  const onRefresh = useCallback(async () => {
    setBusy(true);
    setSyncMsg(null);
    try {
      await load();
      const notes: string[] = [];
      // A manually entered Silpo code is replaced only by the explicit ↻ button.
      const silpoManual = (await secrets.getSilpoCardSource()) === CARD_SOURCE_MANUAL;
      const qrJob = Promise.all([
        silpoManual
          ? Promise.resolve()
          : refreshCode('silpo').then((ok) => ok && notes.push(t.home.silpoQrOk)),
        refreshCode('atb').then((ok) => ok && notes.push(t.home.atbQrOk)),
      ]);

      let synced = false;
      const syncJob = syncAllReceipts({ rebuildStats: true }).then(
        (sync) => {
          synced = true;
          notes.push(...sync.notes);
        },
        (e) => {
          notes.push(errorText(e));
        },
      );
      await Promise.all([syncJob, qrJob]);
      // Receipts are fresh, so only rebuild matches and notify; never blocks the UI.
      if (synced) void runSaleNotifyCycle({ skipNetworkSync: true }).catch(() => {});

      await load();
      setSyncMsg(notes.length ? notes.join(' · ') : t.home.syncNothing);
    } catch (e) {
      setSyncMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  }, [load, refreshCode]);

  const silpoStatus = silpoLoggedIn
    ? silpo
      ? t.home.silpoLoggedCached
      : t.home.silpoLoggedNoCard
    : t.home.silpoNotLogged;

  const atbStatus = atbLoggedIn
    ? atb
      ? t.home.atbLoggedReady
      : t.home.atbLoggedRefresh
    : t.home.atbNotLogged;

  const atbEmpty = atbLoggedIn ? t.home.atbEmptyLogged : t.home.atbEmpty;

  return {
    silpo,
    atb,
    silpoLoggedIn,
    atbLoggedIn,
    syncMsg,
    busy,
    codeBusy,
    onRefresh,
    refreshCode,
    silpoStatus,
    atbStatus,
    atbEmpty,
    silpoEmpty: t.home.silpoEmpty,
    firstStore,
    staleLine: (store: TillStore) =>
      codeStale[store] && (store === 'silpo' ? silpo : atb) ? staleCodeLine(updatedAt[store], new Date()) : null,
  };
}
