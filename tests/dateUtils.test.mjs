import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import {
  getLocalDateString,
  getTodayShiftStatus,
  getCheckInBlockReason,
} from '../src/utils/dateUtils.js';

test('getLocalDateString formats local calendar date with zero-padding', () => {
  assert.equal(getLocalDateString(new Date(2026, 0, 5, 0, 1, 0)), '2026-01-05');
  assert.equal(getLocalDateString(new Date(2026, 11, 23, 23, 59, 59)), '2026-12-23');
  assert.equal(getLocalDateString('2026-12-23'), '2026-12-23');
  assert.equal(getLocalDateString('invalid-date'), '');
});

test('getLocalDateString uses local timezone (Egypt UTC+2) at 00:59 AM instead of UTC yesterday', () => {
  const moduleUrl = pathToFileURL(path.resolve('src/utils/dateUtils.js')).href;
  const script = `
    import { getLocalDateString } from ${JSON.stringify(moduleUrl)};
    // 2026-12-22T22:59:00Z === 2026-12-23 00:59:00 in Africa/Cairo (UTC+2)
    const afterMidnightCairo = new Date('2026-12-22T22:59:00Z');
    const utcDate = afterMidnightCairo.toISOString().split('T')[0];
    const localDate = getLocalDateString(afterMidnightCairo);
    // 2026-12-22T21:59:00Z === 2026-12-22 23:59:00 in Africa/Cairo (UTC+2)
    const beforeMidnightCairo = new Date('2026-12-22T21:59:00Z');
    const beforeLocal = getLocalDateString(beforeMidnightCairo);
    console.log(JSON.stringify({ utcDate, localDate, beforeLocal }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: 'Africa/Cairo' },
    encoding: 'utf8',
  });
  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.utcDate, '2026-12-22');
  assert.equal(parsed.localDate, '2026-12-23');
  assert.equal(parsed.beforeLocal, '2026-12-22');
});

test('getLocalDateString uses local timezone (UTC-5) late at night instead of UTC tomorrow', () => {
  const moduleUrl = pathToFileURL(path.resolve('src/utils/dateUtils.js')).href;
  const script = `
    import { getLocalDateString } from ${JSON.stringify(moduleUrl)};
    // 2026-12-23T02:30:00Z === 2026-12-22 21:30:00 in America/New_York (UTC-5)
    const lateNightNY = new Date('2026-12-23T02:30:00Z');
    console.log(JSON.stringify({
      utcDate: lateNightNY.toISOString().split('T')[0],
      localDate: getLocalDateString(lateNightNY),
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: 'America/New_York' },
    encoding: 'utf8',
  });
  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.utcDate, '2026-12-23');
  assert.equal(parsed.localDate, '2026-12-22');
});

test('getTodayShiftStatus & getCheckInBlockReason enforce post-checkout lock', () => {
  // State A: no entry or empty intervals -> check-in allowed
  assert.deepEqual(getTodayShiftStatus(null), {
    intervals: [],
    isCheckedIn: false,
    isShiftCompleted: false,
    canCheckIn: true,
  });
  assert.equal(getCheckInBlockReason(null), null);
  assert.equal(getCheckInBlockReason({ date: '2026-12-23', intervals: [] }), null);
  assert.equal(getCheckInBlockReason({ date: '2026-12-23', intervals: '[]' }), null);

  // State B: active open interval -> already checked in
  const active = getTodayShiftStatus({
    date: '2026-12-23',
    intervals: [{ in: '09:00:00', out: null }],
  });
  assert.equal(active.isCheckedIn, true);
  assert.equal(active.isShiftCompleted, false);
  assert.equal(active.canCheckIn, false);
  assert.equal(getCheckInBlockReason({ intervals: [{ in: '09:00:00', out: null }] }), 'already_checked_in');

  // State B with prior completed break interval and an open resumed interval
  assert.equal(
    getCheckInBlockReason({
      intervals: [
        { in: '09:00:00', out: '13:00:00' },
        { in: '13:30:00', out: null },
      ],
    }),
    'already_checked_in',
  );

  // State C: completed shift -> blocked from checking in again
  const completed = getTodayShiftStatus({
    date: '2026-12-23',
    intervals: [{ in: '10:38:00', out: '17:43:00' }],
  });
  assert.equal(completed.isCheckedIn, false);
  assert.equal(completed.isShiftCompleted, true);
  assert.equal(completed.canCheckIn, false);
  assert.equal(
    getCheckInBlockReason({ intervals: [{ in: '10:38:00', out: '17:43:00' }] }),
    'shift_completed',
  );

  // State C with JSON-stringified intervals (e.g. from Supabase/cache)
  assert.equal(
    getCheckInBlockReason({
      intervals: JSON.stringify([{ in: '09:00:00', out: '12:00:00' }, { in: '12:30:00', out: '17:30:00' }]),
    }),
    'shift_completed',
  );
});
