import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { refreshFailedText } from '../components/proposals/display';
import {
  applyFlagAction,
  createGeneration,
  applyLinks,
  keepFailedStoreSales,
  pickKey,
  verdictKey,
  type FlagAction,
  type Verdict,
  type VerdictRequest,
} from '../components/proposals/logic';
import type { ToastState } from '../components/proposals/Toast';
import {
  listAllItems,
  listOftenBuyItems,
  removeFromOftenBuy,
  toggleItemBookmark,
  toggleItemStar,
  type ItemStat,
} from '../db/frequency';
import { dayKey } from '../db/insightsMath';
import { getProductLinks, setProductLink } from '../db/productLinks';
import { tn } from '../i18n/notify';
import { t } from '../i18n/uk';
import { runSaleNotifyCycle } from '../notifications/runner';
import {
  buildSaleMatches,
  dropEndedTags,
  fillOftenBuyPrices,
  loadAtbPromoIndex,
  loadCachedOftenBuyPrices,
  loadSavedSaleMatches,
  loadSilpoPromoDetails,
  shouldAutoRefresh,
  silpoPromoTargets,
  withMatchPromos,
  withPricePromos,
  type CatalogVariant,
  type OftenBuyPrice,
  type PromoSources,
  type SaleMatch,
} from '../sync/saleMatches';


/** After a scan that missed a store, returning to the tab retries no sooner than this. */
const RETRY_AFTER_FAILURE_MS = 10 * 60_000;

export function useProposals() {
  const [matches, setMatches] = useState<SaleMatch[]>([]);
  const [lists, setLists] = useState<{ often: ItemStat[]; all: ItemStat[] }>({
    often: [],
    all: [],
  });
  const [picks, setPicks] = useState<ReadonlyMap<string, CatalogVariant>>(new Map());
  const [oftenPrices, setOftenPrices] = useState<Map<string, OftenBuyPrice>>(new Map());
  const [busy, setBusy] = useState(false);
  const [pricingBusy, setPricingBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Verdict>>(new Map());
  const [toast, setToast] = useState<ToastState | null>(null);
  /** Коли зібрано показаний список акцій (ISO); null — ще не було. */
  const [builtAt, setBuiltAt] = useState<string | null>(null);

  // Refs, а не state: перевірки мають бачити актуальне значення без ре-рендера.
  const busyRef = useRef(false);
  const pricingRef = useRef(false);
  const pricingAgainRef = useRef(false);
  /** Товари, для яких ціни вже взяті з мережі (скан або підвантаження). */
  const pricedRef = useRef<ReadonlySet<string>>(new Set());
  const toastId = useRef(0);
  const [priceRun] = useState(createGeneration);
  const [topRun] = useState(createGeneration);
  const [promoRun] = useState(createGeneration);
  const builtAtRef = useRef<string | null>(null);
  const failedAt = useRef<number | null>(null);
  /** Читання збереженого списку — один раз за життя хука. */
  const savedLoad = useRef<Promise<void> | null>(null);

  const markBuilt = useCallback((at: string) => {
    builtAtRef.current = at;
    setBuiltAt(at);
  }, []);

  const applyPrices = useCallback((rows: OftenBuyPrice[]) => {
    const found = rows.some((p) => p.silpoVariants.length || p.atbVariants.length);
    // Порожній результат (офлайн) не вважаємо отриманими цінами — спробуємо ще.
    pricedRef.current = new Set(found ? rows.map((p) => p.normName) : []);
    setOftenPrices(new Map(rows.map((p) => [p.normName, p])));
  }, []);

  const loadLocal = useCallback(async () => {
    const id = topRun.next();
    try {
      const [often, all] = await Promise.all([listOftenBuyItems(40), listAllItems()]);
      if (topRun.isCurrent(id)) setLists({ often, all });
    } catch {
      // ignore
    }
  }, [topRun]);

  /**
   * Спершу ціни з кешу (без мережі), потім свіжі у фоні. Нічого не робить у мережі,
   * якщо всі товари «часто купую» вже мають ціни.
   */
  const loadOftenPrices = useCallback(async () => {
    if (busyRef.current) {
      // A scan prices these too: show the cache meanwhile, don't probe the stores twice.
      const cached = await loadCachedOftenBuyPrices(40).catch(() => []);
      setOftenPrices((prev) => new Map([...cached.map((p) => [p.normName, p] as const), ...prev]));
      return;
    }
    if (pricingRef.current) {
      // Список міг змінитися (зірка) — пройдемо ще раз після поточного запиту.
      pricingAgainRef.current = true;
      return;
    }
    const id = priceRun.next();
    pricingRef.current = true;
    try {
      do {
        pricingAgainRef.current = false;
        const items = await listOftenBuyItems(40);
        if (items.every((i) => pricedRef.current.has(i.norm_name))) continue;
        const cached = await loadCachedOftenBuyPrices(40).catch(() => []);
        if (!priceRun.isCurrent(id)) return;
        // Кеш лише заповнює прогалини: уже показані живі ціни свіжіші.
        setOftenPrices(
          (prev) => new Map([...cached.map((p) => [p.normName, p] as const), ...prev]),
        );
        setPricingBusy(true);
        const rows = await fillOftenBuyPrices(40);
        // Поки чекали, міг стартувати скан — його ціни новіші.
        if (!priceRun.isCurrent(id)) return;
        applyPrices(rows);
      } while (pricingAgainRef.current && priceRun.isCurrent(id));
    } catch {
      if (priceRun.isCurrent(id)) setMsg(refreshFailedText(pricedRef.current.size > 0));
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
      setMatches((prev) => keepFailedStoreSales(prev, result.matches, result.failedStores));
      setPicks(new Map());
      applyPrices(result.oftenBuyPrices);
      // «Оновлено» only for a complete scan of a non-empty history; otherwise a later visit retries.
      const complete = result.failedStores.length === 0;
      failedAt.current = complete ? null : Date.now();
      if (complete && result.scanned > 0) markBuilt(new Date().toISOString());
      setMsg(
        result.failedStores.length
          ? t.proposals.partial(result.failedStores.map((s) => t.stores[s]).join(', '))
          : null,
      );
      await loadLocal();
    } catch {
      failedAt.current = Date.now();
      if (priceRun.isCurrent(id)) setMsg(refreshFailedText(builtAtRef.current != null));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [applyPrices, loadLocal, markBuilt, priceRun]);

  /**
   * Перший раз: показати збережений список (якщо скан ще не дав свіжого). Щоразу: якщо
   * список старший за 6 год або його нема — оновити у фоні; список лишається на екрані.
   */
  const ensureSales = useCallback((): Promise<void> => {
    savedLoad.current ??= (async () => {
      const saved = await loadSavedSaleMatches();
      if (!saved) return;
      // Built before later ✓/✗ taps: apply the stored verdicts before showing it.
      const norms = [...new Set(saved.matches.flatMap((m) => (m.itemNorm ? [m.itemNorm] : [])))];
      const links = await getProductLinks(norms).catch(() => []);
      if (builtAtRef.current != null) return;
      setMatches(applyLinks(saved.matches, links));
      markBuilt(saved.builtAt);
    })().catch(() => {});
    // Resolves once the scan (if any) has started, so prices loaded next know about it.
    return savedLoad.current.then(() => {
      const justFailed =
        failedAt.current != null && Math.abs(Date.now() - failedAt.current) < RETRY_AFTER_FAILURE_MS;
      if (!justFailed && shouldAutoRefresh(builtAtRef.current, new Date())) void scanOffers();
    });
  }, [markBuilt, scanOffers]);

  // Дати акцій: деталі Сільпо й групи АТБ (кешовані) — до будь-якого нового списку чи цін.
  // Each source is attached as it arrives: ATB groups (usually cached) don't wait for Silpo.
  useEffect(() => {
    if (!matches.length && !oftenPrices.size) return;
    const id = promoRun.next();
    const attach = (src: PromoSources) => {
      if (!promoRun.isCurrent(id)) return;
      // An old cache (store unreachable) may hold dates that already passed: never attach them.
      const live = dropEndedTags(src, dayKey(new Date()));
      // Same objects when nothing changed, so the effect settles after the extra passes.
      setMatches((prev) => withMatchPromos(prev, live));
      setOftenPrices((prev) => withPricePromos(prev, live));
    };
    // Dates are an extra: on failure rows keep their list tags.
    void loadAtbPromoIndex()
      .then((atb) => attach({ atb, silpo: new Map() }))
      .catch(() => {});
    // A newer pass joins requests still running (one per product), so none are wasted.
    void loadSilpoPromoDetails(silpoPromoTargets(matches, oftenPrices.values()))
      .then((silpo) => attach({ atb: {}, silpo }))
      .catch(() => {});
  }, [matches, oftenPrices, promoRun]);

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

  const pickVariant = useCallback((itemNorm: string, variant: CatalogVariant) => {
    setPicks((prev) => new Map(prev).set(pickKey(itemNorm, variant.store), variant));
  }, []);

  /** Оптимістично змінює списки, пише в БД і перечитує. */
  const changeFlags = useCallback(
    async (normName: string, action: FlagAction, write: () => Promise<unknown>) => {
      // Незавершене читання не повинно затерти оптимістичний стан.
      topRun.next();
      setLists((prev) => applyFlagAction(prev.often, prev.all, normName, action));
      try {
        await write();
      } catch {
        showToast(tn.match.saveFailed);
      }
      await loadLocal();
      void loadOftenPrices();
    },
    [loadLocal, loadOftenPrices, showToast, topRun],
  );

  const onStar = useCallback(
    (normName: string) => void changeFlags(normName, 'star', () => toggleItemStar(normName)),
    [changeFlags],
  );

  const onBookmark = useCallback(
    (normName: string) =>
      void changeFlags(normName, 'bookmark', () => toggleItemBookmark(normName)),
    [changeFlags],
  );

  const onRemove = useCallback(
    (item: { norm_name: string; starred_at: string | null; bookmarked_at: string | null }) => {
      const name = item.norm_name;
      const written = changeFlags(name, 'remove', () => removeFromOftenBuy(name));
      const restore = async () => {
        await written;
        try {
          // Зірка знімає «прибрано»; далі повертаємо колишні прапорці.
          if (!(await toggleItemStar(name))) await toggleItemStar(name);
          if (!item.starred_at) await toggleItemStar(name);
          if (item.bookmarked_at && !(await toggleItemBookmark(name))) {
            await toggleItemBookmark(name);
          }
        } catch {
          showToast(tn.match.saveFailed);
        }
        await loadLocal();
        void loadOftenPrices();
      };
      showToast(t.proposals.removed, () => {
        setToast(null);
        void restore();
      });
    },
    [changeFlags, loadLocal, loadOftenPrices, showToast],
  );

  useFocusEffect(
    useCallback(() => {
      void loadLocal();
      // After the saved list: a stale one starts a scan, which prices «Часто» itself.
      void ensureSales().then(loadOftenPrices);
    }, [ensureSales, loadLocal, loadOftenPrices]),
  );

  useEffect(
    () => () => {
      priceRun.next();
      topRun.next();
      promoRun.next();
    },
    [priceRun, promoRun, topRun],
  );

  return {
    matches,
    often: lists.often,
    allItems: lists.all,
    picks,
    pickVariant,
    onStar,
    onBookmark,
    onRemove,
    oftenPrices,
    busy,
    pricingBusy,
    msg,
    setMsg,
    overrides,
    toast,
    hideToast,
    showToast,
    onVerdict,
    scanOffers,
    ensureSales,
    builtAt,
    loadOftenPrices,
  };
}
