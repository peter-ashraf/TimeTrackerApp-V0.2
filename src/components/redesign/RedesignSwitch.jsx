import React from 'react';

/**
 * Lightweight accessible toggle switch styled via app-themes.css.
 * Preserves the exact prop interface of the legacy AppSwitch component.
 */
function AppSwitch({ checked, onCheckedChange, ariaLabel, disabled = false }) {
  const isOn = Boolean(checked);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`tt-switch ${isOn ? 'on' : ''}`}
      onClick={() => !disabled && onCheckedChange?.(!isOn)}
    >
      <span className="tt-switch-knob" aria-hidden="true" />
    </button>
  );
}

export default AppSwitch;
