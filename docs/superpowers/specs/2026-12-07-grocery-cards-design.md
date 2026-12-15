# grocery-cards Design

**Date:** 2026-12-07  
**Status:** Approved (conversation) — implementing  
**Platform:** Android Expo app, sideload-only, separate from AniTube

## Goal

Personal checkout wallet for **Silpo** + **ATB**: show loyalty codes at the till, sync purchase history into on-device SQLite when APIs work, and later power a “often buy ↔ promo / price compare” algorithm.

## Locked decisions

| Topic | Choice |
|---|---|
| Repo / name | `E:\Progects\grocery-cards` (separate from AniTube) |
| Stack | Expo (React Native) + TypeScript, Android first |
| Loyalty codes | Hybrid: Silpo via account login; ATB paste-for-now |
| v1 APK UI | QR/barcode screens + setup/status only |
| Purchase data | Research both APIs; **as soon as an API works, sync into SQLite** (no promo UI yet) |
| Later | Frequency + Silpo/ATB proposal matching + price compare on the same DB |
| Distribution | Personal sideload only |

## Architecture

```text
[Checkout UI] → SecureStore (card ids) → QR/Barcode render
[Silpo OAuth] → Silpo API → SQLite (receipts / items)
[ATB paste + later auth] → ATB API (if proven) → same SQLite
[Later algorithm] → reads SQLite only
```

- QR works offline from cached card identifiers.
- Sync runs on app open + manual refresh once credentials/APIs exist.
- Data stays on device.

## Screens (v1)

1. **Home / Cards** — Silpo + ATB; large scannable code; tap → fullscreen + raise brightness.
2. **Silpo login** — in-app OAuth (`auth.silpo.ua`); store tokens; pull loyalty card id.
3. **ATB setup** — paste loyalty/account code once.
4. **Status** — sync OK / needs login / research pending (not a full history browser).

No catalog, cart, or promo lists in v1 UI.

## Data model

**SecureStore:** Silpo tokens, Silpo card id, ATB card code.

**SQLite:**

- `stores` — `silpo` | `atb`
- `receipts` — store, external_id, bought_at, total, raw_json
- `receipt_items` — receipt_id, name, qty, unit_price, product_key
- `sync_state` — store, cursor/offset, last_ok_at, last_error

Dedupe on `(store, external_id)`.

## Research deliverables

- `docs/research/silpo-api.md` — OAuth, loyalty card field, offline receipts
- `docs/research/atb-api.md` — history/QR reachability, auth, unofficial-API risks

## Errors

- Offline: show cached codes.
- Silpo auth/sync failure: status + retry; do not wipe ATB paste.
- Invalid ATB paste: inline validation.
- Token expiry: Silpo re-auth only.

## Testing

- Unit: barcode/QR payload formatting; receipt dedupe.
- Manual: scanners accept rendered Silpo/ATB codes at till.
- Smoke: Silpo OAuth + sync with personal account after research confirms endpoints.

## Out of scope (v1 UI)

Promo matcher, price-compare screens, shopping lists, Auchan/other chains.
