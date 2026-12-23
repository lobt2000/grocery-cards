# Offers price sanity + cross-brand substitute — design

**Date:** 2026-12-16  
**Status:** Approved for implementation  
**Scope:** Fix unrealistically low prices in Пропозиції (e.g. water 0.19 ₴); allow cross-brand substitutes when private-label exact match is missing (e.g. Гавайська суміш Своя Лінія ↔ інші марки в Сільпо); hybrid UI with bottom sheet.

## Decisions locked

| Topic | Choice |
|---|---|
| Approach | Category substitute + price sanity + hybrid UI |
| Missing brand UX | Auto-pick best substitute + tap → alternatives |
| Alternatives UI | A · bottom sheet |
| Brand mapping | No manual brand↔brand map; strip private label + relevance |

## Price sanity

1. `extractPriceCents` must **not** prefer `displayPrice` (often ₴/100г) — use `price` / promo fields first; `displayPrice` last fallback.
2. Reject piece-goods shelf prices `< 1 ₴`, or `< ~15%` of last paid when last price is known.
3. `bestHit` only considers hits that pass sanity.

## Substitute matching

1. When item is store-exclusive private label (or exact lookup yields 0 hits for the other store): strip exclusive brand → product-type query.
2. Search other store catalog with stripped query; accept hits without requiring same brand; still reject foreign private labels on the hit.
3. Rank: relevance → pack closeness → price (sale slightly preferred).
4. `matchBy: 'substitute'`; slot shows label «інша марка».

## UI

- Default slot shows auto-picked hit; substitute → «інша марка».
- ≥2 acceptable alternatives → slot tappable → bottom sheet; pick updates slot + savings.
- 0–1 alternatives → no sheet.
- Insane prices never appear in slot or sheet.

## Files

- `src/util/match.ts`, `src/util/storeBrands.ts`
- `src/sync/saleMatches.ts`
- `src/silpo/catalog.ts`, `src/atb/catalog.ts` (only if early exclusive gates block stripped queries — callers strip first)
- `src/screens/ProposalsScreen.tsx`
