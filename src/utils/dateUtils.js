import { parseIntervals } from './timeEntrySyncPlanner.js';

/**
 * Returns YYYY-MM-DD in the user's local timezone (never UTC).
 * Prevents midnight rollover bugs in timezones ahead of or behind UTC.
 */
export const getLocalDateString = (date = new Date()) => {
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
  }

  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    return '';
  }

  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Evaluates today's entry state so the app enforces the end-of-day checkout lock:
 * - State A (canCheckIn): no open interval and no completed interval
 * - State B (isCheckedIn): at least one open interval (in && !out)
 * - State C (isShiftCompleted): no open interval and at least one completed interval (in && out)
 */
export const getTodayShiftStatus = (entry) => {
  const intervals = parseIntervals(entry?.intervals);
  const isCheckedIn = intervals.some((interval) => Boolean(interval?.in) && !interval?.out);
  const isShiftCompleted =
    !isCheckedIn && intervals.some((interval) => Boolean(interval?.in) && Boolean(interval?.out));

  return {
    intervals,
    isCheckedIn,
    isShiftCompleted,
    canCheckIn: !isCheckedIn && !isShiftCompleted,
  };
};

/**
 * Returns the reason check-in must be blocked for today's entry, or null if check-in is allowed.
 */
export const getCheckInBlockReason = (entry) => {
  const { isCheckedIn, isShiftCompleted } = getTodayShiftStatus(entry);
  if (isCheckedIn) return 'already_checked_in';
  if (isShiftCompleted) return 'shift_completed';
  return null;
};
