# grocery-cards

Personal Android (Expo) wallet for **Silpo** + **ATB** loyalty codes at the till, with on-device SQLite ready for purchase history once APIs work.

Sideload only — not for Play Store.

## v1

- Home: Silpo + ATB QR cards (fullscreen + brightness)
- Silpo: official MCP OAuth (PKCE) → loyalty card payload → optional offline-order sync
- ATB: paste loyalty code (API research in `docs/research/atb-api.md`)
- SQLite: `receipts` / `receipt_items` / `sync_state` for later “often buy ↔ promo” algorithm

## Run

```bash
npm install
npx expo start
```

Dev build / APK:

```bash
npx expo run:android
# or
npx eas build -p android --profile preview
```

## Docs

- Design: `docs/superpowers/specs/2026-12-07-grocery-cards-design.md`
- Silpo research: `docs/research/silpo-api.md`
- ATB research: `docs/research/atb-api.md`
