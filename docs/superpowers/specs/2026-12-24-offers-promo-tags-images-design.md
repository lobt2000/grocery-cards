# Пропозиції: saved sales, pictures, promo tags & dates, friendlier cards — design

Status: approved 2026-12-24.

## Why

On «Пропозиції» the user wants to trust, at a glance and in the store, that a sale shown is one they
can actually get there: which store, which sale group (online-only, with the app, with the ATB card),
and until when. Today the screen is empty after every app start, most products have no picture, some
products the store sells on sale show «немає збігу», and the cards are large and noisy.

## Findings (root causes)

1. **«Акції (0)» after reopening.** `useProposals` keeps sale matches only in React state; nothing
   loads them on start: only «Оновити» / pull-to-refresh runs `buildSaleMatches`. The background
   notify task builds matches too but throws them away.
2. **No pictures in «Мої».** A «Мої» row takes its picture from `oftenPrices`, which only covers the
   ~40 «Часто купую» items. Every other item is never looked up.
3. **«немає збігу» for products the store has on sale.** ATB cuts long names on receipts
   («Шоколад 110 г Millennium Gold Молочний з цілими»). `parseProductName` already detects the cut
   (`truncatedTail`), but `incompatibility` in `productRelevance.ts` rejects the hit
   «…з цілими лісовими горіхами» with `flavor-mismatch` (the hit has flavor `nut`, the cut query has
   none). Verified live: ATB search returns that exact product, on sale 63,90 / 98,40, and it is
   rejected. (Some misses are real: «Feels good ProbioActive» isn't sold now.) Cached misses live 24 h,
   so a fix must also clear `often_buy_cache`.
4. **Picture in «Мої» but not in «Часто».** «Мої» uses any variant's picture; «Часто» shows the
   picture of each store's matched product only. Resolved by one item picture shown in every tab.
5. **Sale groups and dates are public (no login).** Verified 2026-12-24:
   - Silpo list rows (`sf-ecom-api …/products?search=`) carry `promotions: [{ id, type }]`. The product
     detail `GET {ECOM_API}/branches/{branch}/products/{externalProductId}` adds
     `promotionsDetails: [{ id, name, description, startAt, stopAt }]` (only `type: 'promo'` entries).
     Dates are per product (two «Тільки Онлайн» products had 17.12–30.12 and 24.12–31.12).
     `stopAt` is the exclusive midnight: «Цінотижики» Thu 24.12 → `stopAt` 31.12T00:00, last day Wed 30.12.
     `specialPrices` carry `{ type: 'from', count, price }` («Гуртом дешевше») and
     `{ type: 'every', count, price }` («Купуй та заощаджуй»).
   - ATB zakaz (`api.zakaz.atbmarket.com/api/v3`, the public headers `catalog.ts` already uses):
     `GET promo/actions` lists ~11 sale groups; `GET promo/actions/{id}?limit=1000` returns all of a
     group's products (the `page` param is ignored; `limit` works; «Суперціна» = 861 products,
     ≈75 KB gzipped) plus `endDate` («06.01.2027 00:00:00») and an HTML `description` that often states
     the period («з 25.12.2026 по 26.12.2026», «з 23 до 29 грудня 2026», «З 01.12.2026 до 12.01.2027»).
     `endDate` is inclusive for some groups and the day after for others; one group's description
     period was stale (02.12–08.12 with `endDate` 30.12).
     Product rows have `productCode`, `cardPrice` (price with the ATB Visa card, else 0),
     `isOnlineOnly`, `discountText`, `actionLabelList`. `GET product/{productCode}` returns one row.
   - ATB multisearch rows have none of this (`offer_type` is always `["mobile"]`).
   - ATB «Акція 7 днів» (catalog 388) is entirely non-food: ignored.

## Goals

- «Акції» shows the last known sales immediately on open and refreshes itself when stale.
- Every product card in all three tabs has a picture when either store's catalog has one.
- Each on-sale store price shows its sale group as a tag, where it applies, and its dates.
- A «У магазині» filter hides sales that only work online.
- Cards are compact and readable; no debug text; correct Ukrainian plurals.
- Cut-off ATB receipt names match their catalog products.

## Non-goals

- No change to how matches are scored/ranked beyond the truncated-name flavor rule.
- No promo tags in notifications or the widget.
- No new dependencies, no native changes.
- No crawling of ATB «Акція 7 днів».

## Anti-goals

- Hundreds of catalog requests on every open (ATB multisearch rate-limits with long blocks).
- Replacing a good saved list with an empty one because a store failed.
- A tag that says a sale applies in the store when it is online-only.

## Approaches

**Saving the sale list.**
(a) *Picked:* one SQLite row with the matches JSON, written by every `buildSaleMatches` run (screen and
background). Same DB as the rest, survives restarts, the background run keeps it fresh.
(b) AsyncStorage: Android's per-entry size limit is a risk for ~100–200 KB JSON.
(c) Auto-scan on every open without saving: 10–30 s of empty screen each time.

**Promo dates.**
(a) *Picked:* Silpo product detail only for the product shown in a store row that is on sale and has a
promo id, cached per product; ATB group index from `promo/actions`, cached. A few dozen requests at
most, mostly cached.
(b) Labels from list data only, no dates: doesn't meet the request.
(c) Detail for every catalog variant: 200+ requests per refresh.

**Pictures for «Мої».**
(a) *Picked:* look up pictures lazily for rows as they scroll into view, save each result per item
(picture or «none») so an item is looked up once.
(b) Look up all items on every refresh: hundreds of requests, ATB throttled to one per 400 ms.
(c) Only reuse already-known pictures: doesn't fix «Мої».

## Design

### 1. Saved sale list

- A migration adds a generic `kv_cache (key TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT
  NOT NULL)`; the sale list is the row `sale_matches` (`updated_at` = built time). The ATB promo index
  and Silpo promo details use the same table (keys `atb_promo_index`, `silpo_promo:<id>`).
  *(Planning call: one cache table instead of one per cache.)*
- `buildSaleMatches` saves its matches at the end only when the run was complete: `failedStores` is
  empty (no logged-in store's offer fetch failed). A partial run is shown on screen (as today) but not
  saved, so the saved list is never replaced by one missing a store. No store logged in = complete
  (an empty list is saved). Catalog outages are not tracked as failures: probe already falls back to
  cached hits up to 7 days old. Save errors are swallowed (it's a cache). *(Builder-check call: no
  per-store merging of old and new rows.)*
- A partial scan shows «Не вдалося оновити АТБ — акції АТБ можуть бути неповні» (store name per
  failed store).
- Expired sales: a store side whose dated tags have all ended (every tag with an `endDate` is before
  today, and it has at least one) counts as not on sale; a card with no on-sale side left is hidden.
  Applies to saved and fresh lists alike (pure function next to `visibleSales`), so counts, filters,
  savings and «найдешевше» see the same rows. Tags keep their dates after being hidden from view.
  *(Builder-check call.)*
- `useProposals` on first focus with no matches in memory: load the saved row, show it, and set the
  status «Оновлено HH:MM» (or «вчора HH:MM» / date). If there is no row or `built_at` is older than
  6 h, start `scanOffers` in the background; the list stays visible meanwhile.
- The notification-tap path no longer forces a scan when a saved list exists (the background run that
  sent the notification saved that list).
- Picks (session variant choices) still reset on each scan.

### 2. Truncated receipt names

- In `incompatibility`, when `q.truncatedTail` is set: skip the `flavored` check, and replace
  `sameList(q.flavors, h.flavors)` with "every query flavor is in the hit's flavors".
- A migration runs `DELETE FROM often_buy_cache;` so 24 h cached misses don't hide the fix.
- Test: the Millennium Gold pair is compatible; an untruncated name with a different flavor still
  isn't.

### 3. Item pictures

- A migration adds `item_images (norm_name TEXT PRIMARY KEY, image_url TEXT, checked_at TEXT NOT NULL)`;
  `image_url` NULL = looked up, nothing found.
- Written from: catalog probe results (best hit with a picture, per item), sale match sides, and the
  lazy filler. Existing pictures are not overwritten by NULL.
- Item picture for a card = `item_images` row, else the first variant picture from loaded prices (today's
  «Мої» rule). Used as the card thumbnail in «Акції», «Часто» and «Мої».
- Lazy filler (in «Мої»): `onViewableItemsChanged` queues visible items with no row, or a NULL row
  older than 7 days. One queue, deduped, small batches: Silpo first (barcode, then name, via
  `lookupSilpoVariantsBatch`, 4 parallel), ATB (`lookupAtbVariants`) only for items Silpo didn't
  resolve. Rank with `rankHits` (no links) and take the first ranked hit with a picture. Rows update as
  results arrive. Paused when the tab or screen loses focus.

### 4. Promo tags and dates

Type, in `saleMatches/types.ts`:

```ts
export type PromoWhere = 'online' | 'app' | 'card' | 'store';
export type PromoTag = {
  key: string;              // 'silpo:only_online', 'atb:547', 'atb:card', 'atb:online'
  label: string;            // shown text
  where: PromoWhere | null; // null = unknown
  startDate: string | null; // 'YYYY-MM-DD', first day
  endDate: string | null;   // 'YYYY-MM-DD', last day (inclusive)
  note: string | null;      // «від 2 шт — 33,90 ₴», «3-тя — 0,19 ₴», «з карткою 15,50 ₴»
};
```

Carried on `CatalogHit`/`CatalogVariant` as `productId?: string | null` (Silpo `externalProductId`,
ATB `productCode`) and `promos?: PromoTag[]`; on `SaleMatch` as `silpoPromos`, `atbPromos`,
`silpoProductId`, `atbProductId`; on `Slot` as `promos`. `withVariant` (picker) carries them over.
`mergeSide` takes them from the catalog hit when the hit is the same product; from the offer
otherwise (Silpo MCP promotion rows go through the same `mapProduct`).

**Silpo, from list data (at mapping time, no extra request).** Only `type: 'promo'` ids:

| id | label | where | note |
|---|---|---|---|
| only_online | Тільки онлайн | online | |
| melkoopt | Гуртом дешевше | online | specialPrices `from`: «від N шт — X ₴» |
| kupuy_ta_zaoshadjuy | Купуй та заощаджуй | online | specialPrices `every`: «N-та — X ₴» |
| cinodidjiky | Цінодіджики | app | |
| cinotyzhyky | Цінотижики | store | |
| znyzhkonyk | Знижконик | store | |
| katalog-tarilka | Каталог «Тарілка» | store | |
| additional | Додаткові пропозиції | null | |
| other promo id | detail `name`, once fetched; hidden until then | null | |

**Silpo, dates.** For each store row shown on screen whose product is on sale and has ≥ 1 promo id:
fetch the product detail (concurrency 4), map `promotionsDetails` to tags: label from the table, else
`name`; `startDate` = date part of `startAt`; `endDate` = date part of `stopAt` minus one day when its
time is 00:00. Cache per product id for 12 h, or until the earliest `endDate` has passed. A failed
fetch leaves the list-data tags without dates.

**ATB.** An index `productCode → PromoTag[]` built from `promo/actions` + each group's
`promo/actions/{id}?limit=1000`, cached 6 h (memory + the `kv_cache` row `atb_promo_index`).
Group → tag:
- title contains «картк» → `where: 'card'`, label «З карткою АТБ»;
- title contains «лояльн» or «додат» → `where: 'app'`, label «−10% з додатком АТБ» (percent taken from
  the title);
- otherwise `where: 'store'`, label = title without trailing «!».
Dates: parse the description period (both formats above); use it if its end is today or later, else
`endDate` = date of the group's `endDate`, `startDate` null.
Per product: `cardPrice > 0` → card tag with note «з карткою X ₴» (deduped with the card group);
`isOnlineOnly` → «Тільки онлайн» (`online`). The zakaz fallback search (`toHit`) sets these two from
its own rows directly.

Tags are display-only: they never change prices or what counts as on sale. *(Builder-check calls:)*
- «Гуртом дешевше» keeps today's price mapping (the bulk price is the headline, single-unit price
  struck through); the chip «Гуртом дешевше · від N шт» sits right under that price so the condition
  is visible. It is online-only, so «У магазині» hides it.
- An ATB product whose only discount is a card price (shelf price not reduced) is not added to
  «Акції»; when it appears in a store row anyway (e.g. «Часто»), it shows the card chip with its price.
  The «−10% з додатком» group's products already carry an old price, so they are sales today.

**Where enrichment runs.** List-data tags are set when hits are mapped (so they are cached with hits).
Dates and ATB group tags are attached in `useProposals` after any matches/prices are set (saved,
scanned or priced) by a pure `attachPromos(rows, silpoDetails, atbIndex)` after loading those two
cached sources. Not in the background notify task.

### 5. Cards and screen

Card (same layout in «Акції» and «Часто»; store rows stacked, fixed order Сільпо then АТБ):

```
[56px picture] Шоколад 110 г Millennium Gold…            🔔 / 🔖 ⊖
               3 покупки · востаннє 55,90 ₴
 СІЛЬПО [32px] 59,99 ₴  99,00  −39%                    обрати ▾
               [🌐 Тільки онлайн] 24.12–30.12 · ще 6 днів
 АТБ    [32px] 63,90 ₴  98,40  −35%    найдешевше
               [Суперціна] до 06.01
 Економія ~16 ₴ в АТБ
```

- Store row: small picture of that store's matched product (tap opens the picker when there's a
  choice), price, struck-through old price, discount badge, «/ кг» for weight items, the matched
  product name in one muted line when it differs (and «інша марка» for substitutes), tag chips, date
  text, then the existing ✓/✗ match actions.
- A store with no match is one muted line: «АТБ · немає збігу» (or the existing unavailable reason /
  «шукаю…»).
- Chips: online = warn color + globe icon «Онлайн»/label; app = phone icon; card = card icon; store =
  neutral with the group name. One line each, ellipsized.
- Dates: «24.12–30.12», or «до 06.01» without a start; then «останній день» / «ще 1 день» /
  «ще N днів». Ended tags are not shown.
- Savings line notes online-only: «Економія ~16 ₴ у Сільпо (лише онлайн)».
- «Найдешевше» marker on the cheaper on-sale store row (`bestShop`).
- Meta: «N покупка/покупки/покупок · востаннє X ₴»; no «к-сть≈». Same in «Мої».
- «Торкніться назви, щоб скопіювати» shown once under the tabs, not on every card.

Header:
- Tabs as now.
- «Акції»/«Часто»: a status row «Оновлено 10:22 · 12 акцій» with a refresh icon button (spinner while
  busy) replacing the big «Оновити й шукати акції» button; pull-to-refresh stays.
- Errors become a plain line («Не вдалося оновити АТБ — показую попередні дані»); the debug note
  (`result.note`) is no longer shown.
- «Акції» filter chips: «Усі» · «Сільпо» · «АТБ» (single choice: card has an on-sale row in that
  store) and a «У магазині» toggle (card has an on-sale row without an online-only tag).
- The notification settings box collapses to one row «Сповіщення» with a summary, expanded on tap.
- The alternatives sheet shows the same chips per variant.

## Constraints

- Expo SDK 58, React Native 0.88; check versioned docs before touching Expo APIs.
- Ukrainian UI copy. Pure logic stays outside React and is tested with `tsx --test`.
- `npx tsc --noEmit`, `npx expo lint`, `npm test` pass.
- Record the new public endpoints in `docs/research/silpo-api.md` and `docs/research/atb-api.md`.

## Left to the builder

Component split and file layout, exact styles, cache TTL tuning within the ranges above, batch sizes,
where the ATB index is stored (new table vs. a generic key/value table), and whether chips use emoji
or Ionicons (`@expo/vector-icons` is already a dependency).
