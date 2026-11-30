/**
 * Auth-failure detection and recovery for cloud pulls. Pure (no browser or
 * Supabase imports) so it can be unit tested; dependencies are injected.
 */

export const CLOUD_AUTH_FAILURE_MESSAGE =
  "Couldn't load your data from the cloud. Please log out and log in again.";
export const CLOUD_AUTH_EVENT = 'tt:cloud-auth-failure';

const AUTH_CODES = ['401', 'PGRST301', 'PGRST303'];

export function isAuthError(err) {
  if (!err) return false;
  if (err.isAuthFailure) return true;
  if (err.status === 401 || err.statusCode === 401) return true;
  if (AUTH_CODES.includes(String(err.code))) return true;
  const msg = String(err.message || err.error_description || '');
  return /JWT expired|Unauthorized|\b401\b|PGRST30[13]/i.test(msg);
}

function makeAuthFailure(reason, cause) {
  const e = new Error(`Cloud authentication failed (${reason})`);
  e.isAuthFailure = true;
  e.reason = reason;
  e.cause = cause;
  return e;
}

/**
 * Run a cloud pull. On an auth failure (error, no access token, or an empty
 * result while there is no access token) refresh the session once and retry.
 * If it still fails, call onFailure and throw an error with isAuthFailure=true.
 * Never returns a fabricated empty result for an auth failure.
 *
 * deps: { fetchFn, getAccessToken, refreshSession, onFailure }
 */
export async function pullWithAuthRecovery({ fetchFn, getAccessToken, refreshSession, onFailure }) {
  const attempt = async () => {
    if (!(await getAccessToken())) throw makeAuthFailure('no_access_token');
    let result;
    try {
      result = await fetchFn();
    } catch (err) {
      if (isAuthError(err)) throw makeAuthFailure('auth_error', err);
      throw err;
    }
    const empty = result == null || (Array.isArray(result) && result.length === 0);
    if (empty && !(await getAccessToken())) throw makeAuthFailure('empty_without_token');
    return result;
  };

  try {
    return await attempt();
  } catch (first) {
    if (!first.isAuthFailure) throw first;
    try {
      await refreshSession();
      return await attempt();
    } catch (second) {
      if (!second.isAuthFailure) throw second;
      try { onFailure?.(second); } catch (_) { /* ignore */ }
      throw second;
    }
  }
}
