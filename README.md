# grocery-cards

Personal Android (Expo) wallet for **Silpo** + **ATB** loyalty codes at the till, with on-device SQLite purchase history, sale matching and insights.

Sideload only — not for Play Store.

## Features

- **Cards**: Silpo card number as a 1D barcode (EAN-13 / CODE128, like the plastic card — the official app's QR is dynamic and is intentionally not reproduced), ATB as Data Matrix; ↻ refresh + auto-refresh; fullscreen + max brightness
- **Home-screen widget** (Android, 4×2): Silpo barcode scannable straight from the home screen + ATB tile («оновлено о …»); each half opens that store's fullscreen code (ATB re-fetched on open). Redraws whenever a code is saved/cleared and after the background task
- **Launcher shortcuts**: long-press the app icon → «Сільпо» / «АТБ» → fullscreen code (`grocerycards://fullscreen?store=silpo|atb`)
- **Silpo**: official MCP OAuth (PKCE, token refresh) → loyalty card → online/offline order sync
- **ATB**: SMS login → loyalty code + e-receipts
- **Receipts**: SQLite history (`receipts` / `receipt_items`, versioned migrations via `PRAGMA user_version`)
- **Proposals**: «Часто купую» (star / bookmark / hide), «Мої товари», cross-brand substitutes with an alternatives sheet, cached catalog prices; often-bought items matched to current sales in both stores (parsed names: type, fat %, size, brand; IDF-Jaccard + trigram ranking; ✓/✗ feedback stored in `product_links`)
- **Insights**: running-low predictions (median purchase interval), monthly spend, personal inflation, Silpo-vs-ATB basket
- **Shopping list** («Список»): running-low items + your own, tick into «У кошику», long-press «не потрібно», cached Silpo/ATB sale badges and a store filter — fully offline (`shopping_items`, migration v5)
- **Sale notifications**: local only (`expo-notifications` + `expo-background-task`), immediate + morning digest

## Structure

- `src/app/` — Expo Router routes only (thin re-exports); `_layout.tsx` files define navigators
- `src/screens/`, `src/components/`, `src/hooks/` — UI
- `src/silpo/`, `src/atb/` — store APIs; `src/sync/` — sync + sale matching; `src/db/` — SQLite
- `src/notifications/` — sale notifications (background task registered from `index.ts`)
- `tests/` — pure-logic tests (`node:test` via `tsx`)

## Run

```bash
npm install
npx expo start
npm test             # unit tests
npx tsc --noEmit     # typecheck
npx expo lint
```

Notifications and background tasks need a dev build / APK (not Expo Go).

## Personal APK (sideload)

Local (requires Android SDK; `android/` is generated, never edited by hand):

```bash
npx expo prebuild --platform android
npm run android:release        # expo run:android --variant release
```

Or in the cloud (every EAS profile builds an APK):

```bash
npx eas-cli@latest build --platform android --profile preview
```

Install the APK on the phone (allow installs from unknown sources). App icons are generated from
`scripts/generate-app-icons.mjs` (`npm run icons`).

## Docs

- Design: `docs/superpowers/specs/2026-12-07-grocery-cards-design.md`
- Sale notifications: `docs/superpowers/specs/2026-12-08-sale-notifications-design.md`
- Silpo research: `docs/research/silpo-api.md`
- ATB research: `docs/research/atb-api.md`
