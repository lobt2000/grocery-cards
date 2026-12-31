import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visiblePayload } from '../../src/hooks/fullscreenPayload';

test('visiblePayload never shows a code held for another store', () => {
  assert.equal(visiblePayload({ store: 'atb', payload: 'ATB-CODE' }, 'silpo'), null);
  assert.equal(visiblePayload({ store: 'atb', payload: 'ATB-CODE' }, 'atb'), 'ATB-CODE');
  assert.equal(visiblePayload(null, 'atb'), null);
});
