import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidEan13 } from '../../src/util/barcode';
import {
  barcodeSvg,
  buildWidgetModel,
  CARDS_URI,
  formatUpdatedAt,
  fullscreenUri,
} from '../../src/widget/model';

const EAN = '4820000000000';
const LONG = 'x'.repeat(40);
const NOW = new Date(2026, 11, 23, 18, 0);

test('fullscreenUri builds the store deep link', () => {
  assert.equal(fullscreenUri('atb'), 'grocerycards://fullscreen?store=atb');
  assert.equal(fullscreenUri('silpo'), 'grocerycards://fullscreen?store=silpo');
});

test('barcodeSvg draws EAN-13 bars on white with quiet zones', () => {
  assert.ok(isValidEan13(EAN));
  const svg = barcodeSvg(EAN);
  assert.ok(svg);
  assert.match(svg, /^<svg[^>]*viewBox="0 0 117 40"/); // 95 modules + 2×11 quiet
  assert.match(svg, /preserveAspectRatio="none"/);
  // The widget renders the SVG at its intrinsic size (no viewBox-only 512×512 square fallback).
  assert.match(svg, /^<svg[^>]* width="117" height="40"/);
  assert.match(svg, /fill="#fff"/);
  assert.ok((svg.match(/<rect/g) ?? []).length > 20);
});

test('barcodeSvg returns null for values that are not barcode-friendly', () => {
  assert.equal(barcodeSvg(LONG), null);
  assert.equal(barcodeSvg(''), null);
});

test('formatUpdatedAt: today, yesterday, older, unknown', () => {
  assert.equal(formatUpdatedAt(new Date(2026, 11, 23, 14, 32).getTime(), NOW), 'оновлено о 14:32');
  assert.equal(formatUpdatedAt(new Date(2026, 11, 22, 21, 5).getTime(), NOW), 'оновлено вчора о 21:05');
  assert.equal(formatUpdatedAt(new Date(2026, 11, 20, 9, 5).getTime(), NOW), 'оновлено 20.12 о 09:05');
  assert.equal(formatUpdatedAt(null, NOW), 'оновлено: невідомо');
});

test('buildWidgetModel: Silpo barcode / open / empty', () => {
  const base = { atb: null, atbUpdatedAt: null, now: NOW };
  const bar = buildWidgetModel({ ...base, silpo: EAN }).silpo;
  assert.equal(bar.kind, 'barcode');
  assert.equal(bar.uri, fullscreenUri('silpo'));
  if (bar.kind === 'barcode') assert.equal(bar.value, EAN);

  assert.deepEqual(buildWidgetModel({ ...base, silpo: LONG }).silpo, {
    kind: 'open',
    uri: fullscreenUri('silpo'),
  });
  assert.deepEqual(buildWidgetModel({ ...base, silpo: null }).silpo, { kind: 'empty', uri: CARDS_URI });
});

test('buildWidgetModel: ATB ready with time, unknown time, empty', () => {
  const base = { silpo: null, now: NOW };
  assert.deepEqual(
    buildWidgetModel({ ...base, atb: 'CODE', atbUpdatedAt: new Date(2026, 11, 23, 14, 32).getTime() }).atb,
    { kind: 'ready', updated: 'оновлено о 14:32', uri: fullscreenUri('atb') },
  );
  assert.deepEqual(buildWidgetModel({ ...base, atb: 'CODE', atbUpdatedAt: null }).atb, {
    kind: 'ready',
    updated: 'оновлено: невідомо',
    uri: fullscreenUri('atb'),
  });
  assert.deepEqual(buildWidgetModel({ ...base, atb: null, atbUpdatedAt: null }).atb, {
    kind: 'empty',
    uri: CARDS_URI,
  });
});

test('buildWidgetModel: a real ATB code shows its validity', () => {
  const code = `atb-qr|${'A'.repeat(172)}|${new Date(2027, 5, 28, 12, 0).getTime() / 1000}|12A3B4`;
  const { atb } = buildWidgetModel({ silpo: null, atb: code, atbUpdatedAt: null, now: NOW });
  assert.deepEqual(atb, { kind: 'ready', updated: 'діє до 28.06.2027', uri: fullscreenUri('atb') });
});
