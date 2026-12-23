// Pure builders for Android static launcher shortcuts (long-press the app icon).
// CommonJS so app.json can load the plugin without a build step.

/** @typedef {{ id: string; labelRes: string; label: string; uri: string }} Shortcut */

/** @type {Shortcut[]} */
const SHORTCUTS = [
  { id: 'silpo', labelRes: 'shortcut_silpo', label: 'Сільпо', uri: 'grocerycards://fullscreen?store=silpo' },
  { id: 'atb', labelRes: 'shortcut_atb', label: 'АТБ', uri: 'grocerycards://fullscreen?store=atb' },
];

/** @param {string} s */
const attr = (s) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * res/xml/shortcuts.xml content.
 * @param {string} pkg Android application id
 * @param {Shortcut[]} shortcuts
 * @returns {string}
 */
function buildShortcutsXml(pkg, shortcuts) {
  const items = shortcuts
    .map(
      (s) => `  <shortcut android:shortcutId="${attr(s.id)}" android:enabled="true" android:icon="@mipmap/ic_launcher" android:shortcutShortLabel="@string/${attr(s.labelRes)}">
    <intent android:action="android.intent.action.VIEW" android:data="${attr(s.uri)}" android:targetPackage="${attr(pkg)}" android:targetClass="${attr(pkg)}.MainActivity"/>
  </shortcut>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
${items}
</shortcuts>
`;
}

module.exports = { SHORTCUTS, buildShortcutsXml };
