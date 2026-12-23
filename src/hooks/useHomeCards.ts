import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getAtbBearer } from '../atb/auth';
import { fetchAtbLoyaltyCodeWithFreshness } from '../atb/profile';
import { t } from '../i18n/uk';
import { runSaleNotifyCycle } from '../notifications/runner';
import { secrets } from '../storage/secrets';
import { fetchAndStoreSilpoLoyaltyCard } from '../silpo/mcpClient';
import { syncAllReceipts } from '../sync/receipts';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Codes saved before the stricter card picker have no source tag and may be an internal id
 * (personId/memberId). Re-fetch once per app session when logged in.
 */
let legacyCardChecked = false;
async function upgradeLegacySilpoCard(): Promise<boolean> {
  if (legacyCardChecked) return false;
  legacyCardChecked = true;
  if ((await secrets.getSilpoCardSource()) != null) return false;
  if (!(await secrets.getSilpoAccessToken())) return false;
  try {
    await fetchAndStoreSilpoLoyaltyCard();
    return true;
  } catch {
    return false; // keep what we have (may be a manual entry from before tagging)
  }
}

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
      load()
        .then(() => upgradeLegacySilpoCard())
        .then((changed) => (changed ? load() : undefined))
        .catch((e) => setSyncMsg(errorText(e)));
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
              // A cached code is not an update — only report a fresh one.
              if ((await fetchAtbLoyaltyCodeWithFreshness()).fresh) notes.push(t.home.atbQrOk);
            } catch {
              // optional
            }
          })()
        : Promise.resolve();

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
