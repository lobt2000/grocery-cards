# Pin from receipts → Часто купую — design

**Date:** 2026-12-17  
**Status:** Superseded by 2026-12-17-often-star-bookmark-design.md (star lives in «Мої товари», not in Чеки)  
**Scope:** Let the user mark favorite products from receipt line items so they always appear at the top of «Часто купую», even when outside the frequency top‑40.

## Decisions locked

| Topic | Choice |
|---|---|
| Goal | Manual favorites for items rarely/rarely-recently bought |
| Add from | Receipts only (expanded receipt line items) |
| Display | Same «Часто купую» list; pins float to top (existing sort) |
| Approach | **A** — reuse `item_stats.pinned_at` (no separate favorites table) |

## Problem

«Часто купую» shows at most 40 items ranked by receipt frequency + recency. Favorites bought rarely fall off the list. Pin already exists in Пропозиції, but only for rows already in that top list — no way to pin from purchase history.

## Data / API

- Keep column `item_stats.pinned_at` (ISO timestamp or null).
- Add `setItemPinnedFromReceiptItem(...)` (or extend `toggleItemPin`) in `src/db/frequency.ts`:
  1. `normalizeItemName(displayName)`; skip if `isJunkItemName`.
  2. Look up `item_stats` by `norm_name`.
  3. If missing: `INSERT` a row with `display_name`, optional `last_price_cents` / store hint from the receipt line, counts `0` (or minimal), `pinned_at = now`.
  4. If present: toggle `pinned_at` (null ↔ now), same semantics as Пропозиції pin.
- `rebuildItemStats` already preserves pins by `norm_name` — no change required for sync.
- Pin state is shared: pin/unpin in Чеки or Часто купую updates the same row.

## UI — Чеки

- In expanded receipt (`ReceiptsScreen`), each non-junk line becomes a row: name / qty / price + pin control (icon button).
- Tap pin → toggle; icon reflects pinned state immediately (optimistic or reload pin map for open receipt).
- Optional one-line hint near receipts subtitle or under expanded list: pin on a line → appears at top of Часто купую.

## UI — Часто купую

- No sort/limit change: pinned first (`compareOftenBuy`), then score, then `slice(0, 40)`.
- Existing pin button stays; stays in sync with receipt pins.
- After pinning from a receipt, opening Часто купую shows that item (may need focus reload — already via `useFocusEffect` / `loadLocal`).

## Out of scope

- Search-to-pin inside Часто купую
- Separate «Улюблені» tab or table
- Changing ranking formula or raising the 40 cap for unpinned items
- Pinning junk (bags, etc.)

## Files

- `src/db/frequency.ts` — pin-from-name / ensure row + toggle
- `src/screens/ReceiptsScreen.tsx` — pin control on line items
- `src/i18n/uk.ts` — hint / a11y labels
- Possibly `src/db/queries.ts` if receipt item type needs a helper (unlikely)

## Acceptance

1. Expand a receipt → pin a rare item not in current Часто купую top → open Пропозиції → Часто купую → item is at top, marked закріплено.
2. Unpin from either Чеки or Часто купую → other screen reflects unpinned after refresh/focus.
3. Sync receipts / rebuild stats → pin survives for the same `norm_name`.
4. Пакет / junk lines have no pin control.
