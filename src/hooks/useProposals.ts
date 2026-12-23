import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  createGeneration,
  verdictKey,
  type Verdict,
  type VerdictRequest,
} from '../components/proposals/logic';
import type { ToastState } from '../components/proposals/Toast';
import { isJunkItemName, listTopItems, type ItemStat } from '../db/frequency';
import { setProductLink } from '../db/productLinks';
import { tn } from '../i18n/notify';
import { runSaleNotifyCycle } from '../notifications/runner';
import {
  buildSaleMatches,
  fillOftenBuyPrices,
  type OftenBuyPrice,
  type SaleMatch,
} from '../sync/saleMatches';

async function readTopItems(): Promise<ItemStat[]> {
  const rows = await listTopItems(50);
  return rows.filter((r) => !isJunkItemName(r.display_name)).slice(0, 40);
}

export function useProposals() {
  const [matches, setMatches] = useState<SaleMatch[]>([]);
  const [top, setTop] = useState<ItemStat[]>([]);
  const [oftenPrices, setOftenPrices] = useState<Map<string, OftenBuyPrice>>(new Map());
  const [busy, setBusy] = useState(false);
  const [pricingBusy, setPricingBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Verdict>>(new Map());
  const [toast, setToast] = useState<ToastState | null>(null);

  // Refs, а не state: перевірки мають бачити актуальне значення без ре-рендера.
  const busyRef = useRef(false);
  const pricingRef = useRef(false);
  const hasLiveRef = useRef(false);
  const toastId = useRef(0);
  const [priceRun] = useState(createGeneration);
  const [topRun] = useState(createGeneration);

  const applyPrices = useCallback((rows: OftenBuyPrice[]) => {
    hasLiveRef.current = rows.some((p) => p.silpoVariants.length || p.atbVariants.length);
    setOftenPrices(new Map(rows.map((p) => [p.normName, p])));
  }, []);

  const loadLocal = useCallback(async () => {
    const id = topRun.next();
    try {
      const rows = await readTopItems();
      if (topRun.isCurrent(id)) setTop(rows);
    } catch {
      // ignore
    }
  }, [topRun]);

  /** Підвантажує ціни «часто купую», якщо їх ще немає і нічого не виконується. */
  const loadOftenPrices = useCallback(async () => {
    if (busyRef.current || pricingRef.current || hasLiveRef.current) return;
    const id = priceRun.next();
    pricingRef.current = true;
    setPricingBusy(true);
    try {
      const rows = await fillOftenBuyPrices(40);
      // Поки чекали, міг стартувати скан — його ціни новіші.
      if (!priceRun.isCurrent(id)) return;
      applyPrices(rows);
      const filled = rows.filter((p) => p.silpoVariants.length || p.atbVariants.length).length;
      const silpoHits = rows.reduce((n, p) => n + p.silpoVariants.length, 0);
      const atbHits = rows.reduce((n, p) => n + p.atbVariants.length, 0);
      setMsg(
        `Ціни «часто купую»: ${filled}/${rows.length} товарів · Сільпо ${silpoHits} · АТБ ${atbHits} варіантів (обидва каталоги без логіну)`,
      );
    } catch (e) {
      if (priceRun.isCurrent(id)) setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      if (priceRun.isCurrent(id)) {
        pricingRef.current = false;
        setPricingBusy(false);
      }
    }
  }, [applyPrices, priceRun]);

  const scanOffers = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    // Скасовує незавершене підвантаження цін.
    const id = priceRun.next();
    pricingRef.current = false;
    setPricingBusy(false);
    setBusy(true);
    setMsg(null);
    try {
      const result = await buildSaleMatches();
      void runSaleNotifyCycle({
        skipNetworkSync: true,
        matches: result.matches,
        failedStores: result.failedStores,
      }).catch(() => {});
      if (!priceRun.isCurrent(id)) return;
      setMatches(result.matches);
      applyPrices(result.oftenBuyPrices);
      setMsg(result.note);
      await loadLocal();
    } catch (e) {
      if (priceRun.isCurrent(id)) setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [applyPrices, loadLocal, priceRun]);

  const showToast = useCallback((text: string, onUndo?: () => void) => {
    setToast({ id: ++toastId.current, text, onUndo });
  }, []);
  const hideToast = useCallback(() => setToast(null), []);

  /** Оптимістично: UI одразу, запис у БД слідом; підбір врахує вердикт при наступному оновленні. */
  const writeVerdict = useCallback(
    async (key: string, request: VerdictRequest, next: Verdict, rollback: Verdict) => {
      const set = (v: Verdict) => setOverrides((prev) => new Map(prev).set(key, v));
      set(next);
      try {
        await setProductLink(request.itemNorm, request.store, request.externalKey, next);
      } catch {
        set(rollback);
        showToast(tn.match.saveFailed);
      }
    },
    [showToast],
  );

  const onVerdict = useCallback(
    (request: VerdictRequest) => {
      const { itemNorm, store, externalKey, next, prev } = request;
      const key = verdictKey(itemNorm, store, externalKey);
      void writeVerdict(key, request, next, prev);
      const text =
        next === 'rejected'
          ? tn.match.rejected
          : next === 'confirmed'
            ? tn.match.confirmed
            : tn.match.cleared;
      showToast(text, () => {
        setToast(null);
        void writeVerdict(key, request, prev, next);
      });
    },
    [showToast, writeVerdict],
  );

  useFocusEffect(
    useCallback(() => {
      void loadLocal();
    }, [loadLocal]),
  );

  useEffect(
    () => () => {
      priceRun.next();
      topRun.next();
    },
    [priceRun, topRun],
  );

  return {
    matches,
    top,
    oftenPrices,
    busy,
    pricingBusy,
    msg,
    setMsg,
    overrides,
    toast,
    hideToast,
    onVerdict,
    scanOffers,
    loadOftenPrices,
  };
}
