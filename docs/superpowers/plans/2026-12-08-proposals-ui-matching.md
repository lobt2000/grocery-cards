# Proposals UI + Sale Matching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Proposals understandable (layout A cards) and shrink “On sale” to often-bought items with a real sale in one shop plus the other shop’s current price.

**Architecture:** Tighten pure matching in `match.ts`; gate and fill prices in `saleMatches.ts` (sale evidence + always catalog-fill the non-sale side; return often-buy live prices); restyle `ProposalsScreen.tsx` to layout A without debug badges on cards.

**Tech Stack:** Expo ~58 / React Native, TypeScript, existing Silpo/ATB catalog helpers. No new dependencies. Verify with `npx tsc --noEmit` and `npx expo lint`.

**Spec:** `docs/superpowers/specs/2026-12-08-proposals-ui-matching-design.md`

## Global Constraints

- On sale row requires real sale evidence on at least one shop; other shop shows current price (catalog fill).
- Balanced name match: ID first; name needs containment or ≥0.6 token ratio (stricter than today).
- Personal promo / ATB action text alone without sale price does not qualify On sale.
- UI layout A; hide matchBy / product_key on cards; keep status line under Rebuild.
- Do not commit unless the user explicitly asks.
- Follow Expo AGENTS.md: prefer `npx expo` tooling; do not invent native dirs.

## File map

| File | Responsibility |
|---|---|
| `src/util/match.ts` | Product keys, price parse, `scoreOfferMatch` thresholds, helpers for sale evidence if pure |
| `src/sync/saleMatches.ts` | Orchestrate rebuild → match → sale gate → catalog fill → often-buy prices |
| `src/screens/ProposalsScreen.tsx` | Tabs, layout A cards, often-buy with live prices |

---

### Task 1: Tighten `scoreOfferMatch`

**Files:**
- Modify: `src/util/match.ts`
- Optionally add pure helpers in same file: `hasSalePrice(price, old)`, export for reuse

**Interfaces:**
- Consumes: `normalizeItemName` from `../db/frequency`
- Produces: `scoreOfferMatch(...)` with balanced thresholds; keep ID path `>= 1000`

- [ ] **Step 1: Replace name-scoring branch in `scoreOfferMatch`**

Keep the ID block unchanged. Replace the name logic with:

```typescript
  const offerNorm = normalizeItemName(offer.title);
  if (!offerNorm) return 0;
  if (offerNorm.includes(item.norm_name) || item.norm_name.includes(offerNorm)) {
    return 100 + item.receipt_count;
  }

  const itemTok = tokens(item.display_name);
  const offerTok = new Set(tokens(offer.title));
  if (!itemTok.length || !offerTok.size) return 0;
  let hit = 0;
  for (const t of itemTok) {
    if (offerTok.has(t)) hit += 1;
  }
  if (hit === 0) return 0;
  const ratio = hit / itemTok.length;
  // Balanced: require strong overlap; reject weak single-token friends
  if (ratio < 0.6) return 0;
  if (itemTok.length >= 3 && hit < 2) return 0;
  return Math.round(ratio * 50) + item.receipt_count + hit * 5;
```

Also add and export:

```typescript
export function hasSalePrice(
  priceCents: number | null | undefined,
  oldPriceCents: number | null | undefined,
): boolean {
  return (
    priceCents != null &&
    oldPriceCents != null &&
    oldPriceCents > priceCents
  );
}
```

- [ ] **Step 2: Sanity-check scoring mentally / quick node snippet**

Cases that must score `0`: single shared token when item has 3+ tokens; ratio 0.33.  
Cases that must score `> 0`: full containment; 2/3 tokens; ID key hit → `>= 1000`.

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`  
Expected: clean (or only pre-existing unrelated errors).

---

### Task 2: Sale gate + other-shop fill + often-buy prices in `buildSaleMatches`

**Files:**
- Modify: `src/sync/saleMatches.ts`

**Interfaces:**
- Consumes: `scoreOfferMatch`, `hasSalePrice`, `collectProductKeys`, `extractPriceCents`; `lookupSilpoPrice`, `lookupAtbPrice`; `listItemStats` / `rebuildItemStats`
- Produces:

```typescript
export type SaleMatch = {
  itemName: string;
  productKey: string | null;
  buyCount: number;
  receiptCount: number;
  lastPriceCents: number | null;
  matchBy: 'id' | 'name' | 'catalog';
  silpoOffer: string | null;
  atbOffer: string | null;
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOldPriceCents: number | null;
  atbOldPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
  bestShop: 'silpo' | 'atb' | null;
  score: number;
};

export type OftenBuyPrice = {
  normName: string;
  silpoPriceCents: number | null;
  atbPriceCents: number | null;
  silpoOldPriceCents: number | null;
  atbOldPriceCents: number | null;
  silpoOnSale: boolean;
  atbOnSale: boolean;
};

export async function buildSaleMatches(): Promise<{
  matches: SaleMatch[];
  oftenBuyPrices: OftenBuyPrice[];
  statsCount: number;
  offerCount: number;
  note: string;
}>;
```

- [ ] **Step 1: After best Silpo/ATB offer pick per item, gate on sale evidence**

Only push to `candidates` when at least one side has sale evidence:

```typescript
function offerLooksOnSale(o: Offer | null | undefined): boolean {
  if (!o) return false;
  return hasSalePrice(o.priceCents, o.oldPriceCents);
}
```

For Silpo promotion products, `oldPriceCents` is already set when discounted — those pass.  
For personal promos / ATB actions with `oldPriceCents: null` and no reliable sale price: **do not** treat title-only matches as On sale unless a later catalog hit sets `onSale`.

Flow change vs today:

1. Match offers → provisional bestSilpo / bestAtb (same loop).
2. Catalog probe for: (a) candidates missing prices, (b) **every** provisional match’s other shop, (c) top often-buy items for Often buy tab (e.g. top 40, limit ~20 lookups per shop).
3. After catalog maps exist, decide On sale membership:

```typescript
const silpoSale =
  offerLooksOnSale(bestSilpo?.offer) ||
  Boolean(silpoCatalog?.onSale);
const atbSale =
  offerLooksOnSale(bestAtb?.offer) ||
  Boolean(atbCatalog?.onSale);
if (!silpoSale && !atbSale) {
  // not an On-sale row; still record oftenBuyPrices
  continue;
}
```

4. **Remove** adding catalog probe rows that are not `onSale`, and **remove** keeping name matches that only hit personal promo titles without sale/catalog confirmation.

5. When building `SaleMatch`:
   - Set prices from offer then catalog fill (existing).
   - `silpoOnSale` / `atbOnSale` from sale evidence on that side’s final prices or catalog flag.
   - `bestShop`: cheaper of available current prices (`silpoPriceCents` / `atbPriceCents`); null if neither.

6. Build `oftenBuyPrices` for items in `listItemStats` / top list covered by catalog maps (and any match prices), keyed by `norm_name`.

7. Status `note` still includes id-matches and price counts; add `on-sale N`.

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`

---

### Task 3: ProposalsScreen layout A + often-buy prices

**Files:**
- Modify: `src/screens/ProposalsScreen.tsx`

**Interfaces:**
- Consumes: `buildSaleMatches`, `formatSalePrice`, `SaleMatch`, `OftenBuyPrice`, `listTopItems`

- [ ] **Step 1: Wire often-buy prices from `buildSaleMatches`**

```typescript
const [matches, setMatches] = useState<SaleMatch[]>([]);
const [top, setTop] = useState<ItemStat[]>([]);
const [oftenPrices, setOftenPrices] = useState<Map<string, OftenBuyPrice>>(new Map());

// in load():
const result = await buildSaleMatches();
setMatches(result.matches);
setTop(await listTopItems(40));
setOftenPrices(new Map(result.oftenBuyPrices.map((p) => [p.normName, p])));
```

- [ ] **Step 2: Copy + tabs**

- Subtitle: `Items you buy that are on sale — compare Сільпо vs АТБ.`
- Tabs: `On sale (${matches.length})` / `Often buy (${top.length})`
- Empty on sale: `No sale matches yet. Sync receipts, then Rebuild. Need a real sale price on at least one shop.`

- [ ] **Step 3: On sale card (layout A)**

For each match:

- Title: `m.itemName` (no matchBy badge, no product key).
- Meta: `You buy often · last paid {money(m.lastPriceCents)}` (include receipt count only if short: optional `{m.receiptCount} receipts · `).
- Two `priceBox` columns:
  - If `m.silpoOnSale`: label `СІЛЬПО · SALE`, price via `formatSalePrice(m.silpoPriceCents, m.silpoOldPriceCents)`, emphasize border `colors.silpo`.
  - Else: label `СІЛЬПО · now`, `formatSalePrice(m.silpoPriceCents)`, muted box.
  - Same for ATB with `colors.atb`.
- Save line when last paid and a sale price exist and sale &lt; last paid:

```typescript
function saveLine(m: SaleMatch): string | null {
  const last = m.lastPriceCents;
  if (last == null) return null;
  const candidates: Array<{ shop: string; price: number }> = [];
  if (m.silpoOnSale && m.silpoPriceCents != null) {
    candidates.push({ shop: 'Сільпо', price: m.silpoPriceCents });
  }
  if (m.atbOnSale && m.atbPriceCents != null) {
    candidates.push({ shop: 'АТБ', price: m.atbPriceCents });
  }
  const best = candidates.filter((c) => c.price < last).sort((a, b) => a.price - b.price)[0];
  if (!best) return null;
  const save = ((last - best.price) / 100).toFixed(0);
  return `Save ~${save} ₴ at ${best.shop} vs last paid`;
}
```

- [ ] **Step 4: Often buy cards with live prices**

Reuse two-column price row; labels always `СІЛЬПО · now` / `АТБ · now` unless that side’s `OftenBuyPrice.*OnSale` then show SALE. Lookup via `oftenPrices.get(it.norm_name)`.

- [ ] **Step 5: Lint + typecheck**

Run: `npx tsc --noEmit`  
Run: `npx expo lint`  
Expected: no new errors in touched files.

- [ ] **Step 6: Manual verify (device / Expo)**

1. Sync Receipts → Proposals → Rebuild & scan offers.  
2. On sale count lower than before; every row has SALE on ≥1 column.  
3. Other column prefers a real price when APIs work.  
4. Often buy still lists habits; prices appear when catalog returns them.

---

## Spec coverage checklist

| Spec requirement | Task |
|---|---|
| Balanced name thresholds | Task 1 |
| Sale evidence gate | Task 2 |
| Other-shop catalog fill | Task 2 |
| Drop weak promo-only / non-sale catalog probes | Task 2 |
| Often-buy live prices payload | Task 2 + 3 |
| Layout A cards, hide debug | Task 3 |
| Clearer copy / empty state | Task 3 |
| tsc + lint | Tasks 1–3 |

## Self-review notes

- No placeholders left; types aligned across Task 2 → 3.
- Commits omitted from steps (user rule: commit only when asked).
- No new test runner (project has none); verification is tsc/lint + manual Rebuild flow.
