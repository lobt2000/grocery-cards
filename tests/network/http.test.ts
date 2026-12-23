/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AuthError,
  HttpError,
  createAttemptTracker,
  createTokenSession,
  expiresAtFrom,
  fetchWithAuth,
  isExpiring,
  jwtExpiresAt,
  singleFlight,
  type TokenState,
} from '../../src/util/http';

test('expiry math', () => {
  assert.equal(expiresAtFrom(3600, 1000), 3_601_000);
  assert.equal(expiresAtFrom('60', 0), 60_000);
  assert.equal(expiresAtFrom(undefined, 0), null);
  assert.equal(expiresAtFrom(0, 0), null);
  assert.equal(isExpiring(null, 0), false);
  assert.equal(isExpiring(61_000, 0), false);
  assert.equal(isExpiring(60_000, 0), true);
  const jwt = `x.${Buffer.from(JSON.stringify({ exp: 100 })).toString('base64url')}.y`;
  assert.equal(jwtExpiresAt(jwt), 100_000);
  assert.equal(jwtExpiresAt('opaque'), null);
});

test('singleFlight shares the in-flight promise and resets afterwards', async () => {
  let calls = 0;
  const run = singleFlight(async () => ++calls);
  assert.deepEqual(await Promise.all([run(), run()]), [1, 1]);
  assert.equal(await run(), 2);
});

function fakeSession(
  initial: Partial<TokenState>,
  request: (refreshToken: string) => Promise<string>,
) {
  const state: TokenState = { bearer: 'old', refreshToken: 'r', expiresAt: 0, ...initial };
  const session = createTokenSession<string>({
    read: async () => ({ ...state }),
    request,
    save: async (bearer) => {
      state.bearer = bearer;
      state.expiresAt = Date.now() + 3_600_000;
    },
    clear: async () => {
      state.bearer = state.refreshToken = state.expiresAt = null;
    },
  });
  return { state, session };
}

test('expiring token is refreshed once for concurrent callers', async () => {
  let calls = 0;
  const { session } = fakeSession({}, async () => `new${++calls}`);
  assert.deepEqual(await Promise.all([session.getToken(), session.getToken()]), ['new1', 'new1']);
  // A late 401 for the old token reuses the new one instead of refreshing again.
  assert.equal(await session.forceRefresh('old'), 'new1');
  assert.equal(calls, 1);
});

test('rejected refresh clears tokens, transient failure keeps them', async () => {
  const dead = fakeSession({}, async () => {
    throw new HttpError('bad', 400);
  });
  assert.equal(await dead.session.getToken(), null);
  const offline = fakeSession({}, async () => {
    throw new Error('offline');
  });
  assert.equal(await offline.session.getToken(), 'old');
});

test('logout during a refresh wins', async () => {
  const fake = fakeSession({}, async () => {
    fake.state.bearer = fake.state.refreshToken = null;
    return 'new';
  });
  assert.equal(await fake.session.getToken(), null);
});

test('fetchWithAuth retries once on 401, then throws AuthError', async (t) => {
  const seen: string[] = [];
  let accept = 'Bearer new';
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).Authorization;
    seen.push(auth);
    return new Response('', { status: auth === accept ? 200 : 401 });
  });
  const { session } = fakeSession({ expiresAt: null }, async () => 'new');
  const res = await fetchWithAuth(session, 'https://x.test', {}, { service: 'X' });
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ['Bearer old', 'Bearer new']);

  accept = 'never';
  await assert.rejects(fetchWithAuth(session, 'https://x.test', {}, { service: 'X' }), AuthError);
});

test('attempt tracker', () => {
  const none = createAttemptTracker();
  none.fail('a', new Error('x'));
  none.fail('b', new Error('y'));
  assert.throws(() => none.assertAnySucceeded(), /a: x \| b: y/);

  const auth = createAttemptTracker();
  auth.fail('a', new AuthError('expired'));
  assert.throws(() => auth.assertAnySucceeded(), AuthError);

  const some = createAttemptTracker();
  some.ok();
  some.fail('a', new Error('x'));
  some.assertAnySucceeded();
});
