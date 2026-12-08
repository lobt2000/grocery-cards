# Sale notifications — design

**Date:** 2026-12-08  
**Status:** Approved (conversation) — awaiting spec review  
**Approach:** Local notifications + `expo-background-task` (no remote push)

## Goal

Notify the user about **sale changes on often-bought items** (On sale list), using on-device data only:

1. **Immediate** — when sale prices change (batched).
2. **Morning digest** — once per day in a ~09:00 window when there is at least one On sale item.

## Locked decisions

| Topic | Choice |
|---|---|
| Trigger content | Sales on often-buy / On sale items only |
| Timing | Immediate on change + morning digest |
| Detection | Background sync (`expo-background-task`) + same path after foreground sync/rebuild |
| “New” sale | Any sale-price change: first appearance, price change, or shop side change |
| Anti-spam | Max **1 immediate per sync cycle**; max **~3 immediates per calendar day**; overflow updates snapshot only and waits for digest |
| Digest time | Fixed ~09:00 as window **08:30–10:30**; no quiet hours; immediates any time |
| Empty digest | Do **not** send if On sale count is 0 |
| Settings | Two toggles: immediate / morning digest; OS permission prompt on first Proposals visit |
| Tap | Open Proposals → On sale tab |
| Transport | Local `expo-notifications` only (no Expo Push / FCM server) |

## Non-goals

- Remote / headless push
- User-picked digest time or quiet hours
- Per-item notification spam
- Notifying about sync failures
- iOS-first polish (Android sideload is primary)

## Architecture

```text
[expo-background-task | foreground sync/rebuild]
        → light receipt sync (if logged in)
        → rebuild sale matches (On sale)
        → diff vs sale_notify_snapshot
        → anti-spam (1/cycle, ≤3/day)
        → local notification (if toggles + permission allow)
        → write snapshot + meta
        → tap → Proposals (On sale)
```

### Packages (Expo SDK 58)

- `expo-notifications`
- `expo-background-task`
- `expo-task-manager`

Requires a **development build / APK**. Do not rely on Expo Go for background execution.

### Background task

- Define task in global scope (imported early from `index.ts`).
- Register when notifications are enabled; unregister when both toggles are off (or permission denied permanently).
- `minimumInterval`: **60 minutes** (system may delay; Android floor is 15 minutes).
- OEM battery killers may suppress runs; document as known limitation.

### Foreground

After Home sync or Proposals “Rebuild & scan”, run the same `runner` so the user does not wait for the next background tick.

### Morning digest

On each successful run: if digest toggle is on, local time is in **08:30–10:30**, `last_digest_date` ≠ today, and On sale count **> 0** → send one digest and set `last_digest_date`.

## Data model

### `sale_notify_snapshot`

| Column | Meaning |
|---|---|
| `item_key` | Stable often-buy / product key |
| `silpo_sale_cents` | Nullable sale price on Silpo |
| `atb_sale_cents` | Nullable sale price on ATB |
| `updated_at` | Last snapshot write |

### `sale_notify_meta` (single-row / key-value)

| Field | Meaning |
|---|---|
| `immediate_count_date` | Calendar day for the counter (YYYY-MM-DD) |
| `immediate_count` | Immediates sent today (0–3) |
| `last_digest_date` | Last digest calendar day |
| `last_run_at` | Last runner completion |

### Diff rules

Compare current On sale rows to snapshot. A **change** exists if for an `item_key` that is still On sale:

- a sale cents field goes from `null` → number or number → `null` (while the other shop still has a sale), or
- a sale cents value changes, or
- which shop(s) have a sale changes (Silpo-only ↔ ATB-only ↔ both).

Items that **leave** On sale entirely: update snapshot, **no** notification.

After each run (notify or not): snapshot becomes the current On sale set.

## Notification copy

### Immediate (one bundle per cycle)

- **Title:** «Нові акції для тебе»
- **Body:** up to two product names; if more, «та ще K». Single item may include short shop/price.

### Digest

- **Title:** «Акції на сьогодні»
- **Body:** «N товарів з твого списку на акції» (+ optional 1–2 names).

### Anti-spam

1. All changes in one run → **at most one** immediate notification.
2. If `immediate_count` for today is already **3**, skip immediate; still update snapshot; digest may still fire in-window.
3. Digest once per day max (via `last_digest_date`).

## Settings & permissions

- Storage: AsyncStorage (or SecureStore) for `notifyImmediate` / `notifyDigest` booleans (default: both on after permission granted; both off until then).
- First visit to **Proposals**: short in-app explanation → `requestPermissionsAsync`. Deny → toggles off / disabled with hint to system Settings.
- Settings UI: two toggles on **Proposals** (Status may show last notify run only); toggling on re-requests permission if needed and registers the background task.

## Modules

| Module | Responsibility |
|---|---|
| `src/notifications/permissions.ts` | Check / request OS permission |
| `src/notifications/settings.ts` | Read/write toggles |
| `src/notifications/diff.ts` | Snapshot vs current On sale → change list |
| `src/notifications/presenter.ts` | Build title/body; present local notification |
| `src/notifications/runner.ts` | Orchestrate sync → matches → diff → anti-spam → present → persist |
| `src/notifications/backgroundTask.ts` | `TaskManager.defineTask` + register/unregister |
| UI | Toggles + first-visit prompt; navigation param to On sale on tap |

Reuse existing `saleMatches` / receipt sync; do not duplicate matching logic inside notifications.

## Errors

- Network / auth failure in background: no user-facing alert; return failed/success without notify; **do not** clear snapshot.
- Missing shop credentials: skip network bits quietly; still may digest from last cached On sale if runner can load it.
- Notification present failure: log to diagnostics/status; leave counters unchanged if send did not succeed.

## Testing

- **Unit:** diff cases; daily immediate counter reset; bundle body formatting; digest window gate.
- **Manual:** permission flow; toggles; `BackgroundTask.triggerTaskWorkerForTestingAsync` in dev; tap opens On sale; verify no empty digest; verify 4th immediate in a day is suppressed.

## Open implementation notes (non-blocking)

- Exact SQLite vs key-value for meta is an implementation detail; behavior above is normative.
- Prefer Ukrainian copy consistent with `src/i18n/uk.ts`.
- Channel: Android default high-importance channel for sale alerts (create once).
