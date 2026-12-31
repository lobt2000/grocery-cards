// Config plugin: Android 11+ hides other apps unless they are declared. Needed to open the official
// Сільпо and АТБ apps (their till codes can't be made here, see src/till/officialApps.ts).
const { withAndroidManifest } = require('expo/config-plugins');

const PACKAGES = ['ua.silpo.android', 'com.atb.atbmarket'];

/** @param {import('expo/config').ExpoConfig} config */
module.exports = (config) =>
  withAndroidManifest(config, (cfg) => {
    const queries = (cfg.modResults.manifest.queries ??= []);
    const declared = new Set(queries.flatMap((q) => (q.package ?? []).map((p) => p.$['android:name'])));
    const missing = PACKAGES.filter((p) => !declared.has(p));
    if (missing.length) queries.push({ package: missing.map((p) => ({ $: { 'android:name': p } })) });
    return cfg;
  });
