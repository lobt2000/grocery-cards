# Пропозиції: saved sales, pictures, promo tags & dates — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** «Пропозиції» opens with the last known sales, every card has a picture, each sale price shows its sale group (online / app / card / store) with dates, and the cards are compact.

**Architecture:** Store catalogs already give promo ids/flags in list rows; those become `PromoTag`s at mapping time and travel with hits, variants and match sides. Dates come from two cached sources (Silpo product detail, ATB promo groups) attached in `useProposals` by pure functions. A generic `kv_cache` table stores the last complete sale list, the ATB promo index and Silpo promo details; an `item_images` table stores one picture per purchased item, filled from catalog results and lazily for «Мої».

**Tech Stack:** Expo SDK 58, React Native 0.88, expo-router, expo-sqlite, TypeScript, `tsx --test` (node:test), node:sqlite adapter for DB tests.

**Spec:** `docs/superpowers/specs/2026-12-24-offers-promo-tags-images-design.md`

## Global Constraints

- Ukrainian UI copy; no new dependencies; no `ios/` / `android/` edits.
- Before touching an Expo API, read `https://docs.expo.dev/versions/v58.0.0/` for it (AGENTS.md).
- Pure logic lives outside React and is tested with `npm test` (`tsx --test "tests/**/*.test.ts"`).
- Every task ends with `npx tsc --noEmit`, `npx expo lint`, `npm test` all passing.
- DB query functions take `db: SQLiteDatabase` (testable with `tests/data/sqliteAdapter.ts`); app wrappers call them via `getDb()` / `withWriteLock` like `src/db/shoppingList.ts`.
- Each new migration bumps `LATEST` in `tests/data/migrations.test.ts`.
- Dates are `'YYYY-MM-DD'` day keys; local "today" = `dayKey(new Date())`, day math = `addDays` (both `src/db/insightsMath.ts`).
- TTLs: sale list auto-refresh 6 h; ATB promo index 6 h (stale fallback ≤ 7 days); Silpo promo detail 12 h or until its earliest `endDate` passes; item picture miss retried after 7 days.
- Commits: only once the user has OK'd committing; work on branch `feature/offers-promo-tags` (create from `master` before the first commit).

## Review Focus

1. **Saved list unreadable or from an older build** (bad JSON, missing fields) → treated as "no saved list", screen still scans; never crashes. Test in Task 4.
2. **Day boundaries and clocks:** Silpo `stopAt` `…T00:00:00+00:00` is the day after the last day regardless of phone time zone; a `builtAt` in the future (clock change) counts as stale. Tests in Tasks 2 and 4.
3. **Silpo detail request fails / 404** → the row keeps its list-data tags without dates; nothing else breaks. Test in Task 5.
4. **ATB group description with a stale or unparsable period** → falls back to `endDate`. Test in Task 2.
5. **Item with no picture in either store** → stored as "none", not re-queried for 7 days, and a later miss never erases a found picture. Test in Task 6.

---

### Task 1: Cut-off receipt names match their catalog product

**Files:**
- Modify: `src/util/productRelevance.ts` (`incompatibility`), `src/db/migrations.ts`
- Test: `tests/matching/catalog.test.ts`, `tests/data/migrations.test.ts`

**Interfaces:**
- Produces: migration v6 (`DELETE FROM often_buy_cache;`); `LATEST = 6`.

- [ ] **Step 1: Write the failing tests** (in `tests/matching/catalog.test.ts`)

```ts
const CUT = 'Шоколад 110 г Millennium Gold Молочний з цілими';
const NUT = 'Шоколад 110 г Millennium Gold Молочний з цілими лісовими горіхами к/уп';

test('cut-off receipt name: the hit may carry the flavor that was cut off', () => {
  assert.equal(scoreProductRelevance(CUT, NUT, { hitBrand: 'Millennium' }).ok, true);
  assert.equal(
    catalogHitAcceptable({ queryName: CUT, hitName: NUT, hitBrand: 'Millennium', targetStore: 'atb' }),
    true,
  );
});

test('cut-off receipt name: a hit that does not continue the cut word keeps the flavor mismatch', () => {
  assert.equal(
    scoreProductRelevance(CUT, 'Шоколад 110г Millennium Gold молочний із мигдалем').reason,
    'flavor-mismatch',
  );
});

test('full receipt name: plain chocolate still does not match a nut one', () => {
  assert.equal(scoreProductRelevance('Шоколад 110 г Millennium Gold молочний', NUT).reason, 'flavor-mismatch');
});
```

In `tests/data/migrations.test.ts`: set `LATEST = 6`.

- [ ] **Step 2: Run to verify the first test fails**

Run: `npx tsx --test tests/matching/catalog.test.ts`
Expected: FAIL in «the hit may carry the flavor that was cut off» (`ok` is `false`, reason `flavor-mismatch`); the other two pass.

- [ ] **Step 3: Implement**

In `incompatibility`: let `continuesCut = q.truncatedTail != null && found(q.truncatedTail, h.stems, q.truncatedTail)`. When `continuesCut`, skip the `flavored` check and replace `sameList(q.flavors, h.flavors)` with "every `q.flavors` entry is in `h.flavors`". Otherwise unchanged.
Append migration v6 to `MIGRATIONS`: `` `DELETE FROM often_buy_cache;` `` with a comment: cached misses from before the cut-name fix.

- [ ] **Step 4: Run all tests**

Run: `npm test`
Expected: all pass (including the migration test at version 6).

- [ ] **Step 5: Commit** — `fix(match): cut-off receipt names accept the catalog product that continues them`

---

### Task 2: Promo tags — pure parsing

**Files:**
- Create: `src/sync/saleMatches/promos.ts`
- Modify: `src/sync/saleMatches/types.ts`
- Test: `tests/matching/promos.test.ts`

**Interfaces:**
- Produces (in `types.ts`):
  ```ts
  export type PromoWhere = 'online' | 'app' | 'card' | 'store';
  export type PromoTag = { key: string; label: string; where: PromoWhere | null;
    startDate: string | null; endDate: string | null; note: string | null };
  export type AtbAction = { id: number; title: string; endDate: string | null; description: string | null };
  ```
- Produces (in `promos.ts`):
  - `silpoListTags(row: Record<string, unknown>): PromoTag[]`
  - `silpoDetailTags(detail: Record<string, unknown>): PromoTag[]`
  - `parseAtbPeriod(descriptionHtml: string): { startDate: string; endDate: string } | null`
  - `atbActionTag(action: AtbAction, today: string): PromoTag`
  - `atbProductTags(row: Record<string, unknown>): PromoTag[]`
  - `mergeTags(...lists: (readonly PromoTag[] | null | undefined)[]): PromoTag[]`
  - `isTagEnded(tag: PromoTag, today: string): boolean`
  - `allDatedTagsEnded(tags: readonly PromoTag[] | null | undefined, today: string): boolean`
  - `isOnlineOnly(tags: readonly PromoTag[] | null | undefined): boolean`

- [ ] **Step 1: Write the failing tests** (`tests/matching/promos.test.ts`, import `./stubExpo` first)

Fixtures are trimmed real responses from 2026-12-24:

```ts
const silpoRow = (promotions: { id: string; type: string }[], specialPrices: unknown[] = []) =>
  ({ externalProductId: 922210, promotions, specialPrices });

test('silpo list: known promo ids become tags, set-type ids are ignored', () => {
  const tags = silpoListTags(silpoRow([
    { id: 'only_online', type: 'promo' }, { id: 'national-cashback', type: 'set' },
  ]));
  assert.deepEqual(tags, [{ key: 'silpo:only_online', label: 'Тільки онлайн', where: 'online',
    startDate: null, endDate: null, note: null }]);
});

test('silpo list: unknown promo id is hidden until the detail names it', () => {
  assert.deepEqual(silpoListTags(silpoRow([{ id: 'new-thing', type: 'promo' }])), []);
});

test('silpo list: «Гуртом дешевше» and «Купуй та заощаджуй» notes from specialPrices', () => {
  assert.equal(silpoListTags(silpoRow([{ id: 'melkoopt', type: 'promo' }],
    [{ price: 33.9, count: 2, type: 'from' }]))[0].note, 'від 2 шт — 33.90 ₴');
  assert.equal(silpoListTags(silpoRow([{ id: 'kupuy_ta_zaoshadjuy', type: 'promo' }],
    [{ price: 0.19, count: 3, type: 'every' }]))[0].note, '3-тя — 0.19 ₴');
});

test('silpo detail: dates, last day is the day before stopAt midnight', () => {
  const [tag] = silpoDetailTags({
    ...silpoRow([{ id: 'cinotyzhyky', type: 'promo' }]),
    promotionsDetails: [{ id: 'cinotyzhyky', name: 'Цінотижики', type: 'promo',
      startAt: '2026-12-24T00:00:00+00:00', stopAt: '2026-12-31T00:00:00+00:00' }],
  });
  assert.deepEqual(tag, { key: 'silpo:cinotyzhyky', label: 'Цінотижики', where: 'store',
    startDate: '2026-12-24', endDate: '2026-12-30', note: null });
});

test('silpo detail: unknown id takes the detail name, where unknown', () => {
  const [tag] = silpoDetailTags({ ...silpoRow([]), promotionsDetails: [{ id: 'x', name: 'Нова акція',
    type: 'promo', startAt: '2026-12-20T00:00:00+00:00', stopAt: '2026-12-27T12:00:00+00:00' }] });
  assert.equal(tag.label, 'Нова акція');
  assert.equal(tag.where, null);
  assert.equal(tag.endDate, '2026-12-27'); // not midnight → same day
});

test('atb period: numeric, month-name and capitalised forms', () => {
  assert.deepEqual(parseAtbPeriod('<p>Акція діє з 25.12.2026 по 26.12.2026 у магазинах АТБ.</p>'),
    { startDate: '2026-12-25', endDate: '2026-12-26' });
  assert.deepEqual(parseAtbPeriod('Пропозиція діє з 23 до 29 грудня 2026 року включно'),
    { startDate: '2026-12-23', endDate: '2026-12-29' });
  assert.deepEqual(parseAtbPeriod('З 01.12.2026 до 12.01.2027'),
    { startDate: '2026-12-01', endDate: '2027-01-12' });
  assert.equal(parseAtbPeriod('Добірка популярних товарів за зниженими цінами'), null);
});

test('atb group: card / app / store labels', () => {
  const at = (title: string) => atbActionTag({ id: 1, title, endDate: '06.01.2027 00:00:00', description: null }, '2026-12-24');
  assert.deepEqual([at('Ексклюзивна знижка з Карткою АТБ!').label, at('Ексклюзивна знижка з Карткою АТБ!').where],
    ['З карткою АТБ', 'card']);
  assert.deepEqual([at('Знижки -10% з програмою лояльності АТБ').label, at('Знижки -10% з програмою лояльності АТБ').where],
    ['−10% з додатком АТБ', 'app']);
  assert.deepEqual([at('Суперціна').label, at('Суперціна').where, at('Суперціна').key], ['Суперціна', 'store', 'atb:1']);
  assert.equal(at('Pepsi 2 л за вигідною ціною!').label, 'Pepsi 2 л за вигідною ціною');
});

test('atb group: current description period wins, stale one falls back to endDate', () => {
  const pepsi = atbActionTag({ id: 595, title: 'Pepsi', endDate: '27.12.2026 00:00:00',
    description: 'Акція діє з 25.12.2026 по 26.12.2026' }, '2026-12-24');
  assert.deepEqual([pepsi.startDate, pepsi.endDate], ['2026-12-25', '2026-12-26']);
  const card = atbActionTag({ id: 581, title: 'Ексклюзивна знижка з Карткою АТБ!', endDate: '30.12.2026 00:00:00',
    description: 'з 02.12.2026 по 08.12.2026' }, '2026-12-24');
  assert.deepEqual([card.startDate, card.endDate], [null, '2026-12-30']);
});

test('atb product flags: card price and online-only', () => {
  assert.deepEqual(atbProductTags({ cardPrice: '15.50', isOnlineOnly: false }).map((t) => [t.key, t.where, t.note]),
    [['atb:card', 'card', 'з карткою 15.50 ₴']]);
  assert.deepEqual(atbProductTags({ cardPrice: 0, isOnlineOnly: true }).map((t) => [t.key, t.where]),
    [['atb:online', 'online']]);
  assert.deepEqual(atbProductTags({ cardPrice: 0, isOnlineOnly: false }), []);
});

test('mergeTags: same key keeps one tag and fills its dates', () => {
  const bare = silpoListTags(silpoRow([{ id: 'only_online', type: 'promo' }]));
  const dated = [{ ...bare[0], startDate: '2026-12-24', endDate: '2026-12-30' }];
  assert.deepEqual(mergeTags(bare, dated), dated);
});

test('ended tags, online-only', () => {
  const tag = (endDate: string | null, where: PromoTag['where'] = 'store') =>
    ({ key: endDate ?? 'x', label: 'x', where, startDate: null, endDate, note: null });
  assert.equal(isTagEnded(tag('2026-12-23'), '2026-12-24'), true);
  assert.equal(isTagEnded(tag('2026-12-24'), '2026-12-24'), false);
  assert.equal(allDatedTagsEnded([tag('2026-12-23'), tag(null)], '2026-12-24'), true);
  assert.equal(allDatedTagsEnded([tag(null)], '2026-12-24'), false);
  assert.equal(allDatedTagsEnded([tag('2026-12-23'), tag('2026-12-31')], '2026-12-24'), false);
  assert.equal(isOnlineOnly([tag(null, 'store'), tag(null, 'online')]), true);
  assert.equal(isOnlineOnly([tag(null, 'app')]), false);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx tsx --test tests/matching/promos.test.ts`
Expected: FAIL — module `promos` not found.

- [ ] **Step 3: Implement `promos.ts`**

Silpo table (spec §4), keys `silpo:<id>`: `only_online` Тільки онлайн/online; `melkoopt` Гуртом дешевше/online; `kupuy_ta_zaoshadjuy` Купуй та заощаджуй/online; `cinodidjiky` Цінодіджики/app; `cinotyzhyky` Цінотижики/store; `znyzhkonyk` Знижконик/store; `katalog-tarilka` Каталог «Тарілка»/store; `additional` Додаткові пропозиції/null. Only `type === 'promo'`. Notes use `formatMoneyUah(extractPriceCents({ price }))`; `every` note is `${count}-тя — X`. Silpo dates: date part of `startAt`; `endDate` = date part of `stopAt`, minus one day (`addDays`) when the time part is `00:00:00`. Detail tags = `mergeTags(silpoListTags(detail), tags from promotionsDetails)`.
ATB: strip tags and `&…;` entities before matching periods; month names in genitive (`січня`…`грудня`). Group label rules: `/картк/i` → card «З карткою АТБ»; `/лояльн|додат/i` → app, `${percent} з додатком АТБ` with percent from `/[-−–]\s?\d+\s?%/` normalised to `−N%` (default `−10%`); else store, title trimmed of trailing `!` and spaces. ATB `endDate` `'DD.MM.YYYY HH:MM:SS'` → day key. `mergeTags` dedupes by `key`, keeping the first tag's fields and filling `null` fields from later ones.

- [ ] **Step 4: Run tests** — `npm test`, all pass.
- [ ] **Step 5: Commit** — `feat(offers): promo tag parsing for Silpo and ATB`

---

### Task 3: Hits, offers, variants and match sides carry `productId` and `promos`

**Files:**
- Modify: `src/sync/saleMatches/types.ts`, `src/silpo/catalog.ts` (`SilpoCatalogHit`, `mapProduct`), `src/atb/catalog.ts` (`AtbCatalogHit`, `toHit`), `src/sync/saleMatches/offers.ts`, `src/sync/saleMatches/merge.ts`, `src/components/proposals/logic.ts` (`withoutSide`, `withVariant`, `Slot`, `oftenSlot`)
- Test: `tests/matching/catalog.test.ts`, `tests/matching/merge.test.ts` (new), `tests/ui-proposals/logic.test.ts`

**Interfaces:**
- Consumes: `silpoListTags`, `atbProductTags`, `mergeTags` (Task 2).
- Produces:
  - `CatalogVariant` / `SilpoCatalogHit` / `AtbCatalogHit` / `Offer`: `productId?: string | null; promos?: PromoTag[]` (Silpo: `String(externalProductId)`; ATB: product code = `productKeys[0]`).
  - `SaleMatch`: `silpoPromos?`, `atbPromos?: PromoTag[]`; `silpoProductId?`, `atbProductId?: string | null`.
  - `Slot`: `promos: PromoTag[]; productId: string | null`.

- [ ] **Step 1: Write the failing tests**

`tests/matching/catalog.test.ts` (stub `fetch` like the existing «every special price» test):
```ts
test('silpo hit carries product id and promo tags', async () => {
  const row = { title: 'Шоколад молочний Milka вишня та крем', price: 59.99, oldPrice: 99, ratio: 'шт',
    displayRatio: '90г', externalProductId: 922210, promotions: [{ id: 'only_online', type: 'promo' }] };
  // fetch stub returns { items: [row] }
  const [hit] = await searchSilpoEcom('Шоколад молочний Milka вишня та крем');
  assert.equal(hit.productId, '922210');
  assert.deepEqual(hit.promos?.map((t) => t.key), ['silpo:only_online']);
});
```
`tests/matching/merge.test.ts`: `buildSaleRow` with an on-sale Silpo catalog hit (no offer) whose `promos` has one tag and `productId: '922210'` → `row.silpoPromos` deep-equals that list and `row.silpoProductId === '922210'`; with an offer that is a different product than the hit → `row.silpoPromos` equals the offer's `promos ?? []`.
`tests/ui-proposals/logic.test.ts`: `applyPicks` with a picked variant carrying `promos`/`productId` → match gets `silpoPromos`/`silpoProductId`; `visibleSales` rejecting Silpo clears `silpoPromos` to `[]` and `silpoProductId` to `null`; `oftenSlot` returns the shown variant's `promos` and `productId` (empty / null for the bare-price branch).

- [ ] **Step 2: Run to verify they fail** — `npm test`; the new assertions fail (`productId` undefined).

- [ ] **Step 3: Implement**
  - `mapProduct`: add `productId`, `promos: silpoListTags(o)`. `toHit` (ATB): `productId: keys[0] ?? null`, `promos: atbProductTags(o)`.
  - `offers.ts`: Silpo promotion products pass `productId`/`promos` into `Offer`; proposals' offers get neither.
  - `mergeSide`: offer branch → `promos = same ? mergeTags(offer.promos, hit?.promos) : (offer.promos ?? [])`, `productId = same ? (hit?.productId ?? offer.productId ?? null) : (offer.productId ?? null)`; hit branch → from `hit`. `buildSaleRow` writes the four `SaleMatch` fields.
  - `logic.ts`: `withoutSide` clears both; `withVariant` copies `v.promos ?? []` and `v.productId ?? null`; `oftenSlot` fills `Slot.promos`/`productId`.

- [ ] **Step 4: Run tests** — `npm test`, all pass; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat(offers): catalog hits and sale sides carry promo tags`

---

### Task 4: Saved sale list

**Files:**
- Create: `src/db/kvCache.ts`, `src/sync/saleMatches/saved.ts`
- Modify: `src/db/migrations.ts` (v7), `src/sync/saleMatches/build.ts`, `src/sync/saleMatches.ts` (re-exports)
- Test: `tests/data/kvCache.test.ts`, `tests/data/migrations.test.ts` (`LATEST = 7`)

**Interfaces:**
- Produces:
  - migration v7: `CREATE TABLE IF NOT EXISTS kv_cache (key TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL, updated_at TEXT NOT NULL);`
  - `readKv(db: SQLiteDatabase, key: string): Promise<{ value: unknown; updatedAt: string } | null>` (null on missing row or bad JSON)
  - `readKvMany(db, keys: string[]): Promise<Map<string, { value: unknown; updatedAt: string }>>`
  - `writeKv(db, key: string, value: unknown, now: Date): Promise<void>`
  - `parseSavedMatches(value: unknown): SaleMatch[] | null` — array whose every element is an object with string `itemName`; else null
  - `shouldAutoRefresh(builtAt: string | null, now: Date): boolean`; `AUTO_REFRESH_MS = 6 * 60 * 60_000`
  - `loadSavedSaleMatches(): Promise<{ matches: SaleMatch[]; builtAt: string } | null>` (never throws)
  - `saveSaleMatches(matches: SaleMatch[], now: Date): Promise<void>` (under `withWriteLock`; never throws)

- [ ] **Step 1: Write the failing tests** (`tests/data/kvCache.test.ts`)

```ts
test('kv: write then read; bad JSON reads as missing', async () => {
  const { db, raw } = await fresh();
  await writeKv(db, 'k', { a: 1 }, new Date('2026-12-24T10:00:00Z'));
  assert.deepEqual(await readKv(db, 'k'), { value: { a: 1 }, updatedAt: '2026-12-24T10:00:00.000Z' });
  raw.prepare(`UPDATE kv_cache SET json = '{oops' WHERE key = 'k'`).run();
  assert.equal(await readKv(db, 'k'), null);
  assert.equal(await readKv(db, 'missing'), null);
});

test('saved matches: older or broken shapes are not a saved list', () => {
  assert.equal(parseSavedMatches({ matches: [] }), null);
  assert.equal(parseSavedMatches([{ itemName: 1 }]), null);
  assert.deepEqual(parseSavedMatches([{ itemName: 'Молоко' }]), [{ itemName: 'Молоко' }]);
});

test('auto refresh: none, old, future → yes; recent → no', () => {
  const now = new Date('2026-12-24T12:00:00Z');
  assert.equal(shouldAutoRefresh(null, now), true);
  assert.equal(shouldAutoRefresh('2026-12-24T05:59:00Z', now), true);
  assert.equal(shouldAutoRefresh('2026-12-24T07:00:00Z', now), false);
  assert.equal(shouldAutoRefresh('2026-12-25T07:00:00Z', now), true);
  assert.equal(shouldAutoRefresh('garbage', now), true);
});
```
Set `LATEST = 7`.

- [ ] **Step 2: Run to verify they fail** — `npx tsx --test tests/data/kvCache.test.ts`: module not found.
- [ ] **Step 3: Implement** the interfaces above. `saved.ts` key `'sale_matches'`. In `build.ts`, after `matches` are final and before returning: `if (failedStores.length === 0) await saveSaleMatches(matches, new Date());`.
- [ ] **Step 4: Run tests** — `npm test`, all pass.
- [ ] **Step 5: Commit** — `feat(offers): keep the last complete sale list`

---

### Task 5: Promo sources (network + cache) and attaching them

**Files:**
- Create: `src/sync/saleMatches/promoSources.ts`, `src/sync/saleMatches/attachPromos.ts`
- Modify: `src/silpo/catalog.ts`, `src/atb/catalog.ts`, `src/sync/saleMatches.ts` (re-exports)
- Test: `tests/matching/attachPromos.test.ts`

**Interfaces:**
- Consumes: Task 2 parsers, Task 4 `readKv`/`readKvMany`/`writeKv`.
- Produces:
  - `fetchSilpoProductDetail(productId: string): Promise<Record<string, unknown> | null>` — `GET {ECOM_API}/branches/{DEFAULT_BRANCH_ID}/products/{productId}`, 12 s timeout, 404 → null, other non-OK throws.
  - `fetchAtbPromoActionList(): Promise<{ id: number; title: string }[]>` — `GET {ZAKAZ_API}/promo/actions` with `ZAKAZ_HEADERS`.
  - `fetchAtbPromoAction(id: number): Promise<{ action: AtbAction; products: Record<string, unknown>[] }>` — `GET promo/actions/{id}?limit=1000`.
  - `buildAtbPromoIndex(groups: { action: AtbAction; products: Record<string, unknown>[] }[], today: string): Record<string, PromoTag[]>` — key = product code (`productCode`); value = group tags + `atbProductTags(row)`; when a card-group tag exists, its `note` takes the product's card note and the separate `atb:card` tag is dropped.
  - `loadAtbPromoIndex(now?: Date): Promise<Record<string, PromoTag[]>>` — kv `atb_promo_index`, fresh < 6 h; on fetch failure returns a cached index ≤ 7 days old, else `{}`; memoised in memory, concurrent calls share one run (`singleFlight`).
  - `loadSilpoPromoDetails(productIds: string[], now?: Date): Promise<Map<string, PromoTag[]>>` — kv `silpo_promo:<id>`; fresh < 12 h and no tag ended; fetches the rest 4 at a time; failed ids are left out.
  - `type PromoSources = { silpo: ReadonlyMap<string, PromoTag[]>; atb: Readonly<Record<string, PromoTag[]>> }`
  - `silpoPromoTargets(matches: readonly SaleMatch[], prices: Iterable<OftenBuyPrice>, limit = 60): string[]` — Silpo product ids that are on sale and have ≥ 1 tag, in order: match sides, match alternatives, price variants; deduped.
  - `withMatchPromos(matches: SaleMatch[], src: PromoSources): SaleMatch[]` and `withPricePromos(prices: ReadonlyMap<string, OftenBuyPrice>, src: PromoSources): Map<string, OftenBuyPrice>` — `mergeTags(existing, source[productId])` on sides, alternatives and variants; unchanged rows keep their object identity.

- [ ] **Step 1: Write the failing tests** (`tests/matching/attachPromos.test.ts`)

```ts
const tag = (key: string, patch: Partial<PromoTag> = {}): PromoTag =>
  ({ key, label: key, where: 'store', startDate: null, endDate: null, note: null, ...patch });
const sale = (patch: Partial<SaleMatch>) => ({ itemName: 'x', itemNorm: 'x', silpoOnSale: false, atbOnSale: false, ...patch }) as SaleMatch;
const none: PromoSources = { silpo: new Map(), atb: {} };

test('silpo detail dates fill the list tag; missing detail keeps the bare tag', () => {
  const m = sale({ silpoOnSale: true, silpoProductId: '922210', silpoPromos: [tag('silpo:only_online', { where: 'online' })] });
  const dated = tag('silpo:only_online', { where: 'online', startDate: '2026-12-24', endDate: '2026-12-30' });
  const out = withMatchPromos([m], { silpo: new Map([['922210', [dated]]]), atb: {} });
  assert.equal(out[0].silpoPromos?.[0].endDate, '2026-12-30');
  const same = withMatchPromos([m], none);
  assert.equal(same[0], m);
  assert.equal(same[0].silpoPromos?.[0].endDate, null);
});

test('atb index tags attach by product code', () => {
  const m = sale({ atbOnSale: true, atbProductId: '168789', atbPromos: [] });
  const out = withMatchPromos([m], { silpo: new Map(), atb: { '168789': [tag('atb:547', { label: 'Суперціна' })] } });
  assert.deepEqual(out[0].atbPromos?.map((t) => t.label), ['Суперціна']);
});

test('index: card group and product card price become one tag', () => {
  const index = buildAtbPromoIndex([{ action: { id: 581, title: 'Ексклюзивна знижка з Карткою АТБ!',
    endDate: '30.12.2026 00:00:00', description: null },
    products: [{ productCode: 105267, cardPrice: '15.50', isOnlineOnly: false }] }], '2026-12-24');
  assert.deepEqual(index['105267'].map((t) => [t.key, t.note]), [['atb:581', 'з карткою 15.50 ₴']]);
});

test('targets: only on-sale Silpo ids with tags, deduped, capped', () => {
  const t1 = [tag('silpo:only_online')];
  const rows = [
    sale({ silpoOnSale: true, silpoProductId: '922210', silpoPromos: t1 }),
    sale({ silpoOnSale: true, silpoProductId: '922210', silpoPromos: t1 }),
    sale({ silpoOnSale: false, silpoProductId: '111', silpoPromos: t1 }),
    sale({ silpoOnSale: true, silpoProductId: '222', silpoPromos: [] }),
    sale({ silpoOnSale: true, silpoProductId: '333', silpoPromos: t1 }),
  ];
  assert.deepEqual(silpoPromoTargets(rows, []), ['922210', '333']);
  assert.deepEqual(silpoPromoTargets(rows, [], 1), ['922210']);
});
```

- [ ] **Step 2: Run to verify they fail** — module not found.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run tests** — `npm test` passes; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat(offers): sale dates from Silpo product details and ATB promo groups`

---

### Task 6: Item pictures

**Files:**
- Create: `src/db/itemImages.ts`, `src/sync/itemImages.ts`, `src/hooks/useItemImages.ts`
- Modify: `src/db/migrations.ts` (v8), `src/sync/saleMatches/build.ts`, `src/sync/saleMatches/oftenBuy.ts` (`fillOftenBuyPrices`)
- Test: `tests/data/itemImages.test.ts`, `tests/data/migrations.test.ts` (`LATEST = 8`)

**Interfaces:**
- Produces:
  - migration v8: `CREATE TABLE IF NOT EXISTS item_images (norm_name TEXT PRIMARY KEY NOT NULL, image_url TEXT, checked_at TEXT NOT NULL);`
  - `type ImageEntry = { url: string | null; checkedAt: string }`
  - `loadItemImages(db, normNames: string[]): Promise<Map<string, ImageEntry>>` (chunks of 500 like `oftenBuyCache`)
  - `saveItemImages(db, rows: { normName: string; url: string | null }[], now: Date): Promise<void>` — upsert; `image_url = COALESCE(excluded.image_url, item_images.image_url)`
  - `needsImageLookup(entry: ImageEntry | undefined, now: Date): boolean` — no entry → true; `url` null and `checkedAt` ≥ 7 days ago (or unparsable) → true; else false
  - `firstImage(ranked: readonly CatalogHit[]): string | null`
  - `imagesFromCatalog(catalog: CatalogResults, matches?: readonly SaleMatch[]): { normName: string; url: string }[]` — per item: first Silpo ranked image, else ATB; else a match side image
  - `recordItemImages(rows: { normName: string; url: string | null }[]): Promise<void>` — app wrapper, never throws
  - `lookupItemImages(items: MatchItem[]): Promise<{ normName: string; url: string | null }[]>` — Silpo (`lookupSilpoVariantsBatch` with `lookupQueryForStore` + barcode) then ATB (`lookupAtbVariants`) for the rest; ranks with `rankHits(item, hits, buildLinkIndex([]))`; an item whose lookup threw in the store it needed is omitted (retried later), a clean miss returns `url: null`
  - `useItemImages(): { images: ReadonlyMap<string, string | null>; ensure: (items: MatchItem[]) => void }` — reads DB rows for `ensure`d items, queues those with `needsImageLookup`, runs one batch of 8 at a time, stops while the screen is unfocused (`useFocusEffect`), updates `images` as results land

- [ ] **Step 1: Write the failing tests** (`tests/data/itemImages.test.ts`)

```ts
test('a miss never erases a found picture', async () => {
  const { db } = await fresh();
  await saveItemImages(db, [{ normName: 'молоко', url: 'https://img/1.png' }], new Date('2026-12-20T00:00:00Z'));
  await saveItemImages(db, [{ normName: 'молоко', url: null }], new Date('2026-12-24T00:00:00Z'));
  assert.deepEqual((await loadItemImages(db, ['молоко'])).get('молоко'),
    { url: 'https://img/1.png', checkedAt: '2026-12-24T00:00:00.000Z' });
});

test('lookup needed: none yet, or a miss older than 7 days', () => {
  const now = new Date('2026-12-24T00:00:00Z');
  assert.equal(needsImageLookup(undefined, now), true);
  assert.equal(needsImageLookup({ url: null, checkedAt: '2026-12-20T00:00:00Z' }, now), false);
  assert.equal(needsImageLookup({ url: null, checkedAt: '2026-12-16T00:00:00Z' }, now), true);
  assert.equal(needsImageLookup({ url: 'https://img/1.png', checkedAt: '2026-01-01T00:00:00Z' }, now), false);
});

test('pictures from catalog: Silpo first, ATB when Silpo has none', () => {
  const hit = (store: StoreId, imageUrl: string | null) => ({ store, name: 'x', imageUrl, productKeys: [] }) as unknown as CatalogHit;
  const catalog: CatalogResults = {
    silpo: new Map([['молоко', [hit('silpo', null), hit('silpo', 'https://s/1.png')]]]),
    atb: new Map([['молоко', [hit('atb', 'https://a/9.png')]], ['кефір', [hit('atb', 'https://a/2.png')]]]),
  };
  assert.deepEqual(imagesFromCatalog(catalog), [
    { normName: 'молоко', url: 'https://s/1.png' },
    { normName: 'кефір', url: 'https://a/2.png' },
  ]);
});
```
Set `LATEST = 8`.

- [ ] **Step 2: Run to verify they fail** — module not found.
- [ ] **Step 3: Implement.** `build.ts` and `fillOftenBuyPrices` call `void recordItemImages(imagesFromCatalog(catalog, matches))` after the catalog probe. `useItemImages` lives in `src/hooks/` and has no test (pure parts are tested).
- [ ] **Step 4: Run tests** — `npm test`, all pass; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** — `feat(offers): one saved picture per purchased item`

---

### Task 7: Display helpers, expiry and filters (pure)

**Files:**
- Create: `src/util/plural.ts`, `src/components/proposals/display.ts`
- Modify: `src/components/proposals/logic.ts`
- Test: `tests/ui-proposals/display.test.ts`, `tests/ui-proposals/logic.test.ts`

**Interfaces:**
- Produces:
  - `pluralUk(n: number, forms: readonly [one: string, few: string, many: string]): string`
  - `purchasesLine(item: { receipt_count: number; last_price_cents: number | null }): string`
  - `discountPercent(price: number | null, old: number | null): number | null`
  - `promoDateText(tag: PromoTag, today: string): string | null`
  - `soonestTag(tags: readonly PromoTag[], today: string): PromoTag | null` — not-ended tag with the earliest `endDate`
  - `updatedText(builtAt: string | null, now: Date): string | null`
  - `dropExpired(matches: readonly SaleMatch[], today: string): SaleMatch[]` (logic.ts)
  - `type SalesFilter = { store: 'all' | StoreId; inStore: boolean }`; `filterSales(matches: readonly SaleMatch[], filter: SalesFilter): SaleMatch[]` (logic.ts)
  - `saveLine` appends ` (лише онлайн)` after the shop name when that side `isOnlineOnly`

- [ ] **Step 1: Write the failing tests**

```ts
test('plural', () => {
  const f = ['покупка', 'покупки', 'покупок'] as const;
  assert.deepEqual([0, 1, 2, 5, 11, 21, 22, 112].map((n) => pluralUk(n, f)),
    ['покупок', 'покупка', 'покупки', 'покупок', 'покупок', 'покупка', 'покупки', 'покупок']);
});
test('purchases line', () => {
  assert.equal(purchasesLine({ receipt_count: 3, last_price_cents: 5590 }), '3 покупки · востаннє 55.90 ₴');
  assert.equal(purchasesLine({ receipt_count: 1, last_price_cents: null }), '1 покупка');
});
test('discount percent', () => {
  assert.equal(discountPercent(6390, 9840), 35);
  assert.equal(discountPercent(9840, 9840), null);
  assert.equal(discountPercent(6390, null), null);
});
test('promo dates', () => {
  const tag = (startDate: string | null, endDate: string | null) =>
    ({ key: 'k', label: 'x', where: null, startDate, endDate, note: null });
  assert.equal(promoDateText(tag('2026-12-24', '2026-12-30'), '2026-12-24'), '24.12–30.12 · ще 6 днів');
  assert.equal(promoDateText(tag(null, '2027-01-06'), '2026-12-24'), 'до 06.01 · ще 13 днів');
  assert.equal(promoDateText(tag(null, '2026-12-25'), '2026-12-24'), 'до 25.12 · ще 1 день');
  assert.equal(promoDateText(tag(null, '2026-12-24'), '2026-12-24'), 'до 24.12 · останній день');
  assert.equal(promoDateText(tag(null, '2026-12-23'), '2026-12-24'), null);
  assert.equal(promoDateText(tag(null, null), '2026-12-24'), null);
});
test('updated text', () => {
  const now = new Date(2026, 11, 24, 12, 0);
  assert.equal(updatedText(new Date(2026, 11, 24, 10, 22).toISOString(), now), 'Оновлено 10:22');
  assert.equal(updatedText(new Date(2026, 11, 23, 22, 10).toISOString(), now), 'Оновлено вчора 22:10');
  assert.equal(updatedText(new Date(2026, 11, 21, 9, 5).toISOString(), now), 'Оновлено 21.12 09:05');
  assert.equal(updatedText(null, now), null);
});
```
`logic.test.ts`: `dropExpired` — Silpo side with all dated tags ended → side cleared; card with no on-sale side left → removed; untouched rows keep identity. `filterSales` — `{ store: 'atb', inStore: false }` keeps only rows with `atbOnSale`; `{ store: 'all', inStore: true }` drops a row whose only on-sale side has an `online` tag and keeps one with an `app` tag. `saveLine` on a row whose cheapest on-sale side is online-only matches `/у Сільпо \(лише онлайн\)/`; existing `saveLine` assertions unchanged.

- [ ] **Step 2: Run to verify they fail.**
- [ ] **Step 3: Implement** (date math via `addDays`/day keys only, no `Date` in local time for tag dates; `updatedText` uses local time).
- [ ] **Step 4: Run tests** — `npm test`, all pass.
- [ ] **Step 5: Commit** — `feat(offers): display helpers, expired sales, sale filters`

---

### Task 8: `useProposals` — saved list, auto-refresh, promo attach, plain messages

**Files:**
- Modify: `src/hooks/useProposals.ts`, `src/i18n/uk.ts`

**Interfaces:**
- Consumes: `loadSavedSaleMatches`, `shouldAutoRefresh` (Task 4); `loadAtbPromoIndex`, `loadSilpoPromoDetails`, `silpoPromoTargets`, `withMatchPromos`, `withPricePromos` (Task 5).
- Produces (added to the hook's return): `builtAt: string | null`, `ensureSales: () => void`.
  - `ensureSales()`: once per hook lifetime, when `matches` is empty, load the saved list (set `matches`, `builtAt`); then if `shouldAutoRefresh(builtAt, new Date())`, `scanOffers()`. Called from the focus effect and the notification-link effect.
  - `scanOffers()` sets `builtAt` to now on success; `msg` = `t.proposals.partial(names)` when `failedStores` is non-empty, else null; errors → `t.proposals.scanFailed(message)`. `result.note` is no longer shown.
  - After any `setMatches` / `applyPrices` / cached prices: `attachPromos()` — loads both sources for `silpoPromoTargets(matches, prices)` and applies `withMatchPromos` / `withPricePromos` through functional state updates, guarded by its own generation counter.
- New strings in `t.proposals`: `partial: (stores: string) => \`Не вдалося оновити ${stores} — акції можуть бути неповні\``, `scanFailed: (m: string) => \`Не вдалося оновити: ${m}\``.

- [ ] **Step 1: Implement** the above. In `ProposalsScreen`'s link effect, replace `if (linkedTab === 'sales' && matches.length === 0) void scanOffers();` with `if (linkedTab === 'sales') ensureSales();`.
- [ ] **Step 2: Verify** — `npx tsc --noEmit`, `npx expo lint`, `npm test` pass.
- [ ] **Step 3: Commit** — `feat(offers): open with the saved sale list and refresh it when stale`

---

### Task 9: Cards — picture, stacked store rows, chips, dates

**Files:**
- Create: `src/components/proposals/shops.ts` (moves `SHOPS`), `ItemThumb.tsx`, `PromoChips.tsx`, `StoreRow.tsx`
- Delete: `src/components/proposals/ShopSlot.tsx`
- Modify: `SaleCard.tsx`, `OftenCard.tsx`, `MineRow.tsx`, `CopyableTitle.tsx` (no hint line), `AlternativesSheet.tsx` (chips per variant), `styles.ts`, `src/i18n/uk.ts`

**Interfaces:**
- Consumes: `purchasesLine`, `discountPercent`, `promoDateText`, `soonestTag` (Task 7); `isTagEnded` (Task 2); `Slot.promos` (Task 3).
- Produces:
  - `ItemThumb({ uri, name, size = 56 }: { uri: string | null; name: string; size?: number })` — `Image` `contain`, else first letter on `surfaceAlt`.
  - `PromoChips({ tags, today }: { tags: readonly PromoTag[]; today: string })` — one chip per not-ended tag; `online` = `colors.warn` border/text + Ionicons `globe-outline`; `app` = `phone-portrait-outline`; `card` = `card-outline`; `store`/null = neutral, no icon; chip text = label (+ ` · ${note}`), one line, ellipsized; then `promoDateText(soonestTag(...))` as a muted line. Renders nothing for no visible tags.
  - `StoreRow` — props of the old `ShopSlot` plus `best: boolean`, `today: string`; `slot: Omit<Slot, 'alternatives'>`. Layout per spec §5: label (store accent) · 32 px picture · price (+ « / кг») · struck old price · `−N%` badge · «найдешевше» when `best` · «обрати ▾» when `canPick`; then matched product name (muted, one line) when it differs from the item name, «інша марка» for substitutes; `PromoChips`; `MatchActions` as today. No live price → one muted line `«АТБ · немає збігу»` (or `shopUnavailableReason` / «шукаю…»).
  - `SaleCard` / `OftenCard` gain `imageUrl: string | null` and `today: string`; header = `ItemThumb` + `CopyableTitle` + `purchasesLine` + existing buttons; rows stacked Сільпо then АТБ; `best` = `match.bestShop === store` for sales, `bestShop` from the price row for often.
  - `MineRow`: `ItemThumb` 56 px and `purchasesLine`.
- New strings in `t.proposals`: `noMatch: 'немає збігу'`, `searching: 'шукаю…'`, `cheapest: 'найдешевше'`, `copyHintOnce: 'Торкніться назви, щоб скопіювати'`.

- [ ] **Step 1: Implement** the components; remove `copyHint` from `CopyableTitle`.
- [ ] **Step 2: Verify** — `npx tsc --noEmit`, `npx expo lint`, `npm test` pass; `rg "ShopSlot" src` returns nothing.
- [ ] **Step 3: Commit** — `feat(offers): compact cards with item picture, sale tags and dates`

---

### Task 10: Screen — status row, filters, collapsible notifications, pictures

**Files:**
- Create: `src/components/proposals/StatusRow.tsx`, `src/components/proposals/SalesFilterChips.tsx`
- Modify: `src/screens/ProposalsScreen.tsx`, `src/components/proposals/NotifySettingsBox.tsx`, `styles.ts`, `src/i18n/uk.ts`, `docs/research/silpo-api.md`, `docs/research/atb-api.md`

**Interfaces:**
- Consumes: `useProposals` (`builtAt`, `ensureSales`), `useItemImages`, `dropExpired`, `filterSales`, `updatedText`, `dayKey`.
- Produces:
  - `StatusRow({ text, busy, onRefresh })` — muted text + 36 px refresh `IconButton` (`refresh`), `ActivityIndicator` while busy.
  - `SalesFilterChips({ value, onChange, counts })` — single-choice «Усі» / «Сільпо» / «АТБ» + toggle «У магазині»; `counts` shows each store's count.
  - `NotifySettingsBox` collapsed by default: one pressable row `«Сповіщення · {on} з 3»` + chevron; expands to today's content.
- Screen rules:
  - `today = dayKey(new Date())` per render; sales rows = `filterSales(dropExpired(applied sales, today), filter)`; tab count uses `dropExpired` result (before the filter).
  - Header order: tabs → (sales/often) `StatusRow` with `[updatedText(builtAt), t.proposals.tabSales count].join(' · ')` replacing the big reload button → `msg` → (sales) filter chips → `copyHintOnce` → (mine) search → collapsed notifications box.
  - Pictures: card `imageUrl = images.get(norm) ?? first variant/side image`; «Мої» `FlatList` uses `onViewableItemsChanged` (stable `useRef` callback + `viewabilityConfig` `{ itemVisiblePercentThreshold: 30 }`) → `ensure(visible items)`; «Часто» and «Акції» call `ensure` for their items when data changes.
  - Remove `removeClippedSubviews` (Android images can fail to re-render after clipping).
  - Filter state is session-only (`useState`, default `{ store: 'all', inStore: false }`).
- Research docs: add the Silpo product-detail endpoint (`promotionsDetails`, `stopAt` exclusive) and the ATB `promo/actions` endpoints (`limit` works, `page` ignored, `endDate` inconsistency, `cardPrice`/`isOnlineOnly`), dated 2026-12-24.

- [ ] **Step 1: Implement.** Check RN 0.88 `FlatList` docs for `onViewableItemsChanged` / `viewabilityConfig` before wiring.
- [ ] **Step 2: Verify** — `npx tsc --noEmit`, `npx expo lint`, `npm test` pass.
- [ ] **Step 3: Commit** — `feat(offers): status row, sale filters, pictures in «Мої», collapsible notifications`

---

### Task 11: Whole-change verification

- [ ] **Step 1:** `npx tsc --noEmit`, `npx expo lint`, `npm test` — all pass.
- [ ] **Step 2:** `npx expo-doctor` — no new issues versus `master`.
- [ ] **Step 3:** JS bundle smoke check: `npx expo export --platform android --output-dir <scratchpad>/export` — exits 0.
- [ ] **Step 4:** Live API smoke (no login): a `tsx` script outside the repo calls `fetchSilpoProductDetail('922210')`, `fetchAtbPromoActionList()`, `buildAtbPromoIndex` on one group, and `lookupAtbVariants` for `Шоколад 110 г Millennium Gold Молочний з цілими` — prints tags with dates and one accepted ATB hit.
- [ ] **Step 5:** Fresh whole-branch review against the spec, then report what could not be checked here (on-device look, TalkBack labels).
