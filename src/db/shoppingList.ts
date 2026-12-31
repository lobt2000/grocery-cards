import type { SQLiteDatabase } from 'expo-sqlite';
import type { ShoppingSource, ShoppingState } from '../shopping/list';
import { parsePicked, type Picked } from '../shopping/picked';
import { normalizeItemName } from '../util/itemName';
import { addDays, dayKey } from './insightsMath';

/**
 * shopping_items queries. Each takes the db so tests can pass a node:sqlite adapter;
 * app code calls them inside withWriteLock (see hooks/useShoppingList).
 */

type Row = {
  source: ShoppingSource;
  norm_name: string;
  display_name: string;
  checked_at: string | null;
  snoozed_until: string | null;
  picked: string | null;
};

export async function loadShoppingState(db: SQLiteDatabase): Promise<ShoppingState[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT source, norm_name, display_name, checked_at, snoozed_until, picked
     FROM shopping_items ORDER BY created_at, rowid`,
  );
  return rows.map((r) => ({
    normName: r.norm_name,
    displayName: r.display_name,
    source: r.source,
    checkedAt: r.checked_at,
    snoozedUntil: r.snoozed_until,
    picked: parsePicked(r.picked),
  }));
}

/**
 * Adds a manual item (re-adding a ticked one un-ticks it, re-adding one hidden with «не потрібно»
 * shows it again). A ticked prediction of the same item is un-ticked too: it would hide this one. `picked`: chosen from a shop's catalog; typing the same name later keeps it.
 * False for blank text.
 */
export async function addManualItem(
  db: SQLiteDatabase,
  text: string,
  now: Date,
  picked: Picked | null = null,
): Promise<boolean> {
  const display = text.trim().replace(/\s+/g, ' ');
  const norm = normalizeItemName(display);
  if (!display || !norm) return false;
  await db.runAsync(
    `INSERT INTO shopping_items (source, norm_name, display_name, created_at, picked)
     VALUES ('manual', ?, ?, ?, ?)
     ON CONFLICT (source, norm_name) DO UPDATE SET
       checked_at = NULL, picked = COALESCE(excluded.picked, picked)`,
    norm,
    display,
    now.toISOString(),
    picked ? JSON.stringify(picked) : null,
  );
  await unsnoozeAuto(db, norm);
  await db.runAsync(`UPDATE shopping_items SET checked_at = NULL WHERE source = 'auto' AND norm_name = ?`, norm);
  return true;
}

/** A removed manual row, exactly as stored, so undo puts it back in the same place. */
export type RemovedItem = {
  norm_name: string;
  display_name: string;
  checked_at: string | null;
  created_at: string;
  picked: string | null;
};

/** Deletes a manual item; returns what was deleted (null = it wasn't there). */
export async function removeManualItem(db: SQLiteDatabase, normName: string): Promise<RemovedItem | null> {
  const row = await db.getFirstAsync<RemovedItem>(
    `SELECT norm_name, display_name, checked_at, created_at, picked
     FROM shopping_items WHERE source = 'manual' AND norm_name = ?`,
    normName,
  );
  if (!row) return null;
  await db.runAsync(`DELETE FROM shopping_items WHERE source = 'manual' AND norm_name = ?`, normName);
  return row;
}

/** Undo for removeManualItem. */
export async function restoreManualItem(db: SQLiteDatabase, row: RemovedItem): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO shopping_items (source, norm_name, display_name, checked_at, created_at, picked)
     VALUES ('manual', ?, ?, ?, ?, ?)`,
    row.norm_name,
    row.display_name,
    row.checked_at,
    row.created_at,
    row.picked,
  );
}

/** Undo for an add: put the manual item's previous state back (null = it wasn't on the list). */
export async function undoManualAdd(
  db: SQLiteDatabase,
  normName: string,
  previous: ShoppingState | null,
): Promise<void> {
  if (!previous) {
    await db.runAsync(`DELETE FROM shopping_items WHERE source = 'manual' AND norm_name = ?`, normName);
    return;
  }
  await db.runAsync(
    `UPDATE shopping_items SET checked_at = ?, picked = ? WHERE source = 'manual' AND norm_name = ?`,
    previous.checkedAt,
    previous.picked ? JSON.stringify(previous.picked) : null,
    normName,
  );
}

/** Shows an item hidden with «не потрібно» again. */
export async function unsnoozeAuto(db: SQLiteDatabase, normName: string): Promise<void> {
  await db.runAsync(
    `UPDATE shopping_items SET snoozed_until = NULL WHERE source = 'auto' AND norm_name = ?`,
    normName,
  );
}

export async function setChecked(
  db: SQLiteDatabase,
  row: { source: ShoppingSource; normName: string; displayName: string },
  checked: boolean,
  now: Date,
): Promise<void> {
  const at = checked ? now.toISOString() : null;
  await db.runAsync(
    `INSERT INTO shopping_items (source, norm_name, display_name, checked_at, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (source, norm_name) DO UPDATE SET checked_at = excluded.checked_at`,
    row.source,
    row.normName,
    row.displayName,
    at,
    now.toISOString(),
  );
  if (checked && row.source === 'auto') {
    // A manual twin of the same item is bought too: tick it so the midnight purge clears it.
    await db.runAsync(
      `UPDATE shopping_items SET checked_at = ? WHERE source = 'manual' AND norm_name = ? AND checked_at IS NULL`,
      at,
      row.normName,
    );
  }
}

/** «Не потрібно»: hide an auto item until `untilDay` ('YYYY-MM-DD'); clears a tick. */
export async function snoozeAuto(
  db: SQLiteDatabase,
  row: { normName: string; displayName: string },
  untilDay: string,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO shopping_items (source, norm_name, display_name, snoozed_until, created_at)
     VALUES ('auto', ?, ?, ?, ?)
     ON CONFLICT (source, norm_name) DO UPDATE SET snoozed_until = excluded.snoozed_until, checked_at = NULL`,
    row.normName,
    row.displayName,
    untilDay,
    now.toISOString(),
  );
}

/** Undo for «не потрібно»: put an auto item's previous state back (null = it had none). */
export async function restoreAutoState(
  db: SQLiteDatabase,
  normName: string,
  previous: ShoppingState | null,
): Promise<void> {
  if (!previous) {
    await db.runAsync(`DELETE FROM shopping_items WHERE source = 'auto' AND norm_name = ?`, normName);
    return;
  }
  await db.runAsync(
    `UPDATE shopping_items SET checked_at = ?, snoozed_until = ? WHERE source = 'auto' AND norm_name = ?`,
    previous.checkedAt,
    previous.snoozedUntil,
    normName,
  );
}

/** Drops manual items ticked before today (local midnight) and long-stale auto state. */
export async function purgeShopping(db: SQLiteDatabase, now: Date): Promise<void> {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  await db.runAsync(
    `DELETE FROM shopping_items WHERE source = 'manual' AND checked_at IS NOT NULL AND checked_at < ?`,
    midnight,
  );
  const staleTick = new Date(now.getTime() - 60 * 86_400_000).toISOString();
  await db.runAsync(
    `DELETE FROM shopping_items
     WHERE source = 'auto' AND COALESCE(checked_at, '') < ?
       AND (snoozed_until IS NULL OR snoozed_until < ?)`,
    staleTick,
    addDays(dayKey(now), -30),
  );
}
