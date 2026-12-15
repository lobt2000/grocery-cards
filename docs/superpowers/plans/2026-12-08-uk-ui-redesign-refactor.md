# Ukrainian UI + dark redesign + light refactor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ukrainian UI copy, dark night-wallet theme with teal accent, and light Home/helpers refactor without changing navigation structure.

**Architecture:** Expand `theme.ts` tokens; centralize copy in `src/i18n/uk.ts`; extract `useHomeCards` for Home load/sync; wire all screens + `App.tsx` + `LoyaltyCode` to tokens/`t`; Ukrainian user-facing sync notes in `sync/receipts.ts`.

**Tech Stack:** Expo 58, React Native, React Navigation, TypeScript (no new i18n library).

## Global Constraints

- Brand on Home hero stays **Grocery Cards** (Latin); all other UI Ukrainian.
- Keep Silpo `#E85D04` and ATB `#C4A035`; global accent teal `#2DD4BF`.
- Do not change tab/stack routes or deep sync/db/API architecture.
- Verify with `npx expo lint` and `npx tsc --noEmit`.

---

### Task 1: Theme tokens + i18n dictionary + date helper + useHomeCards

**Files:**
- Modify: `src/theme.ts`
- Create: `src/i18n/uk.ts`
- Create: `src/util/formatDateUk.ts`
- Create: `src/hooks/useHomeCards.ts`

- [x] **Step 1:** Replace `src/theme.ts` with new palette + `spacing`, `radius`, `textStyles`.
- [x] **Step 2:** Add `src/i18n/uk.ts` covering tabs, home, loyalty, fullscreen, setups, status, receipts (Proposals already mostly UK — move remaining chrome if any).
- [x] **Step 3:** Add `formatDateUk(iso)` using `uk-UA`.
- [x] **Step 4:** Add `useHomeCards(navigation)` with load + refresh mirroring current Home behavior and Ukrainian messages.
- [x] **Step 5:** `npx tsc --noEmit` should still typecheck once consumers updated (or after Task 2).

### Task 2: App navigation + LoyaltyCode + Home + Fullscreen

**Files:**
- Modify: `App.tsx`, `src/components/LoyaltyCode.tsx`, `src/screens/HomeScreen.tsx`, `src/screens/FullscreenCodeScreen.tsx`

- [x] Wire nav titles/tab labels from `t`, theme colors from new tokens.
- [x] LoyaltyCode Ukrainian badges/hints via `t.loyalty`.
- [x] Home uses hook + `t.home`; brand title Grocery Cards.
- [x] Fullscreen hints Ukrainian.

### Task 3: Setup + Status + Receipts + sync notes

**Files:**
- Modify: `src/screens/SilpoSetupScreen.tsx`, `src/screens/AtbSetupScreen.tsx`, `src/screens/StatusScreen.tsx`, `src/screens/ReceiptsScreen.tsx`, `src/sync/receipts.ts`

- [x] Replace English UI strings with `t.*`.
- [x] Receipts: `formatMoneyUah` + `formatDateUk`; Ukrainian empty/filters.
- [x] `syncAllReceipts` notes Ukrainian (shown on Home/Receipts).

### Task 4: Proposals polish + verify

**Files:**
- Modify: `src/screens/ProposalsScreen.tsx` (theme tokens / any leftover EN)
- Verify: lint + tsc

- [x] Ensure styles use new theme; pull shared strings into `t.proposals` where English remains.
- [x] Run `npx expo lint` and `npx tsc --noEmit`.
