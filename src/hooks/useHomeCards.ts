import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getAtbBearer } from '../atb/auth';
import { atbValidity } from '../atb/tillCode';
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

/**
 * Only the Silpo card number comes from an API. The ATB till code is imported from the official app
 * (see atb/tillCode.ts) and nothing here may replace it.
 */
const AUTO_REFRESH_MS = 6 * 60 * 60_000;
/** Module-level so remounting Home doesn't re-trigger fetches. */
let lastAutoAt = 0;
/** After a failed fetch, retry automatically this soon (not after the full interval). */
const RETRY_AFTER_FAILURE_MS = 5 * 60_000;

/** Fetch the Silpo card number. Concurrent callers (focus, resume, ↻) share one request. */
function fetchSilpoCard(auto: boolean): Promise<boolean> {
  return singleFlight(`silpo-card:${auto ? 'auto' : 'manual'}`, async () => {
    if (!(await secrets.getSilpoAccessToken())) return false;
    await fetchAndStoreSilpoLoyaltyCard({ keepManual: auto });
    return true;
  });
}

/** Whether a background refresh is due (never clobbers a manually entered Silpo code). */
async function autoRefreshDue(now: number): Promise<boolean> {
  const source = await secrets.getSilpoCardSource();
  if (source === CARD_SOURCE_MANUAL) return false;
  // Untagged = saved by the old picker (may be an internal id): refresh right away.
  if (source == null && (await secrets.getSilpoCardPayload())) return lastAutoAt === 0;
  return now - lastAutoAt >= AUTO_REFRESH_MS;
}

export function useHomeCards() {
  const [silpo, setSilpo] = useState<string | null>(null);
  const [atb, setAtb] = useState<string | null>(null);
  const [silpoLoggedIn, setSilpoLoggedIn] = useState(false);
  const [atbLoggedIn, setAtbLoggedIn] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  /** Last refresh attempt failed while logged in: the saved number is shown (offline at the till). */
  const [codeStale, setCodeStale] = useState(false);
  /** Card shown on top: the store you're more likely to be in right now. */
  const [firstStore, setFirstStore] = useState<TillStore>('silpo');
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    setSilpo(await secrets.getSilpoCardPayload());
    setAtb(await secrets.getAtbCardPayload());
    setSilpoLoggedIn(Boolean(await secrets.getSilpoAccessToken()));
    setUpdatedAt(await secrets.getSilpoCardUpdatedAt());
    // Best-effort: no receipts or a DB error keeps the default order.
    setFirstStore(likelyFirstStore(await loadRecentReceiptTimes().catch(() => []), new Date()));
    // Last: it may wait for the network, and the cards must not swap places under a finger.
    setAtbLoggedIn(Boolean(await getAtbBearer()));
  }, []);

  /** Refresh the Silpo card with a spinner; errors keep the cached number. */
  const refreshCode = useCallback(
    async (auto = false): Promise<boolean> => {
      setCodeBusy(true);
      const started = Date.now();
      lastAutoAt = started; // stamped first so focus + resume don't double-fire
      let ok = false;
      try {
        ok = await fetchSilpoCard(auto);
        return ok;
      } catch {
        // Offline etc.: allow another automatic try soon instead of after the full interval.
        lastAutoAt = started - AUTO_REFRESH_MS + RETRY_AFTER_FAILURE_MS;
        return false;
      } finally {
        // Only a logged-in store can fail to refresh; a manual code is never "stale".
        const loggedIn = await (async () =>
          Boolean(await secrets.getSilpoAccessToken()) &&
          (await secrets.getSilpoCardSource()) !== CARD_SOURCE_MANUAL)().catch(() => false);
        setCodeStale(loggedIn && !ok);
        setCodeBusy(false);
        await load().catch(() => {});
      }
    },
    [load],
  );

  const autoRefreshCodes = useCallback(async () => {
    if (await autoRefreshDue(Date.now())) await refreshCode(true);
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
      const qrJob = silpoManual
        ? Promise.resolve()
        : refreshCode().then((ok) => {
            if (ok) notes.push(t.home.silpoQrOk);
          });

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

  const validity = atbValidity(atb, new Date());
  const atbLogin = atbLoggedIn ? t.home.atbLoggedIn : t.home.atbNotLogged;
  const atbStatus = validity && !validity.expired ? `${atbLogin} · ${validity.text}` : atbLogin;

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
    atbWarn: validity?.expired ? t.home.atbExpired : null,
    atbEmpty: t.home.atbEmpty,
    silpoEmpty: t.home.silpoEmpty,
    firstStore,
    silpoWarn: !codeStale ? null : silpo ? staleCodeLine(updatedAt, new Date()) : t.home.silpoRefreshFailed,
  };
}
