import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepLatestIntent } from '../../plugins/mainActivityIntent';

const SRC = `package ua.personal.grocerycards

import android.os.Bundle

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }
}
`;

test('keepLatestIntent stores the new intent before React Native handles it', () => {
  const out = keepLatestIntent(SRC);
  assert.match(out, /^import android\.content\.Intent$/m);
  assert.match(out, /override fun onNewIntent\(intent: Intent\) \{\s+setIntent\(intent\)\s+super\.onNewIntent\(intent\)/);
  assert.equal(keepLatestIntent(out), out); // prebuild without --clean runs it again
});

test('keepLatestIntent fails loudly when the template changes', () => {
  assert.throws(() => keepLatestIntent('package x\n\nclass Other\n'), /MainActivity class not found/);
});
