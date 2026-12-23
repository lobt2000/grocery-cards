import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { countReceipts, getDb, withWriteLock } from '../db/database';
import { getPurchasePredictions } from '../db/insights';
import { addDays, dayKey, type PurchasePrediction } from '../db/insightsMath';
import {
  addManualItem,
  loadShoppingState,
  purgeShopping,
  setChecked,
  snoozeAuto,
} from '../db/shoppingList';
import { loadSnapshot } from '../notifications/snapshotStore';
import type { SaleSnapshotRow } from '../notifications/types';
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

  const load = useCallback(async () => {
    const id = ++request.current;
    const at = new Date();
    // Housekeeping only: a failed purge must not block the list.
    await write((db) => purgeShopping(db, at)).catch((e) => console.warn('[shopping] purge failed', e));
    const [predictions, sales, receipts] = await Promise.all([
      getPurchasePredictions({ maxRatio: 3, today: at }),
      // The sale snapshot is optional: without it the list just has no badges.
      loadSnapshot().catch(() => [] as SaleSnapshotRow[]),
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
    () => (src ? buildShoppingList({ ...src, now, filter }) : { toBuy: [], inBasket: [] }),
    [src, now, filter],
  );

  const run = useCallback(
    async (fn: (db: SQLiteDatabase) => Promise<unknown>) => {
      try {
        await write(fn);
        await reloadState();
        setError(null);
      } catch (e) {
        setError(message(e));
      }
    },
    [reloadState],
  );

  const add = useCallback(
    (text: string) => run((db) => addManualItem(db, text, new Date())),
    [run],
  );
  const toggle = useCallback(
    (row: ShoppingRow) =>
      run((db) =>
        setChecked(db, { source: row.source, normName: row.normName, displayName: row.title }, !row.checked, new Date()),
      ),
    [run],
  );
  const snooze = useCallback(
    (row: ShoppingRow) => {
      if (row.source !== 'auto') return Promise.resolve();
      const at = new Date();
      const until = addDays(dayKey(at), Math.max(1, Math.round(row.gapDays ?? DEFAULT_SNOOZE_DAYS)));
      return run((db) => snoozeAuto(db, { normName: row.normName, displayName: row.title }, until, at));
    },
    [run],
  );

  return {
    ...lists,
    filter,
    setFilter,
    add,
    toggle,
    snooze,
    loading: src == null,
    hasHistory: src?.hasHistory ?? false,
    error,
  };
}
