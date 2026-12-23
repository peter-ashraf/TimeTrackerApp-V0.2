import { getLocalDateString, getTodayShiftStatus } from './dateUtils.js';

const LATE_NIGHT_QUOTES = [
  "Late-night focus — remember to call it when you're done.",
  "Quiet hours, deep work. Don't forget to rest.",
  "Putting in the quiet hours — pace yourself tonight.",
  "After-hours momentum — wrap up cleanly when ready.",
];

const EARLY_START_QUOTES = [
  'Off to an early start today — great momentum.',
  'Ahead of your usual rhythm today. Nice way to begin.',
  'Early start, clear runway for the day ahead.',
  'Starting strong before the rush sets in.',
];

const SHIFT_DONE_QUOTES = [
  "Today's hours are in the books — well earned.",
  'All clocked out for today. Time to recharge.',
  'Solid shift wrapped — enjoy the rest of your day.',
  'Nice work today — step away and unwind.',
];

const ACTIVE_MORNING_QUOTES = [
  'Fresh hours ahead — one focused block at a time.',
  'Steady start — keep the rhythm going.',
  'Clear focus beats busywork. Make the morning count.',
];

const ACTIVE_AFTERNOON_QUOTES = [
  'Cruising through the afternoon — solid progress.',
  "Keep the momentum — you're making real headway.",
  'Stay steady through the midday stretch.',
];

const ACTIVE_EVENING_QUOTES = [
  'On the home stretch — finish strong and unwind.',
  'Wrapping up the day with purpose.',
  'One last focused push before calling it a day.',
];

const IDLE_MORNING_QUOTES = [
  'A clean slate for a focused day ahead.',
  "Ready when you are — let's make today count.",
  'New morning, fresh energy. Take it step by step.',
];

const IDLE_AFTERNOON_QUOTES = [
  'Plenty of day left to make meaningful progress.',
  'Ready to dive in whenever you are.',
  'A calm reset makes for a sharper afternoon.',
];

const IDLE_EVENING_QUOTES = [
  "Evening check-in or winding down — either way, you've got this.",
  'Quiet evening ahead — log what matters and rest well.',
  'Taking things easy or catching up — pace it your way.',
];

const parseTimeToMinutes = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const match = timeStr.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
};

const pickBySeed = (list, seedStr) => {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  return list[hash % list.length];
};

const getFirstName = (displayName) => {
  if (typeof displayName !== 'string') return '';
  const trimmed = displayName.trim();
  if (!trimmed) return '';
  return trimmed.split(/\s+/)[0] || '';
};

const isEarlyCheckIn = (todayEntry, entries, todayKey) => {
  const { intervals } = getTodayShiftStatus(todayEntry);
  const firstIn = parseTimeToMinutes(intervals[0]?.in);
  if (firstIn === null) return false;

  const recentStarts = (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && entry.date && entry.date !== todayKey && entry.date < todayKey)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 14)
    .map((entry) => {
      const { intervals: prevIntervals } = getTodayShiftStatus(entry);
      return parseTimeToMinutes(prevIntervals[0]?.in);
    })
    .filter((mins) => mins !== null);

  if (recentStarts.length >= 3) {
    const avgStart = recentStarts.reduce((sum, mins) => sum + mins, 0) / recentStarts.length;
    if (avgStart - firstIn >= 15) return true;
  }

  return firstIn < 8 * 60 + 30;
};

export const getHeaderGreeting = ({ displayName = '', entries = [], now = new Date() } = {}) => {
  const current = now instanceof Date ? now : new Date(now);
  const hour = current.getHours();
  const firstName = getFirstName(displayName);
  const todayKey = getLocalDateString(current);

  const salutation =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : 'Good evening';

  const greeting = firstName ? `${salutation}, ${firstName}` : salutation;

  const todayEntry = (Array.isArray(entries) ? entries : []).find((e) => e?.date === todayKey);
  const { isCheckedIn, isShiftCompleted } = getTodayShiftStatus(todayEntry);

  let pool;
  let contextKey;

  if (hour >= 22 || hour < 5) {
    pool = LATE_NIGHT_QUOTES;
    contextKey = 'late';
  } else if (isShiftCompleted) {
    pool = SHIFT_DONE_QUOTES;
    contextKey = 'done';
  } else if (isCheckedIn) {
    if (hour < 12 && isEarlyCheckIn(todayEntry, entries, todayKey)) {
      pool = EARLY_START_QUOTES;
      contextKey = 'early';
    } else if (hour < 12) {
      pool = ACTIVE_MORNING_QUOTES;
      contextKey = 'active-am';
    } else if (hour < 17) {
      pool = ACTIVE_AFTERNOON_QUOTES;
      contextKey = 'active-pm';
    } else {
      pool = ACTIVE_EVENING_QUOTES;
      contextKey = 'active-eve';
    }
  } else if (hour < 12) {
    pool = IDLE_MORNING_QUOTES;
    contextKey = 'idle-am';
  } else if (hour < 17) {
    pool = IDLE_AFTERNOON_QUOTES;
    contextKey = 'idle-pm';
  } else {
    pool = IDLE_EVENING_QUOTES;
    contextKey = 'idle-eve';
  }

  return {
    greeting,
    subtitle: pickBySeed(pool, `${todayKey}:${contextKey}`),
  };
};
