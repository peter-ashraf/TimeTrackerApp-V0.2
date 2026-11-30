import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTime, resolveProfileField, resolveWorkFields,
  loadLocalWorkFields, saveLocalWorkFields, isWorkFieldsPending, setWorkFieldsPending,
} from '../src/utils/profilePrefs.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const brk = (o) => resolveProfileField({ fallback: '13:00', normalize: normalizeTime, ...o });

test('normalizeTime', () => {
  assert.equal(normalizeTime('13:30:00'), '13:30');
  assert.equal(normalizeTime('9:05'), '09:05');
  assert.equal(normalizeTime('13:30:00+00'), '13:30');
  assert.equal(normalizeTime('25:00'), null);
  assert.equal(normalizeTime(null), null);
  assert.equal(normalizeTime(''), null);
});

test('cloud value wins over unpending local', () => {
  assert.deepEqual(brk({ cloud: '13:30:00', local: '13:00' }), { value: '13:30', pushToCloud: false, source: 'cloud' });
});

test('pending local wins and is pushed', () => {
  assert.deepEqual(brk({ cloud: '13:30', local: '14:00', localPending: true }), { value: '14:00', pushToCloud: true, source: 'local' });
});

test('null cloud never overwrites local', () => {
  assert.equal(brk({ cloud: null, local: '13:30' }).value, '13:30');
  assert.equal(brk({ cloud: undefined, local: '13:30' }).pushToCloud, true);
});

test('default only when nothing known', () => {
  assert.deepEqual(brk({ cloud: null, local: null }), { value: '13:00', pushToCloud: false, source: 'default' });
});

test('resolveWorkFields: partial cloud row keeps local, cloud break wins', () => {
  const r = resolveWorkFields({
    cloudProfile: { break_start_time: '13:30:00', daily_hours: null },
    local: { dailyHours: 8, breakStartTime: '13:00' },
  });
  assert.equal(r.fields.breakStartTime, '13:30');
  assert.equal(r.fields.dailyHours, 8);
  assert.equal(r.fields.monthlyHours, 187);
  assert.equal(r.pushToCloud, true); // dailyHours local-only
});

test('local storage round trip and pending flag', () => {
  const s = mem();
  assert.equal(loadLocalWorkFields('u1', s), null);
  saveLocalWorkFields('u1', { breakStartTime: '13:30', dailyHours: 9 }, s);
  const l = loadLocalWorkFields('u1', s);
  assert.equal(l.breakStartTime, '13:30');
  assert.ok(l.updatedAt > 0);
  assert.equal(isWorkFieldsPending('u1', s), false);
  setWorkFieldsPending('u1', true, s);
  assert.equal(isWorkFieldsPending('u1', s), true);
  setWorkFieldsPending('u1', false, s);
  assert.equal(isWorkFieldsPending('u1', s), false);
});

test('resolveWorkFields reports sources; hasRealWorkFields ignores pure defaults', async () => {
  const { resolveWorkFields, hasRealWorkFields } = await import('../src/utils/profilePrefs.js');
  const defaults = resolveWorkFields({ cloudProfile: { employee_type: null, break_start_time: null }, local: null });
  assert.equal(defaults.sources.breakStartTime, 'default');
  assert.equal(hasRealWorkFields(defaults), false);
  // Only daily_hours came from the cloud: still worth persisting locally.
  const partial = resolveWorkFields({ cloudProfile: { employee_type: null, break_start_time: null, daily_hours: 8 }, local: null });
  assert.equal(partial.sources.dailyHours, 'cloud');
  assert.equal(partial.fields.dailyHours, 8);
  assert.equal(hasRealWorkFields(partial), true);
  const fromLocal = resolveWorkFields({ cloudProfile: null, local: { breakStartTime: '13:30' } });
  assert.equal(fromLocal.sources.breakStartTime, 'local');
  assert.equal(hasRealWorkFields(fromLocal), true);
});

test('isProfileSaveConfirmed', async () => {
  const { isProfileSaveConfirmed } = await import('../src/utils/profilePrefs.js');
  assert.equal(isProfileSaveConfirmed(null), false);
  assert.equal(isProfileSaveConfirmed(undefined), false);
  assert.equal(isProfileSaveConfirmed({ id: 'u' }), true);
  assert.equal(isProfileSaveConfirmed({ id: 'u', _droppedColumns: [] }), true);
  assert.equal(isProfileSaveConfirmed({ id: 'u', _droppedColumns: ['break_start_time'] }), false);
});
