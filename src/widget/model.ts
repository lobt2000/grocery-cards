/**
 * What the home-screen widget shows, as plain data. No react-native / expo imports:
 * this runs headless in the widget task and under node:test.
 */
import { t } from '../i18n/uk';
import { barRuns, encodeBarcode, isBarcodeFriendly } from '../util/barcode';
import type { TillStore } from '../util/tillSymbol';

/** Root of the app: the cards tab. */
export const CARDS_URI = 'grocerycards:///';

export function fullscreenUri(store: TillStore): string {
  return `grocerycards://fullscreen?store=${store}`;
}

/** Quiet zone each side, in modules (same as the in-app Barcode). */
const QUIET = 11;
/**
 * Bar height in viewBox units. The widget draws the SVG at its intrinsic width/height (AndroidSVG
 * renderToPicture + ImageView FIT_CENTER), so the root must carry them or it becomes a 512×512 square.
 */
const BAR_HEIGHT = 40;

/** 1D barcode as an SVG string for SvgWidget; null when a barcode wouldn't scan. */
export function barcodeSvg(value: string): string | null {
  if (!isBarcodeFriendly(value)) return null;
  const encoded = encodeBarcode(value);
  if (!encoded) return null;
  const modules = encoded.bits.length + QUIET * 2;
  const bars = barRuns(encoded.bits)
    .map(([x, w]) => `<rect x="${x + QUIET}" y="0" width="${w}" height="${BAR_HEIGHT}" fill="#000"/>`)
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${modules}" height="${BAR_HEIGHT}" viewBox="0 0 ${modules} ${BAR_HEIGHT}" preserveAspectRatio="none">` +
    `<rect x="0" y="0" width="${modules}" height="${BAR_HEIGHT}" fill="#fff"/>${bars}</svg>`
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * Absolute time of the last code refresh. Widget text doesn't tick between redraws,
 * so a relative "N хв тому" would go stale.
 */
export function formatUpdatedAt(ts: number | null, now: Date): string {
  if (ts == null || !Number.isFinite(ts)) return t.widget.updatedUnknown;
  const d = new Date(ts);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay(d, now)) return `оновлено о ${time}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, yesterday)) return `оновлено вчора о ${time}`;
  return `оновлено ${pad(d.getDate())}.${pad(d.getMonth() + 1)} о ${time}`;
}

export type WidgetModel = {
  silpo:
    | { kind: 'barcode'; svg: string; value: string; uri: string }
    | { kind: 'open'; uri: string }
    | { kind: 'empty'; uri: string };
  atb: { kind: 'ready'; updated: string; uri: string } | { kind: 'empty'; uri: string };
};

export function buildWidgetModel(input: {
  silpo: string | null;
  atb: string | null;
  atbUpdatedAt: number | null;
  now: Date;
}): WidgetModel {
  const silpoValue = input.silpo?.trim() ?? '';
  let silpo: WidgetModel['silpo'];
  if (!silpoValue) silpo = { kind: 'empty', uri: CARDS_URI };
  else {
    const svg = barcodeSvg(silpoValue);
    silpo = svg
      ? { kind: 'barcode', svg, value: silpoValue, uri: fullscreenUri('silpo') }
      : { kind: 'open', uri: fullscreenUri('silpo') };
  }
  const atb: WidgetModel['atb'] = input.atb?.trim()
    ? { kind: 'ready', updated: formatUpdatedAt(input.atbUpdatedAt, input.now), uri: fullscreenUri('atb') }
    : { kind: 'empty', uri: CARDS_URI };
  return { silpo, atb };
}
