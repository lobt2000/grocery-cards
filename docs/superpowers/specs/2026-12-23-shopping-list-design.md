# Shopping list from "running low" — design

Status: approved 2026-12-23 (short design)

## Intent

Turn the existing «Закінчується» predictions into a list you can tick off, with a hint when an item is on
sale at Silpo or ATB. It's a personal list on one phone and must work offline in the store.

## Goals

- **New «Список» tab** (basket icon), between Аналітика and Пропозиції.
- **Automatic items** = predictions with `runningLow` (≥ 80 % of the usual gap), most overdue first.
  Row: name, «зазвичай раз на N дн · востаннє DD.MM», sale badge per store when the cached sale snapshot
  has it: «Сільпо · акція 42.90 ₴» / «АТБ · акція …» in the store accent color.
- **Manual items**: text field «Додати товар» at the top; stays until ticked.
- **Tick** (tap row): crossed out, moves to «У кошику» at the bottom.
  - Auto item: disappears when a receipt containing it syncs (prediction is no longer running low), or
    after 2 days.
  - Manual item: deleted on the first app open after midnight following the tick.
- **«Не потрібно»** (long-press auto item): hidden until its next expected purchase.
- **Filter** «Усе / Сільпо / АТБ»: a store filter shows auto items on sale there + all manual items.
- State (manual items, ticks, snoozes) persists in SQLite; predictions + sale snapshot are already local.

## Non-goals

Sharing, quantities, categories / aisle order, editing manual items (delete = tick), notifications.

## Anti-goals

- Needing the network to show the list.
- An item you just ticked bouncing back unticked during the same trip.

## Approaches considered

1. **Compute the list on the fly from predictions + a small state table** (chosen): only user actions
   are stored; the list always reflects the newest receipts.
2. Materialize predictions into a list table on every sync — duplicates prediction state and goes stale.
3. Extend the Insights section with checkboxes — no room for manual items/filters; mixes analytics with a
   to-do list.

## Decisions (Claude's calls)

- Sale badge shows the sale price only, not "−N %": the local sale snapshot stores sale prices but not
  the old price.
- Sale snapshot rows are joined to predictions by `normalizeItemName(snapshot.name) === prediction.name`.
- "After 2 days" for a ticked auto item means: treat the tick as a purchase on that day and hide the item
  until `tick day + round(gapDays × 0.8)` (when it would be running low again). This avoids nagging for
  items bought without the loyalty card.
- «Не потрібно» hides until `today + round(gapDays)`.
- Manual items' `norm_name` = `normalizeItemName(text)`; adding one that already exists (unticked) is a no-op.
