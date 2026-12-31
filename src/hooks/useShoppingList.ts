import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { ToastState } from '../components/proposals/Toast';
import type { SQLiteDatabase } from 'expo-sqlite';
import { countReceipts, getDb, withWriteLock } from '../db/database';
import { getPurchasePredictions } from '../db/insights';
import { addDays, dayKey, type PurchasePrediction } from '../db/insightsMath';
import {
  addManualItem,
  loadShoppingState,
  purgeShopping,
  removeManualItem,
  restoreAutoState,
  restoreManualItem,
  setChecked,
  snoozeAuto,
  undoManualAdd,
  unsnoozeAuto,
  type RemovedItem,
} from '../db/shoppingList';
import type { SaleSnapshotRow } from '../notifications/types';
import { ts } from '../i18n/shopping';
import type { CatalogItem } from '../shopping/catalogSearch';
import { loadSaleBadges } from '../shopping/saleBadges';
import {
  buildShoppingList,
  type ShoppingFilter,
  type ShoppingRow,
  type ShoppingState,
} from '../shopping/list';

type Sources = {
  predictions: PurchasePrediction[];
  sales: SaleSnapshotRow[];
  state: ShoppingState[];
  hasHistory: boolean;
};

const write = (fn: (db: SQLiteDatabase) => Promise<unknown>) =>
  withWriteLock(async () => {
    await fn(await getDb());
  });

/**
 * Read user state through the write lock: it then runs after every tick/add already queued, so a
 * slow focus reload can never put back the state from before a tap.
 */
const readState = () => withWriteLock(async () => loadShoppingState(await getDb()));

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Snooze length when an item has no known gap (manual rows can't be snoozed anyway). */
const DEFAULT_SNOOZE_DAYS = 7;

/** Shopping list: everything local (predictions, sale snapshot, user actions) — works offline. */
export function useShoppingList() {
  const [src, setSrc] = useState<Sources | null>(null);
  const [filter, setFilter] = useState<ShoppingFilter>('all');
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);
  const hideToast = useCallback(() => setToast(null), []);

  const load = useCallback(async () => {
    const id = ++request.current;
    const at = new Date();
    // Housekeeping only: a failed purge must not block the list.
    await write((db) => purgeShopping(db, at)).catch((e) => console.warn('[shopping] purge failed', e));
    const [predictions, sales, receipts] = await Promise.all([
      getPurchasePredictions({ maxRatio: 3, today: at }),
      // Sales are optional: without them the list just has no badges.
      loadSaleBadges(at).catch(() => [] as SaleSnapshotRow[]),
      countReceipts(),
    ]);
    const state = await readState();
    if (id !== request.current) return;
    setError(null);
    setNow(at);
    setSrc({ predictions, sales, state, hasHistory: receipts > 0 });
  }, []);

  const reloadState = useCallback(async () => {
    const state = await readState();
    setNow(new Date());
    setSrc((s) => (s ? { ...s, state } : s));
  }, []);

  useFocusEffect(
    useCallback(() => {
      const reload = () => load().catch((e) => setError(message(e)));
      void reload();
      // Back from the background (e.g. the next morning): new day, new predictions, purge.
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') void reload();
      });
      return () => sub.remove();
    }, [load]),
  );

  const lists = useMemo(
    () => (src ? buildShoppingList({ ...src, now, filter }) : { toBuy: [], inBasket: [], hidden: [] }),
    [src, now, filter],
  );

  /** False when the write failed (the error is on screen): then nothing may claim success. */
  const run = useCallback(
    async (fn: (db: SQLiteDatabase) => Promise<unknown>): Promise<boolean> => {
      try {
        await write(fn);
        await reloadState();
        setError(null);
        return true;
      } catch (e) {
        setError(message(e));
        return false;
      }
    },
    [reloadState],
  );

  const add = useCallback(
    (text: string) => run((db) => addManualItem(db, text, new Date())),
    [run],
  );
  /** Names a catalog tap can't add again: typed or picked items still to buy. */
  const added = useMemo(
    () => new Set(src?.state.filter((s) => s.source === 'manual' && !s.checkedAt).map((s) => s.normName)),
    [src],
  );
  const addFromCatalog = useCallback(
    async (item: CatalogItem) => {
      const at = new Date();
      const before = (source: 'manual' | 'auto') =>
        src?.state.find((s) => s.source === source && s.normName === item.normName) ?? null;
      const previous = before('manual');
      const previousAuto = before('auto');
      const picked = { store: item.store, cents: item.cents, perKg: item.perKg, day: dayKey(at) };
      if (!(await run((db) => addManualItem(db, item.name, at, picked)))) return;
      setToast({
        id: ++toastId.current,
        text: ts.added,
        onUndo: () => {
          setToast(null);
          void run(async (db) => {
            await undoManualAdd(db, item.normName, previous);
            await restoreAutoState(db, item.normName, previousAuto);
          });
        },
      });
    },
    [run, src],
  );
  const toggle = useCallback(
    (row: ShoppingRow) =>
      run((db) =>
        setChecked(db, { source: row.source, normName: row.normName, displayName: row.title }, !row.checked, new Date()),
      ),
    [run],
  );
  const unhide = useCallback((row: ShoppingRow) => run((db) => unsnoozeAuto(db, row.normName)), [run]);
  const snooze = useCallback(
    async (row: ShoppingRow) => {
      if (row.source !== 'auto') return;
      const at = new Date();
      const until = addDays(dayKey(at), Math.max(1, Math.round(row.gapDays ?? DEFAULT_SNOOZE_DAYS)));
      // Remember the exact previous state so «Скасувати» can put it back (a long-press is easy to hit).
      const previous =
        src?.state.find((s) => s.source === 'auto' && s.normName === row.normName) ?? null;
      if (!(await run((db) => snoozeAuto(db, { normName: row.normName, displayName: row.title }, until, at)))) return;
      setToast({
        id: ++toastId.current,
        text: ts.hiddenUntil(until),
        onUndo: () => {
          setToast(null);
          void run((db) => restoreAutoState(db, row.normName, previous));
        },
      });
    },
    [run, src],
  );

  /** Items the user added are deleted; predicted ones come back by themselves, so they are snoozed. */
  const remove = useCallback(
    async (row: ShoppingRow) => {
      if (row.source !== 'manual') return;
      let gone: RemovedItem | null = null;
      await run(async (db) => {
        gone = await removeManualItem(db, row.normName);
      });
      if (!gone) return;
      const item: RemovedItem = gone;
      setToast({
        id: ++toastId.current,
        text: ts.removed,
        onUndo: () => {
          setToast(null);
          void run((db) => restoreManualItem(db, item));
        },
      });
    },
    [run],
  );

  return {
    ...lists,
    filter,
    setFilter,
    add,
    added,
    addFromCatalog,
    toggle,
    unhide,
    remove,
    snooze,
    toast,
    hideToast,
    loading: src == null,
    hasHistory: src?.hasHistory ?? false,
    error,
  };
}
