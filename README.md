# grocery-cards

Personal Android (Expo) wallet for **Silpo** + **ATB** loyalty codes at the till, with on-device SQLite purchase history, sale matching and insights.

Sideload only — not for Play Store.

## Features

- **Cards**: one tap opens the official Silpo app on its till QR (it changes on every open and can carry a payment, so it is not copied); the card number is also shown as a barcode. ATB: the official app's Data Matrix, imported once from a screenshot, with its validity date. Fullscreen + max brightness
- **Home-screen widget** (Android, 4×2): Silpo barcode scannable straight from the home screen + ATB tile (with its validity date); each half opens that store's fullscreen code. Redraws whenever a code is saved/cleared and after the background task
- **Launcher shortcuts**: long-press the app icon → «Сільпо» / «АТБ» → fullscreen code (`grocerycards://fullscreen?store=silpo|atb`)
- **Silpo**: official MCP OAuth (PKCE, token refresh) → loyalty card → online/offline order sync
- **ATB**: SMS login → e-receipts
- **Receipts**: SQLite history (`receipts` / `receipt_items`, versioned migrations via `PRAGMA user_version`)
- **Proposals**: «Часто купую» (star / bookmark / hide), «Мої товари», cross-brand substitutes with an alternatives sheet, cached catalog prices; often-bought items matched to current sales in both stores (parsed names: type, fat %, size, brand; IDF-Jaccard + trigram ranking; ✓/✗ feedback stored in `product_links`)
- **Insights**: running-low predictions (median purchase interval), monthly spend, personal inflation, Silpo-vs-ATB basket
- **Shopping list** («Список»): running-low items + your own, tick into «У кошику», long-press hides a predicted item («не потрібно») or removes one you added, both with undo, cached Silpo/ATB sale badges and a store filter — works offline (`shopping_items`, migration v5). Typing in the add field also searches both shops' catalogs (public endpoints, needs internet); a tap adds the product with its shop and that day's price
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

Or with GitHub Actions (no EAS build needed): `.github/workflows/android.yml` builds the APK on every
push to `master`, on pull requests, and on demand (Actions → Android build → Run workflow). Download it
from the run's **Artifacts** (`grocery-cards-release`).

It signs with these repository secrets (Settings → Secrets and variables → Actions). Use the EAS keystore,
otherwise the APK will not install over the existing app. Download it with
`npx eas-cli@latest credentials -p android` → preview → credentials.json → Download; the values are in
`credentials.json`:

| Secret | Value |
|--------|-------|
| `SIGNING_KEYSTORE_BASE64` | the keystore file, base64-encoded |
| `SIGNING_KEYSTORE_PASSWORD` | `keystorePassword` |
| `SIGNING_KEY_ALIAS` | `keyAlias` |
| `SIGNING_KEY_PASSWORD` | `keyPassword` |

Install the APK on the phone (allow installs from unknown sources). App icons are generated from
`scripts/generate-app-icons.mjs` (`npm run icons`).

## Docs

- Design: `docs/superpowers/specs/2026-12-07-grocery-cards-design.md`
- Sale notifications: `docs/superpowers/specs/2026-12-08-sale-notifications-design.md`
- Silpo research: `docs/research/silpo-api.md`
- ATB research: `docs/research/atb-api.md`
