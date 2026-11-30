/**
 * Pure helpers for carrying cached data across cache version bumps.
 * Kept free of browser globals so it can be unit tested with node:test.
 */

// Entries that are cheap to rebuild and safe to drop on a version change.
// Everything else (payPeriods, currentPeriod, timeEntries, ...) is treated as
// user data and carried over to the new version instead of being deleted.
export const DERIVED_CACHE_KEYS = ['dashboardStats'];

/**
 * Decide what to do with one raw cache entry on a version mismatch.
 * Returns { action: 'keep' | 'migrate' | 'remove', raw? }.
 */
export function planCacheEntryMigration(name, raw, currentVersion, derivedKeys = DERIVED_CACHE_KEYS) {
  if (!raw) return { action: 'keep' };

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    return { action: 'remove' }; // corrupted, unrecoverable
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { action: 'remove' };
  }
  if (parsed.version === currentVersion) return { action: 'keep' };
  if (derivedKeys.includes(name)) return { action: 'remove' };
  if (!('data' in parsed) || parsed.data === undefined || parsed.data === null) {
    return { action: 'remove' };
  }

  return { action: 'migrate', raw: JSON.stringify({ ...parsed, version: currentVersion }) };
}

/**
 * Migrate every prefixed key in a Storage-like object (getItem/setItem/removeItem/key/length).
 * Returns { migrated: string[], removed: string[] }.
 */
export function migrateCacheStorage(storage, prefix, currentVersion, derivedKeys = DERIVED_CACHE_KEYS) {
  const result = { migrated: [], removed: [] };
  const keys = [];
  for (let i = 0; i < storage.length; i += 1) {
    const k = storage.key(i);
    if (k && k.startsWith(prefix)) keys.push(k);
  }

  keys.forEach((key) => {
    const plan = planCacheEntryMigration(
      key.slice(prefix.length),
      storage.getItem(key),
      currentVersion,
      derivedKeys
    );
    if (plan.action === 'migrate') {
      storage.setItem(key, plan.raw);
      result.migrated.push(key);
    } else if (plan.action === 'remove') {
      storage.removeItem(key);
      result.removed.push(key);
    }
  });

  return result;
}
