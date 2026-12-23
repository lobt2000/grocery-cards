// Config plugin: static Android launcher shortcuts → fullscreen Silpo / ATB codes.
const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withStringsXml,
} = require('expo/config-plugins');
const { SHORTCUTS, buildShortcutsXml } = require('./shortcutsXml');

const META_NAME = 'android.app.shortcuts';

/** @param {import('expo/config').ExpoConfig} config */
function withLauncherShortcuts(config) {
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkg = cfg.android?.package;
      if (!pkg) throw new Error('withLauncherShortcuts: android.package is required');
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'shortcuts.xml'), buildShortcutsXml(pkg, SHORTCUTS));
      return cfg;
    },
  ]);

  config = withStringsXml(config, (cfg) => {
    for (const s of SHORTCUTS) {
      cfg.modResults = AndroidConfig.Strings.setStringItem(
        [AndroidConfig.Resources.buildResourceItem({ name: s.labelRes, value: s.label })],
        cfg.modResults,
      );
    }
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    const meta = (activity['meta-data'] ??= []);
    if (!meta.some((m) => m.$['android:name'] === META_NAME)) {
      meta.push({ $: { 'android:name': META_NAME, 'android:resource': '@xml/shortcuts' } });
    }
    return cfg;
  });

  return config;
}

module.exports = withLauncherShortcuts;
