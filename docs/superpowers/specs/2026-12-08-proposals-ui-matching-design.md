# Proposals UI + sale matching — design

**Date:** 2026-12-08  
**Status:** Approved for planning  
**Scope:** Clarify Proposals tabs/cards; tighten “On sale for you” so the list is trustworthy and matches user intent.

## Problem

1. **UI** — Both Proposals tabs are hard to read: jargon (match type, product keys), unclear why an item appears, weak Silpo vs ATB story.
2. **Algorithm** — “On sale for you” over-fills. Weak fuzzy name matches against personal promos / promo catalogs / ATB actions qualify rows even when there is no real sale price, and the other shop often shows “—”.

## Goals

- **On sale:** Show often-bought items that have a **sale price in at least one shop**; for that item show the sale there and the **current price in the other shop**.
- **Often buy:** Habit/frequency list **with live Silpo/ATB prices** when available (no sale required).
- **Matching:** Balanced — prefer ID (`lagerId` / barcode / `product_key`); name only with stricter token overlap.
- **UI:** Layout A — side-by-side sale badge vs “now”, optional savings vs last paid; hide debug fields from cards.

## Non-goals (this change)

- Persisting sale-match cache / home-store pinning (listed as later work).
- Ignore lists / product families.
- Full HA-silpo-only ID pipeline (Approach 3); ID preference stays but fuzzy balanced matching remains.

## Decisions locked

| Topic | Choice |
|---|---|
| On-sale rule | Sale in any shop → show that sale + other shop’s current price |
| Match strictness | Balanced (ID first; name ≥ ~60% tokens or full-name containment) |
| Tabs | Keep two tabs; Often buy includes live prices |
| Card layout | A — SALE badge column + “now” column + optional save line |

## Data flow

```mermaid
flowchart TD
  receipts[receipts / receipt_items] --> rebuild[rebuild item_stats]
  rebuild --> items[often-buy items]
  offers[Silpo personal + promo products + ATB actions] --> match[balanced match]
  items --> match
  match --> saleGate{shop has real sale price?}
  saleGate -->|no| drop[drop from On sale]
  saleGate -->|yes| fill[catalog fill missing side]
  fill --> onSale[On sale tab]
  items --> catalogOften[catalog prices for Often buy]
  catalogOften --> oftenTab[Often buy tab]
```

## Matching rules

Implemented primarily in [`src/util/match.ts`](../../../src/util/match.ts) and [`src/sync/saleMatches.ts`](../../../src/sync/saleMatches.ts).

1. **ID** — `item.product_key` intersects offer `productKeys` → score ≥ 1000 (unchanged preference).
2. **Name (balanced)** — keep if:
   - normalized full-name containment either way, **or**
   - token overlap ratio ≥ **0.6** (tokens length ≥ 3), with at least **2** shared tokens when the item has 3+ tokens.
3. **Reject** weak single-token / low-ratio hits that currently inflate the list (`ratio < 0.4 && hit < 2` today is too loose).
4. **Sale evidence required for On sale tab** — at least one of:
   - offer/catalog `oldPriceCents > priceCents`, or
   - Silpo promotion-product row with promo pricing, or
   - catalog lookup with `onSale === true`.
5. **Personal promo / ATB action text alone** (title match, no product/sale price) does **not** put an item on On sale.
6. **Other shop fill** — if only one side is on sale, always attempt catalog lookup for the other shop’s **current** price (even when not on sale). Cross-shop column may still be “—” if lookup fails; do not invent prices.

## Ranking

- Prefer ID matches over name.
- Among sales: higher receipt_count / stronger score first.
- If both shops on sale, highlight the cheaper sale as SALE (or mark both SALE); “now” is unused only when both are sales — both columns show sale prices.

## UI — [`src/screens/ProposalsScreen.tsx`](../../../src/screens/ProposalsScreen.tsx)

### Screen chrome

- Title: Proposals (or short Ukrainian-friendly label if the rest of the app is mixed — keep existing language style).
- Subtitle: one plain sentence, e.g. “Items you buy that are on sale — compare Сільпо vs АТБ.”
- Tabs: **On sale (N)** / **Often buy (N)**.
- Button: Rebuild & scan offers.
- Status line under button: keep technical counts for debugging (`id-matches`, price fills, etc.); do not put that jargon on cards.

### On sale card (layout A)

- Item display name.
- Meta: “You buy often · last paid X ₴” (receipt count optional, short).
- Two columns:
  - Sale shop(s): label `СІЛЬПО · SALE` / `АТБ · SALE`, sale price, struck “was” when known.
  - Other shop: `АТБ · now` / `СІЛЬПО · now`, current catalog/regular price (or —).
- Optional footer: “Save ~Y ₴ at {shop} vs last paid” when `lastPriceCents` and sale price exist and sale < last paid.
- **Do not show** on cards: matchBy badge, product_key, raw offer campaign titles as the primary label (offer title may appear as small secondary text only if it differs from the item name and aids recognition).

### Often buy card

- Same name + frequency meta.
- Same two-column Silpo / ATB **now** prices when lookups succeed; no SALE emphasis unless that item is also on sale (optional subtle hint; not required for v1).
- No requirement that either side is discounted.

### Empty states

- On sale empty: “No sale matches yet. Sync receipts, then Rebuild. Need a real sale price on at least one shop.”
- Often buy empty: unchanged — sync receipts first.

## Algorithm changes in `buildSaleMatches`

1. Rebuild stats + load offers (existing).
2. Match with tightened `scoreOfferMatch`.
3. Build candidates only when sale evidence exists on Silpo and/or ATB side.
4. Catalog-fill:
   - Missing sale-side price when offer matched without price but catalog confirms sale.
   - Always probe the **other** shop for current price for On-sale rows.
   - Separately (or shared cache): probe Often-buy top items for live prices for the second tab.
5. Drop the current behavior that adds fuzzy personal-promo-only hits and catalog “probe top 15 unmatched” **unless** those probes confirm `onSale`.
6. Return structured note string for the status line; return matches for On sale; Often buy continues to use `listTopItems` plus optional price map from the same build (extend return type or a small companion structure so the UI can show live prices without a second full scan).

## Types

Extend `SaleMatch` (or add a thin view model) with:

- `silpoOnSale: boolean`
- `atbOnSale: boolean`
- `bestShop: 'silpo' | 'atb' | null` (cheaper available price for optional save line)

Often-buy live prices: either reuse `SaleMatch`-like fields on a parallel list or return `Map`/array of `{ item, silpoPriceCents, atbPriceCents, ... }` from `buildSaleMatches`.

## Testing / verification

1. Sync Receipts → Proposals → Rebuild & scan offers.
2. On sale count should drop vs today’s noisy list; remaining rows must show SALE on at least one column.
3. Other column should prefer a real catalog price when logged in / APIs work.
4. Spot-check: ID matches still appear; weak name-only false friends disappear.
5. Often buy still lists frequency; prices appear when catalog returns them.
6. Run `bunx tsc --noEmit` and `bunx expo lint` (or project equivalents) before done.

## Files to touch

| File | Change |
|---|---|
| `src/util/match.ts` | Tighten name scoring thresholds |
| `src/sync/saleMatches.ts` | Sale gate, other-shop fill, often-buy price payload, drop weak promo-only hits |
| `src/screens/ProposalsScreen.tsx` | Layout A cards, clearer copy, hide debug on cards, often-buy prices |

## Out of scope follow-ups

- Persist match cache for fast open.
- Pin home store for Silpo `branchId` / ATB multisearch `location`.
- Prefer exact `lagerId` ∩ Silpo promotions as the primary path (HA-silpo style).
- Ignore list / flavour families.
