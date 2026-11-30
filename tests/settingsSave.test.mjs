import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sameNumber, sameTime, sameBool, formatBreakTimeTyping, coerceBreakTime,
  detectSettingsChanges, buildSaveResult, describeChange,
} from '../src/utils/settingsSave.js';

const employee = { name: 'Peter', salary: 5000, employeeType: 'full-time', dailyHours: 9, monthlyHours: 187, workDaysPerWeek: 5, breakStartTime: '13:30' };
const leaveSettings = { annualVacation: 10, sickDays: 7 };
const reminderSettings = { enabled: false, startTime: '09:00', reminderCount: 3, intervalMinutes: 15 };
const form = (o = {}) => ({
  name: 'Peter', salary: 5000, employeeType: 'full-time', dailyHours: 9, workDaysPerWeek: 5, monthlyHours: 187,
  breakStartTime: '13:30', annualVacation: 10, sickDays: 7, remindersEnabled: false, reminderStartTime: '09:00',
  reminderCount: 3, reminderInterval: 15, ...o,
});
const detect = (o, extra = {}) => detectSettingsChanges({ form: form(o), employee, leaveSettings, reminderSettings, ...extra });

test('comparators are type tolerant', () => {
  assert.ok(sameNumber('5000', 5000));
  assert.ok(sameNumber(null, undefined));
  assert.ok(!sameNumber(0, null));
  assert.ok(sameTime('13:30:00', '13:30'));
  assert.ok(sameTime('9:05', '09:05'));
  assert.ok(!sameTime('13:30', '13:00'));
  assert.ok(sameBool(undefined, false));
});

test('no edits -> no changes, even with legacy shapes', () => {
  assert.deepEqual(detect({}), []);
  // Break stored with seconds, salary stored as a string, reminder fields missing.
  const changes = detectSettingsChanges({
    form: form(),
    employee: { ...employee, breakStartTime: '13:30:00', salary: '5000' },
    leaveSettings,
    reminderSettings: { startTime: '09:00:00' },
  });
  assert.deepEqual(changes, []);
});

test('typing 13:30:00 over a stored 13:30 is not a change', () => {
  assert.deepEqual(detect({ breakStartTime: coerceBreakTime('13:30:00') }), []);
});

test('a real break change is detected and described', () => {
  const changes = detect({ breakStartTime: '14:00' });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].key, 'breakStartTime');
  assert.equal(describeChange(changes[0]), 'Break Start Time: 13:30 → 14:00');
});

test('hidden salary is never compared', () => {
  assert.deepEqual(detect({ salary: 1 }, { hideSalary: true }), []);
  assert.equal(detect({ salary: 1 })[0].key, 'salary');
});

test('name change is trimmed', () => {
  assert.deepEqual(detect({ name: '  Peter ' }), []);
  assert.equal(detect({ name: 'Pete' })[0].to, 'Pete');
});

test('formatBreakTimeTyping', () => {
  assert.equal(formatBreakTimeTyping('1'), '1');
  assert.equal(formatBreakTimeTyping('13'), '13');
  assert.equal(formatBreakTimeTyping('133'), '13:3');
  assert.equal(formatBreakTimeTyping('1330'), '13:30');
  assert.equal(formatBreakTimeTyping('133000'), '13:30');
  assert.equal(formatBreakTimeTyping('13:30:00'), '13:30');
  assert.equal(formatBreakTimeTyping('13:'), '13:');
  assert.equal(formatBreakTimeTyping('930'), '9:30');
  assert.equal(formatBreakTimeTyping(''), '');
});

test('coerceBreakTime returns HH:MM or null', () => {
  assert.equal(coerceBreakTime('13:30:00'), '13:30');
  assert.equal(coerceBreakTime('13:30'), '13:30');
  assert.equal(coerceBreakTime('9:05'), '09:05');
  assert.equal(coerceBreakTime('1330'), '13:30');
  assert.equal(coerceBreakTime('930'), '09:30');
  assert.equal(coerceBreakTime('13'), '13:00');
  assert.equal(coerceBreakTime('9'), '09:00');
  assert.equal(coerceBreakTime('25:00'), null);
  assert.equal(coerceBreakTime('13:75'), null);
  assert.equal(coerceBreakTime('abc'), null);
  assert.equal(coerceBreakTime(''), null);
});

test('buildSaveResult', () => {
  assert.deepEqual(buildSaveResult({ changes: [] }), { type: 'info', title: 'No changes to save', items: [] });
  const ok = buildSaveResult({ changes: detect({ breakStartTime: '14:00' }) });
  assert.equal(ok.type, 'success');
  assert.equal(ok.title, 'Settings saved');
  assert.deepEqual(ok.items, ['Break Start Time: 13:30 → 14:00']);
  const warn = buildSaveResult({ changes: detect({ breakStartTime: '14:00' }), warnings: ['offline'] });
  assert.equal(warn.type, 'warning');
  assert.deepEqual(warn.warnings, ['offline']);
});
