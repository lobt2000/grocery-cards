import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildShortcutsXml, SHORTCUTS } from '../../plugins/shortcutsXml';

const PKG = 'ua.personal.grocerycards';

test('buildShortcutsXml emits one VIEW shortcut per store aimed at MainActivity', () => {
  const xml = buildShortcutsXml(PKG, SHORTCUTS);
  assert.match(xml, /^<\?xml version="1.0" encoding="utf-8"\?>\s*<shortcuts xmlns:android=/);
  assert.match(xml, /android:shortcutId="silpo"/);
  assert.match(xml, /android:shortcutId="atb"/);
  assert.match(xml, /android:shortcutShortLabel="@string\/shortcut_atb"/);
  assert.match(xml, /android:data="grocerycards:\/\/fullscreen\?store=atb"/);
  assert.match(xml, /android:data="grocerycards:\/\/fullscreen\?store=silpo"/);
  assert.match(xml, /android:action="android.intent.action.VIEW"/);
  assert.match(xml, /android:targetPackage="ua.personal.grocerycards"/);
  assert.match(xml, /android:targetClass="ua.personal.grocerycards.MainActivity"/);
  assert.equal((xml.match(/<shortcut /g) ?? []).length, 2);
});

test('buildShortcutsXml escapes & in URIs', () => {
  const xml = buildShortcutsXml(PKG, [{ id: 'x', labelRes: 'l', label: 'L', uri: 'a://b?c=1&d=2' }]);
  assert.match(xml, /android:data="a:\/\/b\?c=1&amp;d=2"/);
});

test('SHORTCUTS labels are the store names', () => {
  assert.deepEqual(
    SHORTCUTS.map((s) => [s.id, s.labelRes, s.label]),
    [
      ['silpo', 'shortcut_silpo', 'Сільпо'],
      ['atb', 'shortcut_atb', 'АТБ'],
    ],
  );
});
