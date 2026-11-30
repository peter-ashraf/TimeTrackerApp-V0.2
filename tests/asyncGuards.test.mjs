import test from 'node:test';
import assert from 'node:assert/strict';
import {
  withTimeout,
  isTimeoutError,
  createFetchWithTimeout,
  LOGIN_TIMEOUT_MESSAGE,
} from '../src/utils/asyncGuards.js';

const never = () => new Promise(() => {});

// Behaves like fetch on a dead connection: never answers, rejects on abort.
const hangingFetch = (_input, init) => new Promise((_, reject) => {
  const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
  if (init.signal.aborted) return reject(abortError());
  init.signal.addEventListener('abort', () => reject(abortError()));
});

test('withTimeout resolves with the value when the promise settles in time', async () => {
  assert.equal(await withTimeout(Promise.resolve(42), 50), 42);
  assert.equal(await withTimeout(7, 50), 7); // plain values are accepted
});

test('withTimeout passes through the original rejection', async () => {
  const boom = new Error('boom');
  await assert.rejects(withTimeout(Promise.reject(boom), 50), (err) => {
    assert.equal(err, boom);
    assert.ok(!isTimeoutError(err));
    return true;
  });
});

test('withTimeout rejects a hung promise with isTimeout and the given message', async () => {
  const started = Date.now();
  await assert.rejects(withTimeout(never(), 20, LOGIN_TIMEOUT_MESSAGE), (err) => {
    assert.ok(isTimeoutError(err));
    assert.equal(err.message, 'Login timed out. Check your connection and try again.');
    return true;
  });
  assert.ok(Date.now() - started < 1000);
});

test('withTimeout clears its timer so it does not keep the process alive', async () => {
  // If the timer were left running, node:test would still finish, but a late
  // rejection would be unhandled. Wait past the timeout to make sure nothing fires.
  await withTimeout(Promise.resolve('ok'), 10);
  await new Promise((r) => setTimeout(r, 30));
});

test('isTimeoutError is false for null and ordinary errors', () => {
  assert.equal(isTimeoutError(null), false);
  assert.equal(isTimeoutError(new Error('x')), false);
});

test('createFetchWithTimeout aborts a request that never answers', async () => {
  let seenSignal;
  const f = createFetchWithTimeout((input, init) => {
    seenSignal = init.signal;
    return hangingFetch(input, init);
  }, 20);
  await assert.rejects(f('https://x/auth/v1/token', { method: 'POST' }), { name: 'AbortError' });
  assert.ok(seenSignal.aborted);
});

test('createFetchWithTimeout returns the response and keeps other init fields', async () => {
  let seenInit;
  const okFetch = async (input, init) => {
    seenInit = init;
    return { ok: true, url: input };
  };
  const f = createFetchWithTimeout(okFetch, 1000);
  const res = await f('https://x/rest/v1/profiles', { method: 'GET', headers: { a: '1' } });
  assert.deepEqual(res, { ok: true, url: 'https://x/rest/v1/profiles' });
  assert.equal(seenInit.method, 'GET');
  assert.deepEqual(seenInit.headers, { a: '1' });
  assert.ok(seenInit.signal, 'a timeout signal is always attached');
});

test('createFetchWithTimeout still honours a caller-supplied signal', async () => {
  const caller = new AbortController();
  const f = createFetchWithTimeout(hangingFetch, 10000);
  const p = f('https://x', { signal: caller.signal });
  caller.abort();
  await assert.rejects(p, { name: 'AbortError' });
});

test('createFetchWithTimeout also times out when the caller gave a signal (AbortSignal.any)', async (t) => {
  if (typeof AbortSignal.any !== 'function') return t.skip('AbortSignal.any not available');
  const caller = new AbortController();
  const f = createFetchWithTimeout(hangingFetch, 20);
  await assert.rejects(f('https://x', { signal: caller.signal }), { name: 'AbortError' });
  assert.equal(caller.signal.aborted, false, 'the caller signal itself is not aborted');
});

test('createFetchWithTimeout propagates a synchronous fetch error as a rejection', async () => {
  const f = createFetchWithTimeout(() => { throw new TypeError('Failed to fetch'); }, 1000);
  await assert.rejects(f('https://x'), { name: 'TypeError', message: 'Failed to fetch' });
});
