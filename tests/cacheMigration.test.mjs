import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateCacheStorage, planCacheEntryMigration } from '../src/utils/cacheMigration.js';

const makeStorage = (init) => {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
};
const entry = (data, version) => JSON.stringify({ data, timestamp: 1, version });

test('data keys are carried over to the new version, not deleted', () => {
  const periods = [{ id: 'a' }];
  const s = makeStorage({
    tt_cache_payPeriods: entry(periods, '2.0.0'),
    tt_cache_currentPeriod: entry('a', '2.0.0'),
    tt_cache_timeEntries: entry([{ date: '2026-01-01' }], '1.0.0'),
    other_key: 'untouched',
  });
  const r = migrateCacheStorage(s, 'tt_cache_', '2.1.1');
  assert.equal(r.migrated.length, 3);
  assert.equal(r.removed.length, 0);
  const p = JSON.parse(s.getItem('tt_cache_payPeriods'));
  assert.equal(p.version, '2.1.1');
  assert.deepEqual(p.data, periods);
  assert.equal(p.timestamp, 1);
  assert.equal(s.getItem('other_key'), 'untouched');
});

test('current-version entries are untouched', () => {
  const raw = entry([1], '2.1.1');
  assert.deepEqual(planCacheEntryMigration('payPeriods', raw, '2.1.1'), { action: 'keep' });
});

test('derived and corrupted entries are dropped', () => {
  const s = makeStorage({
    tt_cache_dashboardStats: entry({ a: 1 }, '1.0.0'),
    tt_cache_broken: '{not json',
    tt_cache_nodata: JSON.stringify({ version: '1.0.0' }),
  });
  const r = migrateCacheStorage(s, 'tt_cache_', '2.1.1');
  assert.equal(r.migrated.length, 0);
  assert.equal(s.length, 0);
});

test('unknown future user-data keys are migrated too', () => {
  assert.equal(planCacheEntryMigration('somethingNew', entry({ x: 1 }, '0.1'), '2.1.1').action, 'migrate');
});
