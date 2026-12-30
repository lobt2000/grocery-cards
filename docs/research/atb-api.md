# ATB API research

**Updated:** 2026-12-08  
**Status:** Documented from official oferta + community `atb-api` / `atb-mcp` (unofficial). Live login/receipt spike still to run on-device.

## Verdict for grocery-cards

| Need | Feasible? | How |
|---|---|---|
| Till loyalty code | **Yes, imported** | Data Matrix from the official app, `atb-qr\|…` (see below). Imported from a screenshot; the wallet API's PIN is **not** it. |
| Purchase / e-receipt history | **Yes (unofficial)** | Auth + `POST …/getReceipts` |
| Catalog / promos | **Yes (unofficial)** | `api.zakaz.atbmarket.com` + multisearch (no auth for many reads) |

Unlike Silpo, there is **no official public MCP/OAuth guest API**. Path = reverse‑engineered mobile HTTP (same class as community `atb-api`).

## Official product facts (оферта)

- Loyalty program **«АТБільше»** requires the mobile app + phone auth.
- Till ID is a **Data Matrix** from the app, scanned before payment.
- Successful scan → cheque shows «Ідентифіковано» + encrypted client code (not PII).
- E-receipts land in the app (~10s) and are kept **~90 days** in-app.
- Source: [atbmarket.com/oferta](https://www.atbmarket.com/oferta)

## Unofficial backend map (from ArturLys/atb-api API.md)

| Role | Base |
|---|---|
| Online store | `https://api.zakaz.atbmarket.com/api/v3` |
| SMS register | `https://mobapp.atbmarket.com/register` |
| OIDC | `https://mobapp.atbmarket.com/auth` |
| Profile | `https://clientstorage.atbmarket.com/UserInfo` |
| E-receipts | `https://ereceipt.atbmarket.com/EReceipt_MP/eReceipts/1.0` |
| Barcodes / customer (suspect loyalty) | `https://customer.atbmarket.com/CustomerAPI/6/api` *(declared in `atb-api` client, **not implemented** yet)* |
| Search | `https://api.multisearch.io/?id=11280&key=…&lang=uk` |

### Store request headers (zakaz)

- `Accept: application/json` (without this, Yii may return XML)
- `testzonetoken: VF63PZSVqnKypU` (internal; can change)
- `Shop-ID: <shop.id>`
- `Authorization: Bearer <id_token>` — ATB uses the OIDC **`id_token`** (ES256), not only `access_token`

### Sale groups and dates (zakaz, no login) — verified 2026-12-24

Headers: `testzonetoken`, `Shop-ID: 1679`, `User-Agent: okhttp/4.12.0` (no `Authorization` needed).

- `GET promo/actions` — the list of sale groups (~11): «Суперціна», «−10% з програмою лояльності»
  (scan the ATB app at the till), «Ексклюзивна знижка з Карткою АТБ» (pay with the ATB Visa card),
  «Акція 7 днів» (catalog 388, non-food — the app ignores it), …
- `GET promo/actions/{id}?limit=1000` — one group with all its products. **`limit` works, `page` is
  ignored.** Has `endDate` as `DD.MM.YYYY 00:00:00` and an HTML `description` with the period
  («з 24.12.2026 по 30.12.2026», «з 23 до 29 грудня 2026 року включно»). `endDate` is usually the
  last day (29.12 for «з 23 до 29 грудня»), but not always: «Pepsi» had `endDate` 27.12 for «з 25.12
  по 26.12», and «з Карткою АТБ» kept an old period (02.12–08.12) in its description. Many groups
  have no dates in the description. The app uses the description's period unless it is unparsable
  or already over, then treats `endDate` as the last day (at worst one extra day shown).
- Product rows: `productCode`, `cardPrice` (price with the ATB card), `isOnlineOnly`, `discountText`,
  `actionLabelList`. `GET product/{productCode}` also works.
- Multisearch `offer_type` is always `["mobile"]` — not a sale signal.
- App: index of product code → tags cached 6 h (stale fallback ≤ 7 days) in `kv_cache` by
  `src/sync/saleMatches/promoSources.ts`.

### Cloudflare note

Desktop Python often needs `curl_cffi` TLS impersonation. **On-device Expo/fetch** may behave differently (real device TLS). Expect 403s until headers/UA are tuned.

## Auth: 5-step OIDC PKCE + SMS OTP

`client_id=third_mobile`, scope `openid phone`.

1. `POST https://mobapp.atbmarket.com/register/login`  
   - Basic auth (community client embeds a known basic credential)  
   - Body: `{ "phoneNumber": "+380…" }` → `{ token }` (smsToken)
2. `GET https://mobapp.atbmarket.com/auth/auth` + PKCE `code_challenge` → interaction `uid`
3. `POST …/third_mobile/interaction/{uid}/login` form: `token` + `otp`
4. Follow `returnTo` → authorization `code`
5. `POST …/auth/token` (`authorization_code` + `code_verifier`) → `access_token`, `id_token`, `refresh_token`

Community CLI: `atb login --phone +380…` → session in `~/.config/atb/session.json`.

## Purchase history (e-receipts)

```http
POST https://ereceipt.atbmarket.com/EReceipt_MP/eReceipts/1.0/getReceipts
Authorization: Bearer <id_token>
Accept: application/json
Content-Type: application/json

{
  "clientId": "+380XXXXXXXXX",
  "checkSortBy": "date",
  "checkOffset": 0,
  "checkLimit": 20
}
```

Also online orders (auth): `GET /orders/active`, `GET /orders/completed` on zakaz API.

**Mapping to our SQLite:** store=`atb`, `external_id` = receipt/check id, items from receipt lines when present in response (confirm live shape during spike).

## Loyalty Data Matrix (till) — compared with the official app 2026-12-30

- The official app («Лояльність») shows a 52×52 Data Matrix with 197 characters:
  `atb-qr|<base64, 128 bytes>|<10 digits>|<6 chars>`. The digits are unix seconds ~180 days ahead of
  the moment the app was opened (assumed to be the expiry). Same code over a minute on screen.
- `GET https://wallet-prod.pc-service.ua/api/v1/Client/pin` returns something else: a 64-char hex wallet
  PIN that changes on every call. The app used to show it; tills scanned it and **rejected** it.
- App: `src/atb/tillCode.ts` (format), `src/atb/importTillCode.ts` (screenshot → code, on device).
- [ ] Confirm a till accepts the imported code, and that opening the official app later (which makes a
  new code) does not cancel it.

### Older notes

1. Oferta says the code is **app-generated Data Matrix** → likely **time-limited / signed**, not a static string.
2. `BARCODES_API_URL` exists in community client but has **no methods yet** → strong hint the till payload lives under `customer.atbmarket.com/CustomerAPI/6/api`.
3. Until that endpoint is reverse‑engineered (mitm of official app while opening loyalty screen), v1 should:
   - Keep **paste** for experiments
   - Prefer **OTP login + receipt sync** for history
   - For till: deep-link / “open ATB app” fallback if Data Matrix cannot be reproduced

## Spike checklist

- [x] Map origins, auth, receipts from community docs
- [x] Confirm till code type from oferta (Data Matrix, app-generated)
- [x] App implementation: `src/atb/auth.ts` + `src/atb/receipts.ts` + ATB setup OTP UI
- [ ] Live OTP login on device with your phone (watch for Cloudflare / redirect quirks in RN fetch)
- [ ] Capture one `getReceipts` JSON → tighten `receipt_items` field mapping
- [ ] Mitm / log official app call that returns Data Matrix payload (`CustomerAPI` likely)
- [ ] Decide: render Data Matrix in-app vs open official ATB for till only

## Risks

- Unofficial APIs + Cloudflare + rotating `testzonetoken`
- Static QR paste may **not** work at till (Data Matrix dynamic)
- Basic auth / client_id in community clients are app secrets — treat as fragile
- Read-only personal use; never auto-checkout/pay

## Recommended next build step

1. **ATB phone OTP login** in grocery-cards (mirror Silpo setup UX).  
2. **Sync e-receipts → SQLite** when login works.  
3. Parallel: capture loyalty Data Matrix API from the official app (wireless debug / proxy) for till code.

References:

- [ArturLys/atb-api](https://github.com/ArturLys/atb-api)  
- [ArturLys/atb-mcp](https://github.com/ArturLys/atb-mcp) (`API.md`)  
- [ATB оферта](https://www.atbmarket.com/oferta)
