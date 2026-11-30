// Pure helpers for the Settings "Save Changes" flow: type-tolerant change
// detection, break-time input formatting and the result summary.
import { normalizeTime } from './profilePrefs.js';

// Numbers from inputs arrive as strings, stored values may be numbers,
// strings, null or missing. Compare by value; two missing values are equal.
const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
export const sameNumber = (a, b) => toNum(a) === toNum(b);
export const sameBool = (a, b) => Boolean(a) === Boolean(b);
// "13:30", "13:30:00" and "13:30:00+00" all compare as HH:MM.
export const sameTime = (a, b) => (normalizeTime(a) ?? a ?? null) === (normalizeTime(b) ?? b ?? null);
export const sameText = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

// Live formatting while typing digits: "1330" -> "13:30", "133000" -> "13:30".
// Seconds are never meaningful for a break start, so at most HH:MM is kept.
export const formatBreakTimeTyping = (raw) => {
  const text = String(raw ?? '');
  // Typed with a colon ("9:", "13:3", "13:30", pasted "13:30:00"): keep H:MM.
  const withColon = text.match(/^\s*(\d{1,2}):(\d{0,2})/);
  if (withColon) return `${withColon[1]}:${withColon[2]}`;
  const digits = text.replace(/\D/g, '');
  // A first digit of 3-9 can only be a one-digit hour ("930" -> "9:30").
  const hourLen = digits[0] > '2' ? 1 : 2;
  if (digits.length <= hourLen) return digits;
  return `${digits.slice(0, hourLen)}:${digits.slice(hourLen, hourLen + 2)}`;
};

// On blur / save: turn whatever was typed into "HH:MM", or null when invalid.
// Accepts "13:30", "13:30:00", "9:05", "1330", "930", "13", "9".
export const coerceBreakTime = (raw) => {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const direct = normalizeTime(text);
  if (direct) return direct;
  if (/[^\d:]/.test(text)) return null;
  const digits = text.replace(/\D/g, '');
  let h;
  let m;
  if (digits.length <= 2) { h = digits; m = '00'; }
  else if (digits.length === 3) { h = digits.slice(0, 1); m = digits.slice(1); }
  else { h = digits.slice(0, 2); m = digits.slice(2, 4); }
  return normalizeTime(`${h}:${m}`);
};

// Returns the list of changes between the form and the saved values.
// Each item: { key, label, from, to }.
export const detectSettingsChanges = ({ form, employee = {}, leaveSettings = {}, reminderSettings = {}, hideSalary = false }) => {
  const changes = [];
  const push = (key, label, from, to) => changes.push({ key, label, from, to });

  if (!sameText(form.name, employee.name)) push('name', 'Name', employee.name ?? '', String(form.name ?? '').trim());
  if (!hideSalary && !sameNumber(form.salary, employee.salary)) push('salary', 'Salary', employee.salary, form.salary);
  if ((form.employeeType ?? 'full-time') !== (employee.employeeType ?? 'full-time')) push('employeeType', 'Employee Type', employee.employeeType, form.employeeType);
  if (!sameNumber(form.dailyHours, employee.dailyHours)) push('dailyHours', 'Daily Hours', employee.dailyHours, form.dailyHours);
  if (!sameNumber(form.workDaysPerWeek, employee.workDaysPerWeek)) push('workDaysPerWeek', 'Work Days/Week', employee.workDaysPerWeek, form.workDaysPerWeek);
  if (!sameNumber(form.monthlyHours, employee.monthlyHours)) push('monthlyHours', 'Monthly Hours', employee.monthlyHours, form.monthlyHours);
  if (!sameTime(form.breakStartTime, employee.breakStartTime)) push('breakStartTime', 'Break Start Time', normalizeTime(employee.breakStartTime) ?? employee.breakStartTime, form.breakStartTime);
  if (!sameNumber(form.annualVacation, leaveSettings.annualVacation)) push('annualVacation', 'Vacation Days', leaveSettings.annualVacation, form.annualVacation);
  if (!sameNumber(form.sickDays, leaveSettings.sickDays)) push('sickDays', 'Sick Days', leaveSettings.sickDays, form.sickDays);
  if (!sameBool(form.remindersEnabled, reminderSettings.enabled)) push('remindersEnabled', 'Check-in Reminders', reminderSettings.enabled ? 'On' : 'Off', form.remindersEnabled ? 'On' : 'Off');
  if (!sameTime(form.reminderStartTime, reminderSettings.startTime)) push('reminderStartTime', 'Reminder Start Time', normalizeTime(reminderSettings.startTime), form.reminderStartTime);
  // A missing stored count/interval means "default", so compare against it.
  if (!sameNumber(form.reminderCount, reminderSettings.reminderCount ?? 3)) push('reminderCount', 'Reminder Count', reminderSettings.reminderCount ?? 3, form.reminderCount);
  if (!sameNumber(form.reminderInterval, reminderSettings.intervalMinutes ?? 15)) push('reminderInterval', 'Reminder Interval', reminderSettings.intervalMinutes ?? 15, form.reminderInterval);
  return changes;
};

export const describeChange = (c) => {
  const show = (v) => (v === null || v === undefined || v === '' ? '—' : String(v));
  return `${c.label}: ${show(c.from)} → ${show(c.to)}`;
};

// Builds the toast shown after a save. warnings: string[].
export const buildSaveResult = ({ changes = [], warnings = [] }) => {
  if (changes.length === 0 && warnings.length === 0) {
    return { type: 'info', title: 'No changes to save', items: [] };
  }
  return {
    type: warnings.length ? 'warning' : 'success',
    title: warnings.length ? 'Settings saved with warnings' : 'Settings saved',
    items: changes.map(describeChange),
    warnings,
  };
};
