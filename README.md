# grocery-cards

Personal Android (Expo) wallet for **Silpo** + **ATB** loyalty codes at the till, with on-device SQLite ready for purchase history once APIs work.

Sideload only — not for Play Store.

## v1

- Home: Silpo + ATB QR cards (fullscreen + brightness)
- Silpo: official MCP OAuth (PKCE) → loyalty card payload → optional offline-order sync
- ATB: paste loyalty code (API research in `docs/research/atb-api.md`)
- SQLite: `receipts` / `receipt_items` / `sync_state` for later “often buy ↔ promo” algorithm

## Run (Expo Go / dev)

```bash
npm install
npx expo start
```

Then press `a` for Android emulator/device.

## Personal APK

Requires Android SDK (or EAS):

```bash
npx expo prebuild --platform android
npx expo run:android --variant release
```

Or with EAS (cloud):

```bash
npx eas-cli build --platform android --profile preview
```

Install the APK on your phone (enable install from unknown sources).

## Docs

- Design: `docs/superpowers/specs/2026-12-07-grocery-cards-design.md`
- Silpo research: `docs/research/silpo-api.md`
- ATB research: `docs/research/atb-api.md`
