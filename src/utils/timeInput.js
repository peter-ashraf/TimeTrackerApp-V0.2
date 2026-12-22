/**
 * Shared numeric time-input formatting helpers for HH:MM(:SS) fields.
 * Strips non-digits (max 6 digits) and inserts colons automatically as users type,
 * supports natural Backspace over colons, and normalizes partial values on blur.
 */

export function formatTimeTyping(rawValue = '') {
  const digits = String(rawValue ?? '').replace(/\D/g, '').slice(0, 6);
  if (!digits) return '';
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}:${digits.slice(4, 6)}`;
}

export function handleTimeKeyDown(e, currentValue, onChange) {
  if (!e || e.key !== 'Backspace' || typeof onChange !== 'function') return;
  const target = e.target;
  const value = String(currentValue ?? '');
  const selStart = target?.selectionStart;
  const selEnd = target?.selectionEnd;

  // Only intercept collapsed caret positioned immediately after a colon
  if (
    typeof selStart === 'number' &&
    selStart === selEnd &&
    selStart > 0 &&
    value[selStart - 1] === ':'
  ) {
    e.preventDefault();
    const beforeColon = value.slice(0, Math.max(0, selStart - 2));
    const afterColon = value.slice(selStart);
    const nextDigits = (beforeColon + afterColon).replace(/\D/g, '').slice(0, 6);
    onChange(formatTimeTyping(nextDigits));
  }
}

export function normalizeTimeOnBlur(rawValue = '', { includeSeconds = true } = {}) {
  const digits = String(rawValue ?? '').replace(/\D/g, '').slice(0, 6);
  if (!digits) return '';

  let hh = '00';
  let mm = '00';
  let ss = '00';

  if (digits.length === 1) {
    hh = `0${digits}`;
  } else if (digits.length === 2) {
    hh = digits;
  } else if (digits.length === 3) {
    hh = digits.slice(0, 2);
    mm = `0${digits.slice(2, 3)}`;
  } else if (digits.length === 4) {
    hh = digits.slice(0, 2);
    mm = digits.slice(2, 4);
  } else if (digits.length === 5) {
    hh = digits.slice(0, 2);
    mm = digits.slice(2, 4);
    ss = `0${digits.slice(4, 5)}`;
  } else {
    hh = digits.slice(0, 2);
    mm = digits.slice(2, 4);
    ss = digits.slice(4, 6);
  }

  return includeSeconds ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
}
