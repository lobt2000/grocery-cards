import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { getAtbBearer } from '../atb/auth';
import { fetchAndStoreAtbLoyaltyCode } from '../atb/profile';
import { t } from '../i18n/uk';
import { secrets } from '../storage/secrets';
import { syncAllReceipts } from '../sync/receipts';

export function useHomeCards() {
  const [silpo, setSilpo] = useState<string | null>(null);
  const [atb, setAtb] = useState<string | null>(null);
  const [silpoLoggedIn, setSilpoLoggedIn] = useState(false);
  const [atbLoggedIn, setAtbLoggedIn] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setSilpo(await secrets.getSilpoCardPayload());
    setAtb(await secrets.getAtbCardPayload());
    setSilpoLoggedIn(Boolean(await secrets.getSilpoAccessToken()));
    setAtbLoggedIn(Boolean(await getAtbBearer()));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setBusy(true);
    setSyncMsg(null);
    try {
      await load();
      const notes: string[] = [];
      const atbLogged = Boolean(await getAtbBearer());

      const qrJob = atbLogged
        ? (async () => {
            try {
              const code = await fetchAndStoreAtbLoyaltyCode();
              if (code) notes.push(t.home.atbQrOk);
            } catch {
              // optional
            }
          })()
        : Promise.resolve();

      const [sync] = await Promise.all([syncAllReceipts({ rebuildStats: true }), qrJob]);
      notes.push(...sync.notes);

      await load();
      setSyncMsg(notes.length ? notes.join(' · ') : t.home.syncNothing);
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [load]);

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
    onRefresh,
    silpoStatus,
    atbStatus,
    atbEmpty,
    silpoEmpty: t.home.silpoEmpty,
  };
}
