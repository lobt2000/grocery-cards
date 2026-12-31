import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { PriceAlertTarget } from '../components/proposals/PriceAlertSheet';
import { tn } from '../i18n/notify';
import { syncBackgroundRegistration } from '../notifications/backgroundTask';
import { ensureNotifyPermissions } from '../notifications/permissions';
import { loadPriceAlerts, removePriceAlert, upsertPriceAlert } from '../notifications/priceAlertStore';
import { alertKeyIn, type PriceAlert } from '../notifications/priceAlerts';
import type { SaleMatch } from '../sync/saleMatches';

const cheapest = (m: SaleMatch) => {
  const prices = [m.silpoPriceCents, m.atbPriceCents].filter((c): c is number => c != null && c > 0);
  return prices.length ? Math.min(...prices) : null;
};

/** Price alerts for the Offers tab: thresholds by item key + the open sheet. */
export function usePriceAlerts(showToast: (text: string) => void) {
  const [list, setList] = useState<PriceAlert[]>([]);
  const alerts: ReadonlyMap<string, number> = useMemo(
    () => new Map(list.map((a) => [a.key, a.thresholdCents])),
    [list],
  );
  const [target, setTarget] = useState<PriceAlertTarget | null>(null);

  const reload = useCallback(async () => {
    setList(await loadPriceAlerts());
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const keys = useMemo(() => new Set(alerts.keys()), [alerts]);
  const alertFor = useCallback((m: SaleMatch) => alerts.get(alertKeyIn(m, keys)) ?? null, [alerts, keys]);

  const open = useCallback(
    (m: SaleMatch) => {
      const key = alertKeyIn(m, keys);
      setTarget({ key, name: m.itemName, currentCents: cheapest(m), thresholdCents: alerts.get(key) ?? null });
    },
    [alerts, keys],
  );

  /** From the «Мої сповіщення» list: the item may not be on sale (no current price). */
  const openSaved = useCallback((a: PriceAlert) => {
    setTarget({ key: a.key, name: a.name, currentCents: null, thresholdCents: a.thresholdCents });
  }, []);

  const close = useCallback(() => setTarget(null), []);

  const save = useCallback(
    async (t: PriceAlertTarget, thresholdCents: number) => {
      setTarget(null);
      if (!(await ensureNotifyPermissions())) {
        showToast(tn.alert.needPermission);
        return;
      }
      try {
        await upsertPriceAlert({ key: t.key, name: t.name, thresholdCents });
      } catch {
        showToast(tn.alert.saveFailed);
        return;
      }
      await reload();
      await syncBackgroundRegistration();
      showToast(tn.alert.saved(thresholdCents));
    },
    [reload, showToast],
  );

  const remove = useCallback(
    async (t: PriceAlertTarget) => {
      setTarget(null);
      try {
        await removePriceAlert(t.key);
      } catch {
        showToast(tn.alert.saveFailed);
        return;
      }
      await reload();
      await syncBackgroundRegistration();
      showToast(tn.alert.removed);
    },
    [reload, showToast],
  );

  return { list, alertFor, target, open, openSaved, close, save, remove };
}
