// Config plugin: links opened after Android killed the app in the background are not lost.
const { withMainActivity } = require('expo/config-plugins');
const { keepLatestIntent } = require('./mainActivityIntent');

/** @param {import('expo/config').ExpoConfig} config */
module.exports = (config) =>
  withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') throw new Error('withLatestIntent: expected a Kotlin MainActivity');
    cfg.modResults.contents = keepLatestIntent(cfg.modResults.contents);
    return cfg;
  });
