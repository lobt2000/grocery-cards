# Home-screen widget + launcher shortcuts — design

Status: approved 2026-12-23 (short design)

## Intent

Get a scannable loyalty code in front of the till faster than "open app → find card → fullscreen".
Android only (sideloaded APK).

## Goals

- **4×2 home-screen widget**
  - Left half: Silpo card barcode (EAN-13 / CODE128, same as in-app), scannable straight from the home screen.
  - Right half: ATB tile with "оновлено N хв тому" (last refresh time of the cached code), not the code itself.
  - Tap Silpo half → `grocerycards://fullscreen?store=silpo`; tap ATB half → `grocerycards://fullscreen?store=atb`.
- **Fullscreen deep link**: `/fullscreen?store=…` works without a `payload` param — reads the cached code,
  ATB triggers a fresh fetch on open, max brightness as today.
- **Launcher shortcuts** (long-press icon): "Сільпо", "АТБ" → same deep links.
- **Widget refresh**: whenever the app stores a new Silpo/ATB code, and at the end of the existing background task.
- Empty states: not set up → tile says so and taps open the app's cards tab.

## Non-goals

- ATB Data Matrix drawn on the widget (code is likely time-limited; Android widgets refresh ~30 min at best).
- iOS widget, widget configuration screen, resizable variants.
- Pinning the widget from inside the app (maybe later via `requestPinWidget`).

## Anti-goals

- A widget showing a code that is rejected at the till.
- Editing `android/` by hand — everything via app.json + config plugins (CNG).

## Approaches considered

1. **`expo-widgets` (official, SDK 58)** — Compose-based; no SVG/barcode rendering primitive and no documented
   Android tap deep link. Rejected: can't show the barcode, which is the main point.
2. **`react-native-android-widget`** — `SvgWidget` takes an SVG string (we already generate barcode SVGs via
   bwip-js), `clickAction: 'OPEN_URI'`, `requestWidgetUpdate`, own Expo config plugin. **Chosen** (Claude's call).
3. Hand-written Kotlin AppWidget via config plugin — full control, much more code to maintain. Rejected.

Shortcuts: no Expo module for static launcher shortcuts; a small local config plugin writing
`res/xml/shortcuts.xml` + the `<meta-data android.app.shortcuts>` entry (Claude's call; avoids a dependency).

## Constraints

- Requires a new APK (native module); not Expo Go.
- Widget render runs headless (task handler) — must read codes from secure storage without React hooks.
- Barcode SVG must be produced synchronously in the headless task (bwip-js generic `toSVG` already is).

## Left to the builder

- Exact widget layout/colors (use theme tokens: Silpo/ATB accents, dark surface, white code background).
- Where the "code saved" hook lives (likely `storage/secrets` setters or `useHomeCards.load`).
- Shortcut icons (reuse monochrome app icon if needed).
