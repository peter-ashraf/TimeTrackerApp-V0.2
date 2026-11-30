// Profile work-field helpers (break start time, employee type, hours).
// Pure functions plus tiny storage wrappers so the merge rules can be tested.

export const DEFAULT_WORK_FIELDS = {
  employeeType: 'full-time',
  dailyHours: 9,
  monthlyHours: 187,
  workDaysPerWeek: 5,
  breakStartTime: '13:00',
};

export const WORK_FIELD_KEYS = Object.keys(DEFAULT_WORK_FIELDS);

// Accepts "13:30", "13:30:00", "9:05", "13:30:00+00"; returns "HH:MM" or null.
export const normalizeTime = (value) => {
  if (typeof value !== 'string') return null;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:\s*(?:Z|[+-]\d{2}(?::?\d{2})?))?$/i);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};

const isPresent = (v) => v !== null && v !== undefined && v !== '' && !(typeof v === 'number' && Number.isNaN(v));

// Decide one field. A missing cloud value never overwrites a local value.
// Returns { value, pushToCloud, source: 'cloud'|'local'|'default' }.
export const resolveProfileField = ({ cloud, local, localPending = false, fallback, normalize = (v) => v }) => {
  const c = isPresent(cloud) ? normalize(cloud) : null;
  const l = isPresent(local) ? normalize(local) : null;
  const cloudOk = isPresent(c);
  const localOk = isPresent(l);
  if (localOk && localPending) return { value: l, pushToCloud: true, source: 'local' };
  if (cloudOk) return { value: c, pushToCloud: false, source: 'cloud' };
  if (localOk) return { value: l, pushToCloud: true, source: 'local' };
  return { value: fallback, pushToCloud: false, source: 'default' };
};

const num = (v) => (isPresent(v) && Number.isFinite(Number(v)) ? Number(v) : null);

const FIELD_SPECS = {
  employeeType: { cloudKey: 'employee_type', normalize: (v) => (typeof v === 'string' ? v : null) },
  dailyHours: { cloudKey: 'daily_hours', normalize: num },
  monthlyHours: { cloudKey: 'monthly_hours', normalize: num },
  workDaysPerWeek: { cloudKey: 'work_days_per_week', normalize: num },
  breakStartTime: { cloudKey: 'break_start_time', normalize: normalizeTime },
};

// Resolve all work fields from a cloud profile row and the local copy.
// Returns { fields, pushToCloud, sources } where pushToCloud means the local copy should be
// written to Supabase and sources maps each field to 'cloud' | 'local' | 'default'.
export const resolveWorkFields = ({ cloudProfile, local, localPending = false }) => {
  const fields = {};
  const sources = {};
  let pushToCloud = false;
  for (const key of WORK_FIELD_KEYS) {
    const spec = FIELD_SPECS[key];
    const r = resolveProfileField({
      cloud: cloudProfile ? cloudProfile[spec.cloudKey] : null,
      local: local ? local[key] : null,
      localPending,
      fallback: DEFAULT_WORK_FIELDS[key],
      normalize: spec.normalize,
    });
    fields[key] = r.value;
    sources[key] = r.source;
    if (r.pushToCloud) pushToCloud = true;
  }
  return { fields, pushToCloud, sources };
};

// True when at least one field came from real data (cloud or the local copy),
// i.e. the resolved set is worth persisting locally. Pure defaults are not.
export const hasRealWorkFields = (resolved) =>
  Object.values(resolved?.sources || {}).some((s) => s === 'cloud' || s === 'local');

// A profile save is confirmed only when Supabase returned the row and no
// column was dropped (e.g. break_start_time missing from the table).
export const isProfileSaveConfirmed = (saved) =>
  Boolean(saved) && !(Array.isArray(saved._droppedColumns) && saved._droppedColumns.length > 0);

export const toCloudWorkFields = (f) => ({
  employee_type: f.employeeType,
  daily_hours: f.dailyHours,
  monthly_hours: f.monthlyHours,
  work_days_per_week: f.workDaysPerWeek,
  break_start_time: f.breakStartTime,
});

const profileKey = (uid) => `employeeProfile_${uid}`;
const pendingKey = (uid) => `employeeProfileCloudPending_${uid}`;

const store = () => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (_) { return null; }
};

export const loadLocalWorkFields = (uid, storage = store()) => {
  try {
    const raw = storage?.getItem(profileKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) { return null; }
};

export const saveLocalWorkFields = (uid, fields, storage = store()) => {
  try {
    const out = { updatedAt: Date.now() };
    for (const k of WORK_FIELD_KEYS) if (isPresent(fields[k])) out[k] = fields[k];
    storage?.setItem(profileKey(uid), JSON.stringify(out));
  } catch (_) { /* storage unavailable */ }
};

export const isWorkFieldsPending = (uid, storage = store()) => {
  try { return storage?.getItem(pendingKey(uid)) === 'true'; } catch (_) { return false; }
};

export const setWorkFieldsPending = (uid, pending, storage = store()) => {
  try {
    if (pending) storage?.setItem(pendingKey(uid), 'true');
    else storage?.removeItem(pendingKey(uid));
  } catch (_) { /* storage unavailable */ }
};
