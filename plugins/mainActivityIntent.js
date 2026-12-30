// Pure source edit for MainActivity.kt. CommonJS so app.json can load the plugin without a build step.

const MARK = 'override fun onNewIntent(';

/**
 * Android may kill the app in the background and keep its task. A shortcut / widget link then
 * restarts the activity with its OLD intent and delivers the link through onNewIntent before
 * JavaScript runs, so React Native drops it and Home opens instead of the code. Keeping the newest
 * intent makes `Linking.getInitialURL()` return the link.
 * @param {string} src MainActivity.kt
 * @returns {string}
 */
function keepLatestIntent(src) {
  if (src.includes(MARK)) return src;
  const cls = src.match(/class MainActivity\s*:\s*ReactActivity\(\)\s*\{\r?\n/);
  if (!cls) throw new Error('withLatestIntent: MainActivity class not found');
  const at = cls.index + cls[0].length;
  const method = `  ${MARK}intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }

`;
  const withMethod = src.slice(0, at) + method + src.slice(at);
  return /^import android\.content\.Intent$/m.test(withMethod)
    ? withMethod
    : withMethod.replace(/^(package .*\r?\n)/m, '$1\nimport android.content.Intent\n');
}

module.exports = { keepLatestIntent };
