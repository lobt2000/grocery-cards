import { useCallback, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getAtbBearer } from '../atb/auth';
import { fetchAndStoreAtbLoyaltyCode } from '../atb/profile';
import { t } from '../i18n/uk';
import { fetchAndStoreSilpoLoyaltyCard } from '../silpo/mcpClient';
import { secrets } from '../storage/secrets';
import { syncAllReceipts } from '../sync/receipts';
import type { TillStore } from '../util/tillSymbol';

export function useHomeCards() {
  const [silpo, setSilpo] = useState<string | null>(null);
  const [atb, setAtb] = useState<string | null>(null);
  const [silpoLoggedIn, setSilpoLoggedIn] = useState(false);
  const [atbLoggedIn, setAtbLoggedIn] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState<{ silpo: boolean; atb: boolean }>({
    silpo: false,
    atb: false,
  });
  const lastAutoQrAt = useRef(0);

  const load = useCallback(async () => {
    setSilpo(await secrets.getSilpoCardPayload());
    setAtb(await secrets.getAtbCardPayload());
    setSilpoLoggedIn(Boolean(await secrets.getSilpoAccessToken()));
    setAtbLoggedIn(Boolean(await getAtbBearer()));
  }, []);

  const refreshStoreQr = useCallback(
    async (store: TillStore): Promise<boolean> => {
      setQrBusy((prev) => ({ ...prev, [store]: true }));
      try {
        if (store === 'silpo') {
          if (!(await secrets.getSilpoAccessToken())) return false;
          await fetchAndStoreSilpoLoyaltyCard();
          await load();
          return true;
        }
        if (!(await getAtbBearer())) return false;
        const code = await fetchAndStoreAtbLoyaltyCode();
        await load();
        return Boolean(code);
      } catch {
        await load();
        return false;
      } finally {
        setQrBusy((prev) => ({ ...prev, [store]: false }));
      }
    },
    [load],
  );

  const refreshLoyaltyCodes = useCallback(
    async (opts?: { force?: boolean }) => {
      const now = Date.now();
      if (!opts?.force && now - lastAutoQrAt.current < 15_000) {
        await load();
        return;
      }
      lastAutoQrAt.current = now;

      const silpoToken = await secrets.getSilpoAccessToken();
      const atbBearer = await getAtbBearer();
      const jobs: Promise<void>[] = [];

      if (silpoToken) {
        jobs.push(
          (async () => {
            setQrBusy((prev) => ({ ...prev, silpo: true }));
            try {
              await fetchAndStoreSilpoLoyaltyCard();
            } catch {
              // keep cache
            } finally {
              setQrBusy((prev) => ({ ...prev, silpo: false }));
            }
          })(),
        );
      }
      if (atbBearer) {
        jobs.push(
          (async () => {
            setQrBusy((prev) => ({ ...prev, atb: true }));
            try {
              await fetchAndStoreAtbLoyaltyCode();
            } catch {
              // keep cache
            } finally {
              setQrBusy((prev) => ({ ...prev, atb: false }));
            }
          })(),
        );
      }
      if (jobs.length) await Promise.all(jobs);
      await load();
    },
    [load],
  );

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        await load();
        await refreshLoyaltyCodes();
      })();

      const onAppState = (state: AppStateStatus) => {
        if (state === 'active') void refreshLoyaltyCodes();
      };
      const sub = AppState.addEventListener('change', onAppState);
      return () => sub.remove();
    }, [load, refreshLoyaltyCodes]),
  );

  const onRefresh = useCallback(async () => {
    setBusy(true);
    setSyncMsg(null);
    try {
      await load();
      const notes: string[] = [];

      const qrJob = (async () => {
        await refreshLoyaltyCodes({ force: true });
        if (await secrets.getSilpoCardPayload()) notes.push(t.home.silpoQrOk);
        if (await secrets.getAtbCardPayload()) notes.push(t.home.atbQrOk);
      })();

      const [sync] = await Promise.all([syncAllReceipts({ rebuildStats: true }), qrJob]);
      notes.push(...sync.notes);

      await load();
      setSyncMsg(notes.length ? notes.join(' · ') : t.home.syncNothing);
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [load, refreshLoyaltyCodes]);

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
    qrBusy,
    onRefresh,
    refreshStoreQr,
    silpoStatus,
    atbStatus,
    atbEmpty,
    silpoEmpty: t.home.silpoEmpty,
  };
}
