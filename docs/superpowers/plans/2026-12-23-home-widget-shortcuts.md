# Home-screen Widget + Launcher Shortcuts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 4×2 Android home-screen widget (Silpo barcode + ATB "open fresh code" tile) and two launcher shortcuts, all deep-linking into the fullscreen code screen.

**Architecture:** `react-native-android-widget` renders a JSX widget headlessly from a task handler registered in `index.ts`. Pure model code (`src/widget/model.ts`) turns cached codes into what the widget shows; `secrets` notifies a listener on every card-code write so the widget re-renders. Fullscreen accepts `?store=` without a payload and loads / refreshes the code itself. Launcher shortcuts come from a local config plugin.

**Tech Stack:** Expo SDK 58, Expo Router, react-native-android-widget 0.26.x, expo-secure-store, jsbarcode (existing), node:test via tsx.

**Spec:** `docs/superpowers/specs/2026-12-23-home-widget-shortcuts-design.md`

## Global Constraints

- Android only; every widget/shortcut call is guarded by `Platform.OS === 'android'` and never throws.
- Deep links: `grocerycards://fullscreen?store=silpo` and `grocerycards://fullscreen?store=atb`; empty-state taps open `grocerycards:///` (cards tab).
- ATB Data Matrix is never drawn on the widget.
- No hand edits in `android/` — config in `app.json` + plugins only (CNG).
- Install deps with `npx expo install` (project uses npm / package-lock).
- UI copy is Ukrainian, in `src/i18n/uk.ts`.
- **Deviation from the spec, Claude's call:** the ATB tile shows an absolute time ("оновлено о 14:32") instead of "12 хв тому", because widget text does not tick between ~30-min redraws and a relative label would lie.

## Review Focus

1. **Silpo code that is not barcode-friendly** (long/odd value): widget must not draw unscannable bars — show "Відкрити код" text; tap opens fullscreen (which shows the QR). → test in Task 1.
2. **ATB code cached before this update** (no timestamp stored): tile shows "оновлено: невідомо", not a crash or "01.01". → test in Task 1.
3. **Cold start from widget/shortcut**: fullscreen is the first screen; tapping to close must go to the cards tab, not leave a blank app. → Task 4 manual check + `closeFullscreen` logic.
4. **Fullscreen ATB opened offline**: cached code stays on screen; the failed fetch is silent. → Task 4 manual check.
5. **Code cleared (logout / clear in setup)**: widget drops to empty state because the setter with `null` fires the listener. → test in Task 2.

---

### Task 1: Pure widget model + barcode SVG

**Files:**
- Create: `src/widget/model.ts`
- Modify: `src/i18n/uk.ts` (add `widget` block)
- Test: `tests/widget/model.test.ts`

**Interfaces:**
- Produces:
  - `fullscreenUri(store: TillStore): string` → `'grocerycards://fullscreen?store=<store>'`
  - `CARDS_URI = 'grocerycards:///'`
  - `barcodeSvg(value: string): string | null` — SVG string (white background, black bar `<rect>`s from `encodeBarcode` + `barRuns`, 11-module quiet zone each side, `viewBox="0 0 <modules> 40"`, `preserveAspectRatio="none"`), `null` when `!isBarcodeFriendly(value)`.
  - `formatUpdatedAt(ts: number | null, now: Date): string`
  - `type WidgetModel = { silpo: { kind: 'barcode'; svg: string; value: string; uri: string } | { kind: 'open'; uri: string } | { kind: 'empty'; uri: string }; atb: { kind: 'ready'; updated: string; uri: string } | { kind: 'empty'; uri: string } }`
  - `buildWidgetModel(input: { silpo: string | null; atb: string | null; atbUpdatedAt: number | null; now: Date }): WidgetModel`
  - `t.widget = { silpoEmpty: 'Сільпо не налаштовано', atbEmpty: 'АТБ не налаштовано', openCode: 'Відкрити код', atbOpen: 'Показати код АТБ', updatedUnknown: 'оновлено: невідомо' }` (labels reuse `t.stores`)

- [ ] **Step 1: Write the failing tests** (`tests/widget/model.test.ts`, node:test + assert/strict like `tests/ui-insights/math.test.ts`)

```ts
test('fullscreenUri builds the store deep link', () => {
  assert.equal(fullscreenUri('atb'), 'grocerycards://fullscreen?store=atb');
});
test('barcodeSvg draws EAN-13 bars on white, null for long values', () => {
  const svg = barcodeSvg('4820000000003')!; // valid EAN-13 checksum: verify with isValidEan13 in the test
  assert.match(svg, /^<svg[^>]*viewBox="0 0 117 40"/); // 95 modules + 2×11 quiet
  assert.match(svg, /fill="#fff"/);
  assert.ok((svg.match(/<rect/g) ?? []).length > 20);
  assert.equal(barcodeSvg('x'.repeat(40)), null);
});
test('formatUpdatedAt: today, yesterday, older, unknown', () => {
  const now = new Date(2026, 11, 23, 18, 0);
  assert.equal(formatUpdatedAt(new Date(2026, 11, 23, 14, 32).getTime(), now), 'оновлено о 14:32');
  assert.equal(formatUpdatedAt(new Date(2026, 11, 22, 21, 5).getTime(), now), 'оновлено вчора о 21:05');
  assert.equal(formatUpdatedAt(new Date(2026, 11, 20, 9, 5).getTime(), now), 'оновлено 20.12 о 09:05');
  assert.equal(formatUpdatedAt(null, now), 'оновлено: невідомо');
});
test('buildWidgetModel: barcode / open / empty for Silpo', () => { /* 13-digit EAN → kind 'barcode' with uri fullscreen silpo;
  40-char value → kind 'open' with fullscreen uri; null → kind 'empty' with CARDS_URI */ });
test('buildWidgetModel: ATB ready with time, empty without code', () => { /* payload + ts → {kind:'ready', updated:'оновлено о …', uri fullscreen atb};
  payload + null ts → updated 'оновлено: невідомо'; null payload → {kind:'empty', uri: CARDS_URI} */ });
```

- [ ] **Step 2: Run** `npx tsx --test tests/widget/model.test.ts` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/widget/model.ts` + `t.widget`. Must import nothing from `react-native`/expo (runs under node). Bar height in viewBox units is 40; the widget stretches it.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(widget): pure widget model and barcode SVG`

---

### Task 2: Card-code change listener + ATB timestamp

**Files:**
- Modify: `src/storage/secrets.ts`
- Test: `tests/widget/secrets.test.ts` (stub `expo-secure-store` with an in-memory map via the `Module._load` pattern in `tests/matching/stubExpo.ts`; `react-native` stub `{ Platform: { OS: 'android' } }`)

**Interfaces:**
- Produces:
  - new key `atbCardUpdatedAt: 'atb_card_updated_at'`; `secrets.getAtbCardUpdatedAt(): Promise<number | null>`
  - `setAtbCardPayload(v)` also writes `atbCardUpdatedAt = String(Date.now())` when `v` is non-empty, deletes it when `v` is null/empty.
  - `onCardPayloadChange(cb: () => void): () => void` — registers a listener (returns unsubscribe); called after every `setSilpoCardPayload` / `setAtbCardPayload` write completes. Listener errors are caught and ignored.

- [ ] **Step 1: Write failing tests**: `setAtbCardPayload('X')` → `getAtbCardUpdatedAt()` is within ±1000 ms of now; `setAtbCardPayload(null)` → `getAtbCardUpdatedAt()` is `null` and the listener fired; `setSilpoCardPayload('1')` fires the listener once; a throwing listener doesn't reject the setter.
- [ ] **Step 2: Run** `npx tsx --test tests/widget/secrets.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** in `secrets.ts` (module-level `Set<() => void>`).
- [ ] **Step 4: Run** `npm test` — PASS.
- [ ] **Step 5: Commit** `feat(storage): notify on card-code change, stamp ATB refresh time`

---

### Task 3: Widget UI, task handler, refresh, wiring

**Files:**
- Install: `npx expo install react-native-android-widget`
- Modify: `app.json` (plugin), `index.ts`, `src/notifications/backgroundTask.ts`
- Create: `src/widget/CardsWidget.tsx`, `src/widget/taskHandler.tsx`, `src/widget/refresh.ts`

**Interfaces:**
- Consumes: `buildWidgetModel`, `WidgetModel`, `t.widget` (Task 1); `secrets.getAtbCardUpdatedAt`, `onCardPayloadChange` (Task 2).
- Produces:
  - `WIDGET_NAME = 'Cards'` (in `refresh.ts`)
  - `CardsWidget({ model }: { model: WidgetModel })` — `FlexWidget` row, dark surface `#0B0F14`, radius 16, two halves `flex: 1`. Silpo half: label in `colors.silpo`, white `FlexWidget` holding `SvgWidget svg={model.silpo.svg}` + digits (`barcode`), or text `t.widget.openCode` (`open`), or `t.widget.silpoEmpty` (`empty`). ATB half: label in `colors.atb`, `t.widget.atbOpen`, `updated` line; or `t.widget.atbEmpty`. Each half: `clickAction="OPEN_URI"` `clickActionData={{ uri: model.<store>.uri }}`.
  - `loadWidgetModel(): Promise<WidgetModel>` (reads secrets, calls `buildWidgetModel` with `new Date()`)
  - `widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void>` — `WIDGET_ADDED | WIDGET_UPDATE | WIDGET_RESIZED` → `props.renderWidget(<CardsWidget model={await loadWidgetModel()} />)`; others no-op.
  - `refreshCardsWidget(): Promise<void>` — Android only, `requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: async () => <CardsWidget model={await loadWidgetModel()} />, widgetNotFound: () => {} })`, try/catch → `console.warn`, never throws. (If the lib's `renderWidget` must be sync, load the model first, then pass a sync callback.)

- [ ] **Step 1: Install** the package; confirm `package.json` gains `react-native-android-widget` ^0.26.
- [ ] **Step 2: app.json** — add to `plugins`:
  `["react-native-android-widget", { "widgets": [{ "name": "Cards", "label": "Grocery Cards", "description": "Коди Сільпо та АТБ", "minWidth": "250dp", "minHeight": "110dp", "targetCellWidth": 4, "targetCellHeight": 2, "updatePeriodMillis": 1800000 }] }]`
- [ ] **Step 3: Write** `CardsWidget.tsx`, `taskHandler.tsx`, `refresh.ts` per Interfaces. Theme colors come from `src/theme` (import values, the widget renders headless — no hooks).
- [ ] **Step 4: Wire up** — `index.ts`: between the background-task import and `expo-router/entry`, on Android: `registerWidgetTaskHandler(widgetTaskHandler)` and `onCardPayloadChange(() => void refreshCardsWidget())`. `backgroundTask.ts`: after `runSaleNotifyCycle()` call `await refreshCardsWidget()`.
- [ ] **Step 5: Verify** `npx tsc --noEmit`, `npx expo lint`, `npm test` — all clean. `npx expo prebuild --platform android --clean` succeeds and `android/app/src/main/res/xml/` contains the widget provider XML (then discard: `android/` is generated).
- [ ] **Step 6: Commit** `feat(widget): Android home-screen widget for Silpo/ATB codes`

---

### Task 4: Fullscreen opens from a bare `?store=` link

**Files:**
- Modify: `src/hooks/useHomeCards.ts` (export the fetch), `src/screens/FullscreenCodeScreen.tsx`
- Create: `src/hooks/useFullscreenCode.ts`

**Interfaces:**
- Produces:
  - `fetchTillCode(store: TillStore, auto: boolean): Promise<boolean>` — today's private `fetchCode`, exported unchanged (single-flight preserved).
  - `useFullscreenCode(store: TillStore, paramPayload: string | undefined): { payload: string | null; refreshing: boolean }` — starts with `paramPayload` or the cached secret; for `atb` calls `fetchTillCode('atb', false)` once on mount and reloads the secret on success; errors are swallowed (cached code stays).
  - `closeFullscreen()` in the screen: `router.canGoBack() ? router.back() : router.replace('/')`.

- [ ] **Step 1: Implement** the hook and switch the screen to it; while `payload` is null and `refreshing` is true show a spinner instead of `t.fullscreen.empty`; replace both `router.back()` calls with `closeFullscreen()`. Home screen keeps passing `payload` (no behavior change there).
- [ ] **Step 2: Verify** `npx tsc --noEmit`, `npx expo lint`, `npm test`.
- [ ] **Step 3: Manual check on device/emulator (dev build)**: `adb shell am start -a android.intent.action.VIEW -d "grocerycards://fullscreen?store=atb"` with the app killed → ATB code shows (fresh if online, cached in airplane mode), tap → cards tab. Same with `store=silpo`.
- [ ] **Step 4: Commit** `feat(fullscreen): open by store deep link, refresh ATB on open`

---

### Task 5: Launcher shortcuts config plugin

**Files:**
- Create: `plugins/withLauncherShortcuts.js` (CommonJS, so `app.json` can load it), `plugins/shortcutsXml.js` (pure builders)
- Modify: `app.json` (add `"./plugins/withLauncherShortcuts"` to `plugins`)
- Test: `tests/widget/shortcutsXml.test.ts`

**Interfaces:**
- Produces:
  - `buildShortcutsXml(pkg: string, shortcuts: { id: string; labelRes: string; uri: string }[]): string` — `<shortcuts>` root with one `<shortcut android:shortcutId android:enabled="true" android:icon="@mipmap/ic_launcher" android:shortcutShortLabel="@string/<labelRes>">` per entry, each with `<intent android:action="android.intent.action.VIEW" android:data="<uri>" android:targetPackage="<pkg>" android:targetClass="<pkg>.MainActivity"/>`.
  - Shortcuts: `silpo` → label `shortcut_silpo` = "Сільпо", uri `grocerycards://fullscreen?store=silpo`; `atb` → `shortcut_atb` = "АТБ", uri `grocerycards://fullscreen?store=atb`.
  - Plugin: `withDangerousMod` writes `res/xml/shortcuts.xml`; `withStringsXml` adds the two strings; `withAndroidManifest` adds `<meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts"/>` to the `.MainActivity` (idempotent — no duplicate on re-prebuild).

- [ ] **Step 1: Write failing test**: output contains both `shortcutId="silpo"` / `"atb"`, `android:data="grocerycards://fullscreen?store=atb"`, `targetClass="ua.personal.grocerycards.MainActivity"`, and escapes `&` in a URI as `&amp;`.
- [ ] **Step 2: Run** `npx tsx --test tests/widget/shortcutsXml.test.ts` — FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Verify** `npm test` PASS; `npx expo prebuild --platform android --clean` then confirm `shortcuts.xml`, the strings, and exactly one `android.app.shortcuts` meta-data in `AndroidManifest.xml`; run prebuild again and confirm still one. Discard `android/`.
- [ ] **Step 5: Commit** `feat(android): launcher shortcuts to Silpo/ATB fullscreen codes`

---

### Task 6: Device verification + docs

- [ ] **Step 1:** Build an APK (`npm run android:release` locally or `npx eas-cli@latest build --platform android --profile preview`), install.
- [ ] **Step 2:** Add widget to home screen → Silpo barcode visible and scans with a phone barcode reader app; ATB tile shows time. Tap each half → correct fullscreen. Log out of Silpo in the app → widget shows empty state. Long-press icon → both shortcuts work.
- [ ] **Step 3:** README Features: add a "Widget & shortcuts" bullet. Commit `docs: widget and shortcuts`.
