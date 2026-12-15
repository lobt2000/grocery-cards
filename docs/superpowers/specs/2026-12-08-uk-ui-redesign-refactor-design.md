# Ukrainian UI + dark redesign + light refactor — design

**Date:** 2026-12-08  
**Status:** Approved for planning  
**Scope:** Full Ukrainian UI copy; visual redesign (colors/tokens) without changing screen structure; light screen-logic cleanup.

## Problem

1. **Language** — Visible UI is mostly English; the product is for Ukrainian grocery checkout (Silpo / ATB).
2. **Look** — Current palette is a dark olive/green night theme; user wants a full visual refresh.
3. **Code** — Theme/strings/styles are scattered; Home refresh/load logic and small helpers (e.g. money formatting) are duplicated across screens.

## Goals

- All user-visible strings in **Ukrainian**, except the product brand **Grocery Cards** (Latin).
- **Dark “night wallet”** look: new neutrals + teal global accent; keep Silpo orange and ATB gold on store cards.
- Same navigation and screen layouts; refresh palette, typography tokens, spacing, and card chrome.
- Centralize copy in `src/i18n/uk.ts`; expand `src/theme.ts` with spacing/radius/text styles.
- Light refactor: Home load/sync hook; dedupe money/date helpers (`uk-UA`); share repeated list/card styles only where duplicated ≥2 screens.
- Lint + `tsc --noEmit` clean after changes.

## Non-goals

- Changing tab/stack structure, routes, or checkout flows.
- Full i18n framework / multi-language runtime.
- Deep refactor of sync, SQLite, Silpo MCP, or ATB auth/API.
- Light/cream marketing aesthetic; purple/indigo AI-default themes.
- Renaming the app brand away from Grocery Cards.

## Decisions locked

| Topic | Choice |
|---|---|
| Visual direction | B — dark night wallet |
| Accents | A — Silpo/ATB brand colors + new global teal accent |
| App title in UI | C — keep **Grocery Cards**; rest Ukrainian |
| Redesign depth | A — visual layer only (palette, type, spacing, cards, tabs) |
| Refactor depth | B — UI + light screen logic cleanup |
| Implementation approach | 1 — central theme + `uk.ts` dictionary (no i18n library) |

## Design system

### Colors (`src/theme.ts`)

| Token | Value | Role |
|---|---|---|
| `bg` | `#0B0F14` | App background |
| `surface` | `#151B24` | Cards, tab bar, headers |
| `surfaceAlt` | `#1C2430` | Secondary panels / pressed alt |
| `text` | `#EEF2F7` | Primary text |
| `muted` | `#8B95A5` | Secondary / hints |
| `border` | `#2A3340` | Dividers, card edges |
| `ok` / primary | `#2DD4BF` | Global accent (tabs active, links, spinners) |
| `silpo` | `#E85D04` | Silpo card accent (unchanged) |
| `atb` | `#C4A035` | ATB card accent (unchanged) |
| `warn` | `#F0B429` | Warnings |
| `danger` | `#F07167` | Errors |

Also export `spacing` (`xs`–`xl`), `radius`, and `textStyles` (`title`, `body`, `caption`, `link`) so screens stop hardcoding one-off sizes where a token fits.

### Navigation theme

- React Navigation dark theme wired to the new tokens.
- Tab labels: **Картки** / **Чеки** / **Пропозиції**.
- Stack titles Ukrainian: Home header **Картки**; Silpo/ATB setup and Status Ukrainian. On-screen hero title on Home remains **Grocery Cards**.
- Active tab tint = teal; inactive = muted.

## Copy / i18n

- Single module `src/i18n/uk.ts` exporting a nested or flat `t` object (e.g. `t.home.subtitle`, `t.tabs.cards`).
- Screens and shared components import `t`; no English UI literals left in JSX.
- Store names: **Сільпо**, **АТБ**.
- Dates via `toLocaleString('uk-UA', …)`.
- User-visible sync/status notes that originate in UI or are mapped for display: Ukrainian. Raw API/error strings may remain technical if not product copy.

## Screens (structure unchanged)

| Screen | Visual / copy changes |
|---|---|
| Home | Brand **Grocery Cards**; Ukrainian subtitle/status/sync; teal links; LoyaltyCode chrome |
| LoyaltyCode | Ukrainian badges/hints; theme tokens; same press/long-press behavior |
| Fullscreen | Theme + any chrome strings Ukrainian |
| SilpoSetup / AtbSetup | Theme + Ukrainian labels/buttons/errors shown in UI |
| Status | Theme + Ukrainian labels |
| Receipts | Theme + Ukrainian filters/empty/meta; shared money/date helpers |
| Proposals | Theme + remaining English chrome → Ukrainian; keep existing match/card logic |

## Refactor plan (light)

1. **`useHomeCards`** (name flexible) — load Silpo/ATB payloads + login flags; pull-to-refresh: optional ATB QR refresh + `syncAllReceipts`, set Ukrainian sync message.
2. **Money/date** — Receipts uses shared `formatMoneyUah` / `uk-UA` date helper; drop local duplicate `money()` where identical.
3. **Shared UI styles** — only extract when the same card/list pattern appears in ≥2 screens; otherwise keep local `StyleSheet` using theme tokens.
4. **Do not** restructure `src/sync/*`, `src/db/*`, or store API clients in this work.

## Architecture sketch

```mermaid
flowchart LR
  theme[theme.ts tokens] --> nav[App navigation]
  theme --> screens[Screens + LoyaltyCode]
  uk[i18n/uk.ts] --> screens
  hook[useHomeCards] --> Home
  secrets[secrets / auth] --> hook
  sync[syncAllReceipts] --> hook
```

## Testing / verification

- Manual: Home cards, fullscreen QR, both setups, Status, Receipts expand, Proposals tabs — all readable Ukrainian, new colors applied.
- `npx expo lint` and `npx tsc --noEmit` pass.
- No route/param type changes required unless titles-only; keep `navigation.ts` types as-is.

## Out of scope follow-ups (optional later)

- Real multi-locale i18n.
- Layout redesign (hero QR hierarchy, nav changes).
- Deep sync/db performance work.
