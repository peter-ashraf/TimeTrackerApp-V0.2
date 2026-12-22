import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTimeTyping,
  handleTimeKeyDown,
  normalizeTimeOnBlur,
} from '../src/utils/timeInput.js';

test('formatTimeTyping formats numeric digits into HH:MM:SS progressively', () => {
  assert.equal(formatTimeTyping(''), '');
  assert.equal(formatTimeTyping('9'), '9');
  assert.equal(formatTimeTyping('15'), '15');
  assert.equal(formatTimeTyping('153'), '15:3');
  assert.equal(formatTimeTyping('1530'), '15:30');
  assert.equal(formatTimeTyping('15304'), '15:30:4');
  assert.equal(formatTimeTyping('153045'), '15:30:45');
  assert.equal(formatTimeTyping('15:30:4599'), '15:30:45');
  assert.equal(formatTimeTyping('1a5b3c0d4e5'), '15:30:45');
});

test('handleTimeKeyDown removes the digit preceding a colon on Backspace', () => {
  let updated = null;
  let prevented = false;
  const fakeEvent = {
    key: 'Backspace',
    target: { selectionStart: 3, selectionEnd: 3 },
    preventDefault() { prevented = true; },
  };
  handleTimeKeyDown(fakeEvent, '15:30', (next) => { updated = next; });
  assert.equal(prevented, true);
  assert.equal(updated, '13:0');

  let updated2 = null;
  handleTimeKeyDown(
    { key: 'Backspace', target: { selectionStart: 6, selectionEnd: 6 }, preventDefault() {} },
    '15:30:',
    (next) => { updated2 = next; },
  );
  assert.equal(updated2, '15:3');

  let unchanged = false;
  handleTimeKeyDown(
    { key: 'Backspace', target: { selectionStart: 4, selectionEnd: 4 }, preventDefault() {} },
    '15:30',
    () => { unchanged = true; },
  );
  assert.equal(unchanged, false);
});

test('normalizeTimeOnBlur pads partial inputs with or without seconds', () => {
  assert.equal(normalizeTimeOnBlur(''), '');
  assert.equal(normalizeTimeOnBlur('9'), '09:00:00');
  assert.equal(normalizeTimeOnBlur('15'), '15:00:00');
  assert.equal(normalizeTimeOnBlur('153'), '15:03:00');
  assert.equal(normalizeTimeOnBlur('1530'), '15:30:00');
  assert.equal(normalizeTimeOnBlur('15305'), '15:30:05');
  assert.equal(normalizeTimeOnBlur('153059'), '15:30:59');

  assert.equal(normalizeTimeOnBlur('9', { includeSeconds: false }), '09:00');
  assert.equal(normalizeTimeOnBlur('153', { includeSeconds: false }), '15:03');
  assert.equal(normalizeTimeOnBlur('153045', { includeSeconds: false }), '15:30');
});
