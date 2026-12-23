import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visiblePayload } from '../../src/hooks/fullscreenPayload';

test('visiblePayload never shows a code held for another store', () => {
  assert.equal(visiblePayload({ store: 'atb', payload: 'ATB-CODE' }, 'silpo', undefined), null);
  assert.equal(visiblePayload({ store: 'atb', payload: 'ATB-CODE' }, 'silpo', '4820000000000'), '4820000000000');
});

test('visiblePayload prefers the loaded code for this store over the route param', () => {
  assert.equal(visiblePayload({ store: 'atb', payload: 'FRESH' }, 'atb', 'OLD'), 'FRESH');
  assert.equal(visiblePayload(null, 'atb', 'OLD'), 'OLD');
  assert.equal(visiblePayload(null, 'atb', ''), null);
});
