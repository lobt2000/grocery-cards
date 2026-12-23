# Pin from receipts Implementation Plan

> **For agentic workers:** Implement task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow pinning receipt line items so they always appear at the top of «Часто купую».

**Architecture:** Reuse `item_stats.pinned_at`. Add `toggleItemPinFromName` that ensures a stats row exists, then toggles pin. Receipts UI shows pin icons on expanded lines; Often-buy sort unchanged.

**Tech Stack:** Expo / React Native, expo-sqlite, existing `frequency.ts` + `ReceiptsScreen`.

## Global Constraints

- No separate favorites table
- Junk items (bags) get no pin control
- Pins survive `rebuildItemStats`
- Ukrainian copy in `uk.ts`

---

### Task 1: DB helper — ensure row + toggle pin by name

**Files:**
- Modify: `src/db/frequency.ts`

**Interfaces:**
- Produces: `toggleItemPinFromName(opts: { displayName: string; unitPriceCents?: number | null; store?: 'silpo' | 'atb' | null; productKey?: string | null }): Promise<boolean>` — returns whether pinned after toggle; `false` if junk/empty. Also `listPinnedNormNames(): Promise<Set<string>>` for receipt UI.

- [x] Implement `toggleItemPinFromName` + `listPinnedNormNames`
- [x] Keep existing `toggleItemPin(normName)` working
- [x] `npx tsc --noEmit`

### Task 2: Receipts UI + i18n

**Files:**
- Modify: `src/screens/ReceiptsScreen.tsx`
- Modify: `src/i18n/uk.ts`

- [x] Pin button on each non-junk line in expanded receipt
- [x] Load pinned set when opening receipt / after toggle
- [x] Hint under subtitle
- [x] `npx tsc --noEmit`

### Task 3: Verify on device (optional if Expo running)

- [ ] Pin rare item from чек → appears in Часто купую зверху
