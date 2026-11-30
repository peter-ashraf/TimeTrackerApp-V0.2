/**
 * Small timeout helpers for auth and network calls. Pure (no browser or
 * Supabase imports) so they can be unit tested with node:test.
 */

export const LOGIN_TIMEOUT_MESSAGE = 'Login timed out. Check your connection and try again.';

/**
 * Resolve or reject like `promise`, but reject with an error that has
 * `isTimeout = true` if it has not settled after `ms` milliseconds.
 * The timer is always cleared. The original promise is not cancelled.
 */
export function withTimeout(promise, ms, message = 'Operation timed out') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(message);
      err.isTimeout = true;
      reject(err);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

export const isTimeoutError = (err) => !!(err && err.isTimeout);

/**
 * Wrap a fetch implementation so that a request without its own AbortSignal
 * is aborted after `ms` milliseconds. Requests that pass a signal keep it; when
 * AbortSignal.any exists the timeout is combined with it.
 *
 * supabase-js has no request timeout of its own, so a token refresh that never
 * answers would otherwise hold the auth lock (and block every later auth call)
 * until the browser gives up on the socket.
 */
export function createFetchWithTimeout(fetchImpl, ms) {
  return (input, init = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    let signal = controller.signal;
    if (init.signal) {
      signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([init.signal, controller.signal])
        : init.signal;
    }
    // The timer is left running after the response arrives so a body that
    // never finishes streaming is aborted too; aborting a finished request is
    // a no-op.
    return Promise.resolve()
      .then(() => fetchImpl(input, { ...init, signal }))
      .catch((err) => {
        clearTimeout(timer);
        throw err;
      });
  };
}
