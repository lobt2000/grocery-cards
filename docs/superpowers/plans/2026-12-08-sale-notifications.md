# Sale Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Local sale-change + morning-digest notifications for On sale items via `expo-background-task` and `expo-notifications`, with snapshot diff and anti-spam.

**Architecture:** Pure `diff` / copy helpers feed a `runner` that syncs receipts, rebuilds sale matches, compares SQLite snapshot, applies 1/cycle + ≤3/day gates, and presents local notifications. A globally defined background task and the same runner after foreground sync/rebuild keep detection working closed or open. Proposals hosts toggles + first-visit permission; tap opens On sale.

**Tech Stack:** Expo SDK ~58, `expo-notifications`, `expo-background-task`, `expo-task-manager`, existing SQLite + `buildSaleMatches` / `syncAllReceipts`, AsyncStorage for toggles, Ukrainian copy in `src/i18n/uk.ts`.

**Spec:** `docs/superpowers/specs/2026-12-08-sale-notifications-design.md`

## Global Constraints

- Local notifications only — no Expo Push / FCM server.
- Immediate: any sale-price / shop-side change on items still On sale; max 1 immediate per runner cycle; max 3 immediates per calendar day.
- Digest: window 08:30–10:30 local; once per day; skip if On sale count is 0.
- Background `minimumInterval`: 60 minutes; task defined in global scope (imported from `index.ts`).
- Requires development build / APK — do not rely on Expo Go for background.
- Reuse `buildSaleMatches` / `syncAllReceipts`; do not reimplement matching.
- Do not commit unless the user explicitly asks.
- Follow `AGENTS.md`: `npx expo install` for Expo packages; no hand-edited `ios/` / `android/`.
- Verify with `npx tsc --noEmit` and `npx expo lint` before claiming done.

## File map

| File | Responsibility |
|---|---|
| `src/notifications/types.ts` | Shared snapshot / change types |
| `src/notifications/diff.ts` | Pure snapshot compare + change list |
| `src/notifications/copy.ts` | Pure title/body builders |
| `src/notifications/antiSpam.ts` | Pure daily counter + digest window gates |
| `src/notifications/diff.test.ts` | Node assert tests for diff/copy/antiSpam |
| `src/notifications/snapshotStore.ts` | SQLite snapshot + meta CRUD |
| `src/notifications/settings.ts` | AsyncStorage toggles + first-visit flag |
| `src/notifications/permissions.ts` | OS permission check/request + Android channel |
| `src/notifications/presenter.ts` | Present immediate / digest locals |
| `src/notifications/runner.ts` | Orchestrate sync → matches → diff → notify → persist |
| `src/notifications/backgroundTask.ts` | `defineTask` + register/unregister |
| `src/db/database.ts` | Create notify tables on open |
| `src/i18n/uk.ts` | Notification + settings strings |
| `src/navigation.ts` | Optional Proposals `tab` param |
| `src/screens/ProposalsScreen.tsx` | Toggles, first-visit prompt, tab from params, call runner after scan |
| `src/hooks/useHomeCards.ts` | Call runner after receipt sync |
| `App.tsx` | Notification response → navigate Proposals On sale |
| `index.ts` | Import background task side-effect + root |
| `app.json` | Plugins for notifications / background-task |
| `package.json` | New deps + `test:notifications` script |

---

### Task 1: Pure diff, copy, anti-spam (+ tests)

**Files:**
- Create: `src/notifications/types.ts`
- Create: `src/notifications/diff.ts`
- Create: `src/notifications/copy.ts`
- Create: `src/notifications/antiSpam.ts`
- Create: `src/notifications/diff.test.ts`
- Modify: `package.json` (devDependency `tsx`, script `test:notifications`)

**Interfaces:**
- Produces:
  - `SaleSnapshotRow = { itemKey: string; name: string; silpoSaleCents: number | null; atbSaleCents: number | null }`
  - `SaleChange = SaleSnapshotRow & { kind: 'new' | 'price' | 'shop' }`
  - `matchesToSnapshotRows(matches: Array<{ itemName: string; productKey: string | null; silpoPriceCents: number | null; atbPriceCents: number | null; silpoOnSale: boolean; atbOnSale: boolean }>): SaleSnapshotRow[]`
  - `diffSaleSnapshots(prev: SaleSnapshotRow[], next: SaleSnapshotRow[]): SaleChange[]`
  - `formatImmediateBody(changes: SaleChange[]): string`
  - `formatDigestBody(count: number, names: string[]): string`
  - `canSendImmediate(count: number, countDate: string, today: string): { ok: boolean; nextCount: number; nextDate: string }`
  - `shouldSendDigest(opts: { enabled: boolean; now: Date; lastDigestDate: string | null; onSaleCount: number }): boolean`

- [ ] **Step 1: Add `tsx` and test script**

```bash
npm install -D tsx
```

In `package.json` scripts add: `"test:notifications": "tsx src/notifications/diff.test.ts"`

- [ ] **Step 2: Write failing tests**

Create `src/notifications/diff.test.ts`:

```typescript
import assert from 'node:assert/strict';
import { matchesToSnapshotRows, diffSaleSnapshots } from './diff';
import { formatImmediateBody, formatDigestBody } from './copy';
import { canSendImmediate, shouldSendDigest } from './antiSpam';

const base = {
  itemName: 'Молоко',
  productKey: 'pk1',
  silpoPriceCents: 4500,
  atbPriceCents: null as number | null,
  silpoOnSale: true,
  atbOnSale: false,
};

{
  const rows = matchesToSnapshotRows([base]);
  assert.equal(rows[0].itemKey, 'pk1');
  assert.equal(rows[0].silpoSaleCents, 4500);
  assert.equal(rows[0].atbSaleCents, null);
}

{
  const prev = matchesToSnapshotRows([base]);
  const next = matchesToSnapshotRows([{ ...base, silpoPriceCents: 4000 }]);
  const changes = diffSaleSnapshots(prev, next);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'price');
}

{
  const prev = matchesToSnapshotRows([base]);
  const next = matchesToSnapshotRows([]);
  assert.equal(diffSaleSnapshots(prev, next).length, 0);
}

{
  const prev = matchesToSnapshotRows([base]);
  const next = matchesToSnapshotRows([
    { ...base, silpoOnSale: false, atbOnSale: true, silpoPriceCents: null, atbPriceCents: 3900 },
  ]);
  const changes = diffSaleSnapshots(prev, next);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'shop');
}

{
  const body = formatImmediateBody([
    { itemKey: 'a', name: 'Молоко', silpoSaleCents: 40, atbSaleCents: null, kind: 'new' },
    { itemKey: 'b', name: 'Хліб', silpoSaleCents: null, atbSaleCents: 20, kind: 'new' },
    { itemKey: 'c', name: 'Сир', silpoSaleCents: 10, atbSaleCents: null, kind: 'price' },
  ]);
  assert.match(body, /Молоко/);
  assert.match(body, /Хліб/);
  assert.match(body, /та ще 1/);
}

{
  assert.equal(formatDigestBody(5, ['Молоко']), '5 товарів з твого списку на акції · Молоко');
}

{
  const a = canSendImmediate(2, '2026-12-08', '2026-12-08');
  assert.equal(a.ok, true);
  assert.equal(a.nextCount, 3);
  const b = canSendImmediate(3, '2026-12-08', '2026-12-08');
  assert.equal(b.ok, false);
  const c = canSendImmediate(3, '2026-12-07', '2026-12-08');
  assert.equal(c.ok, true);
  assert.equal(c.nextCount, 1);
}

{
  const morning = new Date('2026-12-08T09:00:00');
  assert.equal(
    shouldSendDigest({ enabled: true, now: morning, lastDigestDate: null, onSaleCount: 2 }),
    true,
  );
  assert.equal(
    shouldSendDigest({ enabled: true, now: morning, lastDigestDate: '2026-12-08', onSaleCount: 2 }),
    false,
  );
  assert.equal(
    shouldSendDigest({ enabled: true, now: morning, lastDigestDate: null, onSaleCount: 0 }),
    false,
  );
  const evening = new Date('2026-12-08T20:00:00');
  assert.equal(
    shouldSendDigest({ enabled: true, now: evening, lastDigestDate: null, onSaleCount: 2 }),
    false,
  );
}

console.log('diff.test.ts OK');
```

- [ ] **Step 3: Run tests — expect FAIL (modules missing)**

Run: `npm run test:notifications`  
Expected: cannot find module `./diff` (or similar)

- [ ] **Step 4: Implement types + modules**

`src/notifications/types.ts`:

```typescript
export type SaleSnapshotRow = {
  itemKey: string;
  name: string;
  silpoSaleCents: number | null;
  atbSaleCents: number | null;
};

export type SaleChange = SaleSnapshotRow & {
  kind: 'new' | 'price' | 'shop';
};

export type SaleNotifyMeta = {
  immediateCountDate: string | null;
  immediateCount: number;
  lastDigestDate: string | null;
  lastRunAt: string | null;
};
```

`src/notifications/diff.ts`:

```typescript
import type { SaleChange, SaleSnapshotRow } from './types';

type MatchLike = {
  itemName: string;
  productKey: string | null;
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
};

export function itemKeyForMatch(m: MatchLike): string {
  if (m.productKey && m.productKey.trim()) return m.productKey.trim();
  return `name:${m.itemName.trim().toLowerCase()}`;
}

export function matchesToSnapshotRows(matches: MatchLike[]): SaleSnapshotRow[] {
  return matches.map((m) => ({
    itemKey: itemKeyForMatch(m),
    name: m.itemName,
    silpoSaleCents: m.silpoOnSale ? m.silpoPriceCents : null,
    atbSaleCents: m.atbOnSale ? m.atbPriceCents : null,
  }));
}

function shopMask(row: SaleSnapshotRow): number {
  return (row.silpoSaleCents != null ? 1 : 0) | (row.atbSaleCents != null ? 2 : 0);
}

export function diffSaleSnapshots(
  prev: SaleSnapshotRow[],
  next: SaleSnapshotRow[],
): SaleChange[] {
  const prevMap = new Map(prev.map((r) => [r.itemKey, r]));
  const changes: SaleChange[] = [];
  for (const n of next) {
    const p = prevMap.get(n.itemKey);
    if (!p) {
      changes.push({ ...n, kind: 'new' });
      continue;
    }
    const priceChanged =
      p.silpoSaleCents !== n.silpoSaleCents || p.atbSaleCents !== n.atbSaleCents;
    if (!priceChanged) continue;
    const kind = shopMask(p) !== shopMask(n) ? 'shop' : 'price';
    changes.push({ ...n, kind });
  }
  return changes;
}
```

`src/notifications/copy.ts`:

```typescript
import type { SaleChange } from './types';

export const IMMEDIATE_TITLE = 'Нові акції для тебе';
export const DIGEST_TITLE = 'Акції на сьогодні';

export function formatImmediateBody(changes: SaleChange[]): string {
  if (changes.length === 0) return '';
  if (changes.length === 1) {
    const c = changes[0];
    const shop =
      c.silpoSaleCents != null && c.atbSaleCents != null
        ? 'Сільпо/АТБ'
        : c.silpoSaleCents != null
          ? 'Сільпо'
          : 'АТБ';
    const cents = c.silpoSaleCents ?? c.atbSaleCents;
    const price =
      cents != null ? `${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)} ₴` : '';
    return price ? `${c.name} · ${shop} ${price}` : c.name;
  }
  const names = changes.slice(0, 2).map((c) => c.name);
  const rest = changes.length - 2;
  return rest > 0 ? `${names.join(', ')} та ще ${rest}` : names.join(', ');
}

export function formatDigestBody(count: number, names: string[]): string {
  const head = `${count} товарів з твого списку на акції`;
  const sample = names.filter(Boolean).slice(0, 2);
  return sample.length ? `${head} · ${sample.join(', ')}` : head;
}
```

`src/notifications/antiSpam.ts`:

```typescript
export function canSendImmediate(
  count: number,
  countDate: string | null,
  today: string,
): { ok: boolean; nextCount: number; nextDate: string } {
  const effective = countDate === today ? count : 0;
  if (effective >= 3) return { ok: false, nextCount: effective, nextDate: today };
  return { ok: true, nextCount: effective + 1, nextDate: today };
}

export function shouldSendDigest(opts: {
  enabled: boolean;
  now: Date;
  lastDigestDate: string | null;
  onSaleCount: number;
}): boolean {
  if (!opts.enabled || opts.onSaleCount <= 0) return false;
  const y = opts.now.getFullYear();
  const m = String(opts.now.getMonth() + 1).padStart(2, '0');
  const d = String(opts.now.getDate()).padStart(2, '0');
  const today = `${y}-${m}-${d}`;
  if (opts.lastDigestDate === today) return false;
  const minutes = opts.now.getHours() * 60 + opts.now.getMinutes();
  // 08:30–10:30 inclusive window
  return minutes >= 8 * 60 + 30 && minutes <= 10 * 60 + 30;
}

export function localToday(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
```

- [ ] **Step 5: Run tests — expect PASS**

Run: `npm run test:notifications`  
Expected: `diff.test.ts OK`

- [ ] **Step 6: Commit** (only if user asks)

```bash
git add package.json package-lock.json src/notifications/
git commit -m "feat(notifications): pure diff, copy, and anti-spam helpers"
```

---

### Task 2: SQLite snapshot store + schema

**Files:**
- Modify: `src/db/database.ts` (add tables inside `execAsync`)
- Create: `src/notifications/snapshotStore.ts`

**Interfaces:**
- Consumes: `getDb` from `../db/database`; types from `./types`
- Produces:
  - `loadSnapshot(): Promise<SaleSnapshotRow[]>`
  - `replaceSnapshot(rows: SaleSnapshotRow[]): Promise<void>`
  - `loadMeta(): Promise<SaleNotifyMeta>`
  - `saveMeta(meta: SaleNotifyMeta): Promise<void>`

- [ ] **Step 1: Extend schema in `getDb` bootstrap**

Inside the existing `db.execAsync(\`...\`)` string in `src/db/database.ts`, append:

```sql
        CREATE TABLE IF NOT EXISTS sale_notify_snapshot (
          item_key TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          silpo_sale_cents INTEGER,
          atb_sale_cents INTEGER,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sale_notify_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          immediate_count_date TEXT,
          immediate_count INTEGER NOT NULL DEFAULT 0,
          last_digest_date TEXT,
          last_run_at TEXT
        );
        INSERT OR IGNORE INTO sale_notify_meta (id, immediate_count, immediate_count_date, last_digest_date, last_run_at)
          VALUES (1, 0, NULL, NULL, NULL);
```

- [ ] **Step 2: Implement `snapshotStore.ts`**

```typescript
import { getDb } from '../db/database';
import type { SaleNotifyMeta, SaleSnapshotRow } from './types';

export async function loadSnapshot(): Promise<SaleSnapshotRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    item_key: string;
    name: string;
    silpo_sale_cents: number | null;
    atb_sale_cents: number | null;
  }>(`SELECT item_key, name, silpo_sale_cents, atb_sale_cents FROM sale_notify_snapshot`);
  return rows.map((r) => ({
    itemKey: r.item_key,
    name: r.name,
    silpoSaleCents: r.silpo_sale_cents,
    atbSaleCents: r.atb_sale_cents,
  }));
}

export async function replaceSnapshot(rows: SaleSnapshotRow[]): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.execAsync(`DELETE FROM sale_notify_snapshot`);
    for (const r of rows) {
      await db.runAsync(
        `INSERT INTO sale_notify_snapshot (item_key, name, silpo_sale_cents, atb_sale_cents, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        r.itemKey,
        r.name,
        r.silpoSaleCents,
        r.atbSaleCents,
        now,
      );
    }
  });
}

export async function loadMeta(): Promise<SaleNotifyMeta> {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    immediate_count_date: string | null;
    immediate_count: number;
    last_digest_date: string | null;
    last_run_at: string | null;
  }>(`SELECT immediate_count_date, immediate_count, last_digest_date, last_run_at FROM sale_notify_meta WHERE id = 1`);
  return {
    immediateCountDate: row?.immediate_count_date ?? null,
    immediateCount: row?.immediate_count ?? 0,
    lastDigestDate: row?.last_digest_date ?? null,
    lastRunAt: row?.last_run_at ?? null,
  };
}

export async function saveMeta(meta: SaleNotifyMeta): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE sale_notify_meta SET immediate_count_date = ?, immediate_count = ?, last_digest_date = ?, last_run_at = ? WHERE id = 1`,
    meta.immediateCountDate,
    meta.immediateCount,
    meta.lastDigestDate,
    meta.lastRunAt,
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`  
Expected: no errors from new store/schema.

- [ ] **Step 4: Commit** (only if user asks)

---

### Task 3: Settings + permissions + presenter

**Files:**
- Create: `src/notifications/settings.ts`
- Create: `src/notifications/permissions.ts`
- Create: `src/notifications/presenter.ts`
- Modify: `app.json` (plugins)
- Install packages via `npx expo install`

**Interfaces:**
- Produces:
  - `getNotifySettings(): Promise<{ immediate: boolean; digest: boolean; prompted: boolean }>`
  - `setNotifySettings(partial): Promise<void>`
  - `ensureNotifyPermissions(): Promise<boolean>`
  - `getNotifyPermissionGranted(): Promise<boolean>`
  - `ensureAndroidChannel(): Promise<void>`
  - `presentImmediate(changes: SaleChange[]): Promise<boolean>`
  - `presentDigest(count: number, names: string[]): Promise<boolean>`
  - Data payload `{ type: 'sale-notify'; tab: 'sales' }` on both

- [ ] **Step 1: Install Expo packages**

```bash
npx expo install expo-notifications expo-background-task expo-task-manager
```

- [ ] **Step 2: Update `app.json` plugins**

Ensure `plugins` includes (merge with existing):

```json
    "plugins": [
      "expo-secure-store",
      "expo-sqlite",
      "expo-web-browser",
      "expo-background-task",
      [
        "expo-notifications",
        {
          "sounds": [],
          "enableBackgroundRemoteNotifications": false
        }
      ]
    ]
```

Also under `android`, if docs require `POST_NOTIFICATIONS`, the notifications config plugin handles it on prebuild — do not create `android/` by hand.

- [ ] **Step 3: Implement settings**

```typescript
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'saleNotify.settings.v1';

export type NotifySettings = {
  immediate: boolean;
  digest: boolean;
  prompted: boolean;
};

const DEFAULTS: NotifySettings = { immediate: false, digest: false, prompted: false };

export async function getNotifySettings(): Promise<NotifySettings> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return { ...DEFAULTS };
  try {
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function setNotifySettings(partial: Partial<NotifySettings>): Promise<NotifySettings> {
  const cur = await getNotifySettings();
  const next = { ...cur, ...partial };
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
```

- [ ] **Step 4: Implement permissions**

```typescript
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const SALE_CHANNEL_ID = 'sale-alerts';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(SALE_CHANNEL_ID, {
    name: 'Акції',
    importance: Notifications.AndroidImportance.HIGH,
  });
}

export async function getNotifyPermissionGranted(): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted';
}

export async function ensureNotifyPermissions(): Promise<boolean> {
  await ensureAndroidChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.status === 'granted';
}
```

- [ ] **Step 5: Implement presenter**

```typescript
import * as Notifications from 'expo-notifications';
import { DIGEST_TITLE, formatDigestBody, formatImmediateBody, IMMEDIATE_TITLE } from './copy';
import { SALE_CHANNEL_ID, ensureAndroidChannel } from './permissions';
import type { SaleChange } from './types';

const DATA = { type: 'sale-notify', tab: 'sales' as const };

export async function presentImmediate(changes: SaleChange[]): Promise<boolean> {
  if (!changes.length) return false;
  await ensureAndroidChannel();
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: IMMEDIATE_TITLE,
        body: formatImmediateBody(changes),
        data: DATA,
        ...(PlatformAndroid()),
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}

export async function presentDigest(count: number, names: string[]): Promise<boolean> {
  if (count <= 0) return false;
  await ensureAndroidChannel();
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: DIGEST_TITLE,
        body: formatDigestBody(count, names),
        data: DATA,
        ...(PlatformAndroid()),
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}

function PlatformAndroid(): { channelId?: string } {
  // Avoid importing Platform twice if already in permissions — duplicate import ok
  const { Platform } = require('react-native') as typeof import('react-native');
  return Platform.OS === 'android' ? { channelId: SALE_CHANNEL_ID } : {};
}
```

Prefer a clean `import { Platform } from 'react-native'` at top instead of `require` — use that in the real file.

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit`  
Expected: pass.

- [ ] **Step 7: Commit** (only if user asks)

---

### Task 4: Runner + background task + `index.ts`

**Files:**
- Create: `src/notifications/runner.ts`
- Create: `src/notifications/backgroundTask.ts`
- Modify: `index.ts`

**Interfaces:**
- Consumes: `syncAllReceipts`, `buildSaleMatches`, diff/snapshot/settings/presenter/antiSpam
- Produces:
  - `runSaleNotifyCycle(opts?: { skipNetworkSync?: boolean; matches?: SaleMatch[] }): Promise<{ notified: 'immediate' | 'digest' | null; changes: number }>`
  - `SALE_NOTIFY_TASK = 'sale-notify-background'`
  - `registerSaleNotifyTask(): Promise<void>`
  - `unregisterSaleNotifyTask(): Promise<void>`
  - `syncBackgroundRegistration(settings): Promise<void>` — register if either toggle on + permission granted

- [ ] **Step 1: Implement `runner.ts`**

```typescript
import { syncAllReceipts } from '../sync/receipts';
import { buildSaleMatches, type SaleMatch } from '../sync/saleMatches';
import { canSendImmediate, localToday, shouldSendDigest } from './antiSpam';
import { diffSaleSnapshots, matchesToSnapshotRows } from './diff';
import { presentDigest, presentImmediate } from './presenter';
import { getNotifyPermissionGranted } from './permissions';
import { getNotifySettings } from './settings';
import { loadMeta, loadSnapshot, replaceSnapshot, saveMeta } from './snapshotStore';

export async function runSaleNotifyCycle(opts?: {
  skipNetworkSync?: boolean;
  matches?: SaleMatch[];
}): Promise<{ notified: 'immediate' | 'digest' | null; changes: number }> {
  const settings = await getNotifySettings();
  const permitted = await getNotifyPermissionGranted();
  if ((!settings.immediate && !settings.digest) || !permitted) {
    return { notified: null, changes: 0 };
  }

  if (!opts?.skipNetworkSync) {
    try {
      await syncAllReceipts({ rebuildStats: true });
    } catch {
      // keep going with cached DB / provided matches
    }
  }

  let matches = opts?.matches;
  if (!matches) {
    try {
      const built = await buildSaleMatches();
      matches = built.matches;
    } catch {
      return { notified: null, changes: 0 };
    }
  }

  const nextRows = matchesToSnapshotRows(matches);
  const prevRows = await loadSnapshot();
  const changes = diffSaleSnapshots(prevRows, nextRows);
  const meta = await loadMeta();
  const now = new Date();
  const today = localToday(now);
  let notified: 'immediate' | 'digest' | null = null;
  let nextMeta = { ...meta, lastRunAt: now.toISOString() };

  if (settings.immediate && changes.length > 0) {
    const gate = canSendImmediate(meta.immediateCount, meta.immediateCountDate, today);
    if (gate.ok) {
      const ok = await presentImmediate(changes);
      if (ok) {
        notified = 'immediate';
        nextMeta = {
          ...nextMeta,
          immediateCount: gate.nextCount,
          immediateCountDate: gate.nextDate,
        };
      }
    }
  }

  if (
    notified === null &&
    shouldSendDigest({
      enabled: settings.digest,
      now,
      lastDigestDate: nextMeta.lastDigestDate,
      onSaleCount: nextRows.length,
    })
  ) {
    const ok = await presentDigest(
      nextRows.length,
      nextRows.map((r) => r.name),
    );
    if (ok) {
      notified = 'digest';
      nextMeta = { ...nextMeta, lastDigestDate: today };
    }
  } else if (
    notified === 'immediate' &&
    shouldSendDigest({
      enabled: settings.digest,
      now,
      lastDigestDate: nextMeta.lastDigestDate,
      onSaleCount: nextRows.length,
    })
  ) {
    // Spec: digest still ok same morning after immediates
    const ok = await presentDigest(
      nextRows.length,
      nextRows.map((r) => r.name),
    );
    if (ok) {
      notified = 'digest';
      nextMeta = { ...nextMeta, lastDigestDate: today };
    }
  }

  await replaceSnapshot(nextRows);
  await saveMeta(nextMeta);
  return { notified, changes: changes.length };
}
```

Note: if both immediate and digest fire in one run, prefer returning `'digest'` as last write, or extend return to `{ immediate: boolean; digest: boolean }` — use:

```typescript
export async function runSaleNotifyCycle(...): Promise<{
  immediate: boolean;
  digest: boolean;
  changes: number;
}>
```

and set flags independently (cleaner; implement that shape instead of single `notified`).

- [ ] **Step 2: Implement `backgroundTask.ts`**

```typescript
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { getNotifyPermissionGranted } from './permissions';
import { runSaleNotifyCycle } from './runner';
import { getNotifySettings, type NotifySettings } from './settings';

export const SALE_NOTIFY_TASK = 'sale-notify-background';

TaskManager.defineTask(SALE_NOTIFY_TASK, async () => {
  try {
    await runSaleNotifyCycle();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerSaleNotifyTask(): Promise<void> {
  const isRegistered = await TaskManager.isTaskRegisteredAsync(SALE_NOTIFY_TASK);
  if (isRegistered) return;
  await BackgroundTask.registerTaskAsync(SALE_NOTIFY_TASK, { minimumInterval: 60 });
}

export async function unregisterSaleNotifyTask(): Promise<void> {
  const isRegistered = await TaskManager.isTaskRegisteredAsync(SALE_NOTIFY_TASK);
  if (!isRegistered) return;
  await BackgroundTask.unregisterTaskAsync(SALE_NOTIFY_TASK);
}

export async function syncBackgroundRegistration(
  settings?: NotifySettings,
): Promise<void> {
  const s = settings ?? (await getNotifySettings());
  const permitted = await getNotifyPermissionGranted();
  if (permitted && (s.immediate || s.digest)) {
    await registerSaleNotifyTask();
  } else {
    await unregisterSaleNotifyTask();
  }
}
```

- [ ] **Step 3: Wire `index.ts`**

```typescript
import './src/notifications/backgroundTask';
import { registerRootComponent } from 'expo';
import App from './App';

registerRootComponent(App);
```

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`  
Expected: pass.

- [ ] **Step 5: Commit** (only if user asks)

---

### Task 5: Proposals UI, i18n, navigation tap

**Files:**
- Modify: `src/i18n/uk.ts` (add `t.notify.*`)
- Modify: `src/navigation.ts` (`Proposals: { tab?: 'sales' | 'often' } | undefined`)
- Modify: `src/screens/ProposalsScreen.tsx`
- Modify: `src/hooks/useHomeCards.ts`
- Modify: `App.tsx`

**Interfaces:**
- Consumes: settings/permissions/runner/syncBackgroundRegistration
- Produces: UI toggles; first-visit Alert; after `buildSaleMatches` / home sync call `runSaleNotifyCycle`; notification tap → Proposals sales tab

- [ ] **Step 1: Add i18n strings**

Under `t` in `src/i18n/uk.ts`:

```typescript
  notify: {
    sectionTitle: 'Сповіщення про акції',
    immediate: 'Миттєві при зміні ціни',
    digest: 'Ранкове зведення (~09:00)',
    needPermission: 'Увімкніть сповіщення в налаштуваннях системи',
    firstTitle: 'Сповіщення про акції',
    firstBody:
      'Ми підкажемо, коли товари з «часто купую» з’являться на акції, і надішлемо коротке ранкове зведення.',
    allow: 'Дозволити',
    notNow: 'Не зараз',
  },
```

- [ ] **Step 2: Navigation param**

```typescript
export type RootTabParamList = {
  CardsTab: undefined;
  Receipts: undefined;
  Proposals: { tab?: 'sales' | 'often' } | undefined;
};
```

- [ ] **Step 3: ProposalsScreen wiring**

- On mount / focus: `getNotifySettings`; if `!prompted`, show `Alert.alert` with allow/not now → `ensureNotifyPermissions` → `setNotifySettings({ prompted: true, immediate: granted, digest: granted })` → `syncBackgroundRegistration`.
- Render two switches bound to settings; on change → save + permission if enabling + `syncBackgroundRegistration`.
- After successful `buildSaleMatches` in `scanOffers`, call `runSaleNotifyCycle({ skipNetworkSync: true, matches: result.matches })`.
- Read `route.params?.tab` via `useRoute` / `useLocalSearchParams` equivalent for React Navigation (`useRoute<RouteProp<RootTabParamList, 'Proposals'>>`) and `setTab` accordingly.

- [ ] **Step 4: Home sync**

In `useHomeCards` `onRefresh`, after `syncAllReceipts`, call:

```typescript
void import('../notifications/runner').then(({ runSaleNotifyCycle }) =>
  runSaleNotifyCycle({ skipNetworkSync: true }),
);
```

(or static import). Runner will call `buildSaleMatches` itself when matches omitted.

- [ ] **Step 5: App tap handler**

In `App.tsx`, keep a `navigationRef` on `NavigationContainer`. On mount:

```typescript
import * as Notifications from 'expo-notifications';

// inside App:
const navigationRef = useNavigationContainerRef<...>();

useEffect(() => {
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    if (data?.type === 'sale-notify') {
      navigationRef.navigate('Proposals', { tab: 'sales' });
    }
  });
  const last = Notifications.getLastNotificationResponse();
  if (last?.notification.request.content.data?.type === 'sale-notify') {
    navigationRef.navigate('Proposals', { tab: 'sales' });
  }
  return () => sub.remove();
}, []);
```

Wire `ref={navigationRef}` on `NavigationContainer`.

- [ ] **Step 6: Lint + typecheck**

```bash
npx tsc --noEmit
npx expo lint
```

Expected: clean (fix any new lint only in touched files).

- [ ] **Step 7: Manual checklist**

- Dev build APK (not Expo Go alone for background).
- First open Proposals → permission dialog path.
- Toggles off → no notifications; task unregistered.
- `BackgroundTask.triggerTaskWorkerForTestingAsync()` in a temporary Status/dev button (optional, remove or keep behind `__DEV__`).
- Tap notification → Proposals On sale.
- Fourth immediate same day suppressed; empty digest not sent.

- [ ] **Step 8: Commit** (only if user asks)

---

## Spec coverage check

| Spec item | Task |
|---|---|
| Local + background-task architecture | 3, 4 |
| Snapshot + meta | 2 |
| Diff any sale change; leave = no notify | 1 |
| 1/cycle + ≤3/day | 1, 4 |
| Digest 08:30–10:30, no empty | 1, 4 |
| Two toggles + first Proposals prompt | 5 |
| Tap → On sale | 5 |
| Foreground after sync/rebuild | 5 |
| Ukrainian copy | 1 (defaults) + 5 (UI) |
| No remote push / no sync-fail alerts | 4 (errors quiet) |
| Unit tests diff/anti-spam/copy | 1 |

## Placeholder / consistency review

- Runner return type standardized to `{ immediate: boolean; digest: boolean; changes: number }` in Task 4.
- `itemKey` = `productKey` or `name:${lower}`.
- Presenter uses `trigger: null` for immediate local present (Expo local).
- Digest may fire in the same morning run after an immediate (spec).
