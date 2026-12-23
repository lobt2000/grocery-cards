# Shopping List Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A «Список» tab listing running-low items + manual items, tickable, with cached sale badges and a store filter.

**Architecture:** Pure `buildShoppingList()` merges predictions, the local sale snapshot and stored user actions into rows. A `shopping_items` table (migration v5) stores only user actions. A hook loads the three sources and calls the pure function; the screen renders it.

**Tech Stack:** Expo SDK 58, Expo Router tabs, expo-sqlite, node:test via tsx (node:sqlite adapter for DB tests).

**Spec:** `docs/superpowers/specs/2026-12-23-shopping-list-design.md`

## Global Constraints

- Works offline: only local sources (`getPurchasePredictions`, `loadSnapshot`, `shopping_items`).
- Copy is Ukrainian, in `src/i18n/shopping.ts` (`ts` export), plurals via `plural` from `components/insights/math`.
- Running-low threshold is the existing `RUNNING_LOW_RATIO` (0.8); never hardcode 0.8.
- All DB writes go through `withWriteLock` (shared lock in `src/db/database.ts`).
- Days are `'YYYY-MM-DD'` local (`dayKey`, `addDays`, `daysBetween` from `src/db/insightsMath.ts`).

## Review Focus

1. **Tick during a trip, receipt not yet synced**: item stays in «У кошику», never bounces back unticked the same day. → Task 1 test.
2. **Same product in snapshot under a slightly different display name**: join uses `normalizeItemName`; unmatched → no badge, no crash. → Task 1 test.
3. **Manual item with the same text as an auto item**: both shown once each? → manual row is dropped if an unticked auto row has the same `normName` (no duplicate). → Task 1 test.
4. **Empty states**: no receipts / nothing running low / filter matches nothing → explanatory text, not a blank screen. → Task 3.
5. **Whitespace-only manual text** is ignored. → Task 2 test.

---

### Task 1: Pure list builder

**Files:** Create `src/shopping/list.ts`, `src/i18n/shopping.ts`; Test `tests/shopping/list.test.ts`

**Interfaces — Produces:**
- `type ShoppingState = { normName: string; displayName: string; source: 'auto' | 'manual'; checkedAt: string | null /* ISO */; snoozedUntil: string | null /* day */ }`
- `type SaleBadge = { store: 'silpo' | 'atb'; cents: number | null /* 0/null → price unknown */ }`
- `type ShoppingRow = { key: string /* `${source}:${normName}` */; normName: string; title: string; source: 'auto' | 'manual'; subtitle: string | null; sales: SaleBadge[]; checked: boolean }`
- `type ShoppingFilter = 'all' | 'silpo' | 'atb'`
- `buildShoppingList(input: { predictions: PurchasePrediction[]; sales: SaleSnapshotRow[]; state: ShoppingState[]; now: Date; filter: ShoppingFilter }): { toBuy: ShoppingRow[]; inBasket: ShoppingRow[] }`
- `ts.usual(gapDays, lastBoughtDay)` → «зазвичай раз на 7 дн · востаннє 12.12» (gap rounded, min 1)

**Rules (the algorithm the tests pin):**
- Auto candidate = prediction with `runningLow`, minus auto states whose `snoozedUntil > today`.
- Auto state with `checkedAt`: tick day = `dayKey(new Date(checkedAt))`. If `daysBetween(tickDay, today) < 2` → `inBasket`. Else hidden until `addDays(tickDay, round(gapDays × RUNNING_LOW_RATIO))`, after which it is a normal unticked candidate again.
- Manual unticked → `toBuy` after auto rows (insertion order = state order). Manual ticked → `inBasket` (purging after midnight is Task 2's job).
- Manual row dropped when an unticked auto row has the same `normName`.
- Sales: `normalizeItemName(row.name)` → badges for `silpoSaleCents != null` / `atbSaleCents != null`, Silpo first.
- Filter `silpo|atb`: auto rows only if they have a badge for that store; manual rows always. Applies to both sections.
- Order: auto by prediction order (already most-overdue first).

- [ ] **Step 1: Failing tests** in `tests/shopping/list.test.ts` (use `import '../matching/stubExpo'` first since `normalizeItemName` pulls expo modules; build predictions by hand):
  - running-low items appear in prediction order; non-running-low ones don't
  - auto ticked today → in `inBasket` with `checked: true`; ticked 1 day ago still in basket; ticked 3 days ago with gap 10 → hidden; ticked 9 days ago with gap 10 (≥ round(8)) → back in `toBuy` unticked
  - snoozed until tomorrow → hidden; snoozed until today → shown
  - sale snapshot row named «Молоко Ферма 2,5%» matches prediction name `normalizeItemName('МОЛОКО ФЕРМА 2,5% ')`; badges `[{store:'silpo',cents:4290}]`; unmatched snapshot rows ignored
  - filter `atb`: auto without ATB badge dropped, manual kept
  - manual «молоко ферма 2,5%» dropped while the same auto item is unticked
  - subtitle equals `ts.usual(7, '2026-12-12')` = `'зазвичай раз на 7 дн · востаннє 12.12'`
- [ ] **Step 2:** `npx tsx --test tests/shopping/list.test.ts` → FAIL (module missing)
- [ ] **Step 3:** Implement `src/shopping/list.ts` and `src/i18n/shopping.ts`
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5:** Commit `feat(shopping): pure shopping list builder`

---

### Task 2: Storage (migration v5 + queries)

**Files:** Modify `src/db/migrations.ts`, `tests/data/migrations.test.ts` (version 4 → 5); Create `src/db/shoppingList.ts`; Test `tests/data/shoppingList.test.ts` (reuse the node:sqlite adapter — move `openDb` into `tests/data/sqliteAdapter.ts` and import it from both tests)

**Interfaces — Produces** (each takes `db: SQLiteDatabase` first so tests can pass the adapter; screen code wraps with `getDb()` + `withWriteLock`):
- Migration v5:
  ```sql
  CREATE TABLE IF NOT EXISTS shopping_items (
    source TEXT NOT NULL CHECK (source IN ('auto','manual')),
    norm_name TEXT NOT NULL,
    display_name TEXT NOT NULL,
    checked_at TEXT,
    snoozed_until TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (source, norm_name)
  );
  ```
- `loadShoppingState(db): Promise<ShoppingState[]>` (ordered by `created_at, rowid`)
- `addManualItem(db, text: string, now: Date): Promise<boolean>` — trims; empty → false; `INSERT … ON CONFLICT DO UPDATE SET checked_at = NULL` (re-adding a ticked one un-ticks it)
- `setChecked(db, row: { source; normName; displayName }, checked: boolean, now: Date): Promise<void>` — upsert; `checked_at = now.toISOString()` or NULL; unticking an auto row also clears nothing else
- `snoozeAuto(db, row: { normName; displayName }, untilDay: string, now: Date): Promise<void>` — upsert `snoozed_until`, `checked_at = NULL`
- `purgeShopping(db, now: Date): Promise<void>` — delete manual rows ticked before today's local midnight; delete auto rows whose `snoozed_until` < today−30 and `checked_at` older than 60 days (garbage only)

- [ ] **Step 1: Failing tests**: migration reaches v5 and `shopping_items` exists; `addManualItem('  ')` → false, nothing stored; add → tick → `loadShoppingState` shows `checkedAt`; re-add un-ticks; `purgeShopping` at next day removes the ticked manual row but keeps an unticked one; `snoozeAuto` stores day and clears tick.
- [ ] **Step 2:** run → FAIL
- [ ] **Step 3:** Implement
- [ ] **Step 4:** `npm test` → PASS
- [ ] **Step 5:** Commit `feat(db): shopping_items table and queries`

---

### Task 3: Hook, screen, tab

**Files:** Create `src/hooks/useShoppingList.ts`, `src/screens/ShoppingListScreen.tsx`, `src/app/(tabs)/list.tsx` (re-export like `insights.tsx`); Modify `src/app/(tabs)/_layout.tsx` (tab `list` between `insights` and `proposals`, title `ts.title` = «Список», icon `basket` / `basket-outline`)

**Interfaces:**
- Consumes Task 1 `buildShoppingList` + types; Task 2 queries; `getPurchasePredictions({ maxRatio: 3, today })` (same as Insights), `loadSnapshot()`.
- `useShoppingList(): { toBuy; inBasket; filter; setFilter; add(text): Promise<void>; toggle(row): Promise<void>; snooze(row): Promise<void>; loading: boolean; hasHistory: boolean }` — reloads on focus (`useFocusEffect`); `purgeShopping` once per load; snooze uses the row's prediction `gapDays` → `addDays(today, round(gapDays))`.
- Screen: `TextField` + «Додати» button on top; segmented filter (Усе / Сільпо / АТБ, accents `colors.silpo` / `colors.atb`); `SectionList` «Купити» / «У кошику»; row tap = toggle, long-press on auto row = snooze (toast-free; row disappears); checked rows: strike-through + muted. Sale badges as small pills «Сільпо · акція 42.90 ₴» (`formatMoneyUah`; cents 0/null → «Сільпо · акція»). Empty states from `ts`: no history (`ts.emptyNoHistory`), nothing to buy (`ts.emptyNothing`), filter empty (`ts.emptyFilter`).
- Large touch targets (row min height 56), theme tokens from `src/theme`.

- [ ] **Step 1:** Implement hook, screen, route, tab.
- [ ] **Step 2:** `npx tsc --noEmit`, `npx expo lint`, `npm test` → clean.
- [ ] **Step 3:** Smoke-render on web: `npx expo export --platform web` builds without errors (no device available).
- [ ] **Step 4:** README Features bullet; commit `feat(shopping): «Список» tab`
