import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { PriceAlertTarget } from '../components/proposals/PriceAlertSheet';
import { tn } from '../i18n/notify';
import { syncBackgroundRegistration } from '../notifications/backgroundTask';
import { itemKeyForMatch } from '../notifications/diff';
import { ensureNotifyPermissions } from '../notifications/permissions';
import { loadPriceAlerts, removePriceAlert, upsertPriceAlert } from '../notifications/priceAlertStore';
import type { SaleMatch } from '../sync/saleMatches';

const cheapest = (m: SaleMatch) => {
  const prices = [m.silpoPriceCents, m.atbPriceCents].filter((c): c is number => c != null && c > 0);
  return prices.length ? Math.min(...prices) : null;
};

/** Price alerts for the Offers tab: thresholds by item key + the open sheet. */
export function usePriceAlerts(showToast: (text: string) => void) {
  const [alerts, setAlerts] = useState<ReadonlyMap<string, number>>(new Map());
  const [target, setTarget] = useState<PriceAlertTarget | null>(null);

  const reload = useCallback(async () => {
    const list = await loadPriceAlerts();
    setAlerts(new Map(list.map((a) => [a.key, a.thresholdCents])));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const alertFor = useCallback((m: SaleMatch) => alerts.get(itemKeyForMatch(m)) ?? null, [alerts]);

  const open = useCallback(
    (m: SaleMatch) => {
      const key = itemKeyForMatch(m);
      setTarget({ key, name: m.itemName, currentCents: cheapest(m), thresholdCents: alerts.get(key) ?? null });
    },
    [alerts],
  );

  const close = useCallback(() => setTarget(null), []);

  const save = useCallback(
    async (t: PriceAlertTarget, thresholdCents: number) => {
      setTarget(null);
      if (!(await ensureNotifyPermissions())) {
        showToast(tn.alert.needPermission);
        return;
      }
      await upsertPriceAlert({ key: t.key, name: t.name, thresholdCents });
      await reload();
      await syncBackgroundRegistration();
      showToast(tn.alert.saved(thresholdCents));
    },
    [reload, showToast],
  );

  const remove = useCallback(
    async (t: PriceAlertTarget) => {
      setTarget(null);
      await removePriceAlert(t.key);
      await reload();
      await syncBackgroundRegistration();
      showToast(tn.alert.removed);
    },
    [reload, showToast],
  );

  return { alertFor, target, open, close, save, remove };
}
