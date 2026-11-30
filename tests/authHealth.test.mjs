import test from 'node:test';
import assert from 'node:assert/strict';
import { isAuthError, pullWithAuthRecovery } from '../src/utils/authHealth.js';

test('isAuthError detects 401, PGRST301/303, JWT expired', () => {
  assert.ok(isAuthError({ status: 401 }));
  assert.ok(isAuthError({ code: '401' }));
  assert.ok(isAuthError({ code: 'PGRST301' }));
  assert.ok(isAuthError({ code: 'PGRST303' }));
  assert.ok(isAuthError({ message: 'JWT expired' }));
  assert.ok(isAuthError(new Error('Unauthorized - session expired')));
  assert.ok(!isAuthError(new Error('Request timed out')));
  assert.ok(!isAuthError({ code: 'PGRST116' }));
  assert.ok(!isAuthError(null));
});

const deps = (over = {}) => ({
  fetchFn: async () => [{ id: 1 }],
  getAccessToken: async () => 'tok',
  refreshSession: async () => {},
  onFailure: () => {},
  ...over,
});

test('healthy pull returns data without refreshing', async () => {
  let refreshed = 0;
  const r = await pullWithAuthRecovery(deps({ refreshSession: async () => { refreshed++; } }));
  assert.deepEqual(r, [{ id: 1 }]);
  assert.equal(refreshed, 0);
});

test('auth error then success after one refresh', async () => {
  let calls = 0, refreshed = 0;
  const r = await pullWithAuthRecovery(deps({
    fetchFn: async () => { if (calls++ === 0) throw { code: 'PGRST301' }; return [{ id: 2 }]; },
    refreshSession: async () => { refreshed++; },
  }));
  assert.deepEqual(r, [{ id: 2 }]);
  assert.equal(refreshed, 1);
});

test('persistent auth failure reports, throws and never returns []', async () => {
  let failed = 0, refreshed = 0;
  await assert.rejects(
    pullWithAuthRecovery(deps({
      fetchFn: async () => { throw new Error('JWT expired'); },
      refreshSession: async () => { refreshed++; },
      onFailure: () => { failed++; },
    })),
    (e) => e.isAuthFailure === true
  );
  assert.equal(refreshed, 1);
  assert.equal(failed, 1);
});

test('no access token is an auth failure, empty result without token too', async () => {
  await assert.rejects(pullWithAuthRecovery(deps({ getAccessToken: async () => null })), (e) => e.isAuthFailure);
  let n = 0;
  await assert.rejects(
    pullWithAuthRecovery(deps({
      fetchFn: async () => [],
      getAccessToken: async () => (n++ === 0 ? 'tok' : null), // token vanishes before the empty result is trusted
    })),
    (e) => e.isAuthFailure
  );
});

test('empty result with a valid token is legitimate', async () => {
  assert.deepEqual(await pullWithAuthRecovery(deps({ fetchFn: async () => [] })), []);
});

test('non-auth errors pass through without refresh', async () => {
  let refreshed = 0;
  await assert.rejects(
    pullWithAuthRecovery(deps({ fetchFn: async () => { throw new Error('boom'); }, refreshSession: async () => { refreshed++; } })),
    /boom/
  );
  assert.equal(refreshed, 0);
});
