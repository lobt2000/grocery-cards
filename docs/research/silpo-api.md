# Silpo API research

## Summary (pre-spike)

Silpo exposes an **official** guest OAuth path used by MCP (`https://mcp.silpo.ua/mcp`) and documented at [ai-factory.silpo.ua](https://ai-factory.silpo.ua/).

Relevant capabilities for this app:

| Need | Likely tool / API | Notes |
|---|---|---|
| Loyalty card number | `silpo_get_loyalty_info` | «Власний Рахунок» number → render as barcode/QR |
| In-store receipts | `silpo_get_my_offline_orders` | Items, discounts, bonuses; may need cart/timeslot context |
| Online orders | `silpo_get_my_online_orders` | Secondary for v1 sync |
| Auth | OAuth 2.1 + PKCE via `auth.silpo.ua` | Phone + OTP |

Also seen in community: `sf-ecom-api.silpo.ua`, `loyalty-platform-public-api.silpo.ua`, GraphQL at `graphql.silpo.ua`.

## Implemented in app (spike path)

- MCP OAuth discovery: `https://mcp.silpo.ua/.well-known/oauth-authorization-server`
- Dynamic client registration (`token_endpoint_auth_method: none`) + PKCE in `src/silpo/mcpAuth.ts`
- **Redirect constraint:** Silpo rejects custom schemes (`grocerycards://`, `exp://`). App registers `http://127.0.0.1/silpo-oauth` (loopback). If Custom Tabs does not return, paste the `http://127.0.0.1/...？code=` URL in Silpo setup.
- Tool calls via JSON-RPC to `https://mcp.silpo.ua/mcp` in `src/silpo/mcpClient.ts`
- Card payload: best-effort parse of `silpo_get_loyalty_info`
- Receipts: best-effort `silpo_get_my_offline_orders` → SQLite

## Spike checklist

- [x] Confirm mobile-friendly OAuth entry (MCP DCR + PKCE)
- [x] Static QR of the card number does NOT match the official app QR — the app QR is dynamic
      (rotating, can carry payment). Do not try to reproduce it. The app now renders the card
      number as a 1D barcode (EAN-13 if checksum valid, else CODE128), like the plastic card, which
      the programme rules treat as equivalent; QR kept as fallback on the fullscreen view.
      Verified 2026-12-23 from an official-app screenshot (values not recorded here):
      - The number printed above the app QR is a 13-digit card number with a valid EAN-13 check digit.
      - The app QR decodes to a **684-digit numeric string** (~280 bytes) that does **not** contain
        the card number, and the screen has a regenerate (↻) button → a signed/encrypted rotating
        token (the same screen also offers «Оплата застосунком»). Not reproducible, by design.
- [ ] Confirm a Silpo till scans the rendered barcode
- [ ] Confirm offline-orders without cart/timeslot; else document required context
- [ ] Map exact loyalty_info field names from a live response into this file
      (Status screen → diagnostics shows `loyalty: field=<name>` and a value-masked shape after each card refresh)
- [ ] Alternate: guest JWT → `loyalty-platform-public-api.silpo.ua` cheque-headers (see community notes)

## Risks

- MCP is aimed at AI clients; mobile may need the underlying HTTP APIs directly.
- Offline-orders context (cart/branch/timeslot) may be required.
- ToS: personal sideload only; act only as the logged-in guest.
