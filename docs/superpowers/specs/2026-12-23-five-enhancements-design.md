# Five enhancements — design

Status: approved 2026-12-23. Built in this order, one branch each, merged + pushed after each.

## 1. Offline / saved-code badge
- Store a last-refresh timestamp for both card codes (ATB already has `atb_card_updated_at`; add `silpo_card_updated_at`, stamped by `setSilpoCardPayload`).
- When a code refresh fails (network), the Home card shows an orange line «Без звʼязку · код збережено о HH:MM» (day/«вчора» like the widget); the code stays visible. Fullscreen shows the same line.
- Cleared on the next successful refresh.

## 2. Likely card first
- Home orders the two cards by a score from receipts in the last 90 days: weight = (same weekday ? 2 : 1) × (|hour − now| ≤ 2 ? 2 : 1) — wrapping around midnight.
- Swap only if the other store scores ≥ 1.5× the default-first store; no receipts / tie → current order (Silpo first). No location. Widget unchanged.

## 3. Monthly summary notification
- On the first background/foreground notify cycle on or after the 1st, once per month: «Грудень: 8 450 ₴ · 23 чеки · +6 % до листопада · найбільше: молоко, кава, сир».
- Receipts have no discounts/categories, so no "saved on sales"/categories (deviation, agreed).
- Toggle «Підсумок місяця» in the notification settings box (Proposals), default on. Needs notification permission.

## 4. Price alert on one product
- Bell on Proposals sale cards → «Сповістити, коли ціна ≤ ___ ₴».
- Each notify cycle: if Silpo or ATB price of that item ≤ threshold → one notification «Назва: 289 ₴ в АТБ (ваш поріг 300 ₴)»; re-armed when the price rises above.
- Only items Proposals tracks (often-bought, starred, bookmarked).

## 5. Backup & restore
- «Резервна копія» on Cards (Home): export = JSON of receipts + items, item_flags, product_links, shopping_items, price alerts, notification settings → share sheet. Login tokens never exported.
- Import (document picker) merges: INSERT OR IGNORE; existing receipts skipped by (store, external_id); never deletes.
- New modules: expo-file-system, expo-sharing, expo-document-picker (new APK needed anyway).

## Global
- Ukrainian copy; tests for logic; tsc + lint + tests per feature; one fresh whole-set review at the end.
