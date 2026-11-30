// Regression test for the "Logging in..." hang: shows, with the real
// @supabase/auth-js client, why the onAuthStateChange callback in
// SupabaseAuthContext must not await a Supabase call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { GoTrueClient } = require('@supabase/auth-js');

const STORAGE_KEY = 'sb-test-auth-token';

const makeClient = () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };
  // A valid session that is not close to expiry: _recoverAndRefresh() then
  // emits SIGNED_IN while it holds the auth lock (what happens in the browser
  // each time the window becomes visible again).
  mem.set(STORAGE_KEY, JSON.stringify({
    access_token: 'a', refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'u1', email: 'u1@example.com' },
  }));
  return new GoTrueClient({
    url: 'https://example.invalid/auth/v1',
    storageKey: STORAGE_KEY,
    storage,
    persistSession: true,
    autoRefreshToken: false,
    fetch: async () => { throw new Error('network disabled in tests'); },
  });
};

const settlesWithin = (promise, ms) => Promise.race([
  promise.then(() => true, () => true),
  new Promise((resolve) => setTimeout(() => resolve(false), ms)),
]);

// Same as GoTrueClient#_onVisibilityChanged(false).
const recoverOnVisible = (client) => client._acquireLock(-1, () => client._recoverAndRefresh());

test('deferred SIGNED_IN work (setTimeout) does not block later auth calls', async () => {
  const client = makeClient();
  await client.initialize();
  let profileLoads = 0;
  client.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN') {
      setTimeout(async () => { await client.getSession(); profileLoads += 1; }, 0);
    }
  });
  await new Promise((r) => setTimeout(r, 10));

  assert.ok(await settlesWithin(recoverOnVisible(client), 500), 'session recovery finished');
  assert.ok(await settlesWithin(client.getSession(), 500), 'getSession still answers');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(profileLoads, 1);
});

test('hazard: awaiting getSession inside the callback deadlocks the client', async (t) => {
  const client = makeClient();
  await client.initialize();
  client.onAuthStateChange(async (event) => {
    if (event === 'SIGNED_IN') await client.getSession(); // what a profiles query does
  });
  await new Promise((r) => setTimeout(r, 10));

  const recovered = await settlesWithin(recoverOnVisible(client), 300);
  const later = await settlesWithin(client.getSession(), 300);
  // Diagnostic only, so a supabase-js upgrade that removes the hazard does not
  // fail the suite. With @supabase/auth-js 2.97 both hang.
  t.diagnostic(`recovery settled: ${recovered}, later getSession settled: ${later}`);
});
