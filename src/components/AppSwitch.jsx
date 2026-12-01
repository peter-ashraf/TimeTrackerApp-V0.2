import React from 'react';
import { Switch } from 'glisse';
import { useGlassPrefs } from '../utils/glassPrefs';

// Toggle switch: Glisse's glass switch when Liquid Glass is on, the app's original
// checkbox toggle when it is off. `variant` picks which original toggle style.
function AppSwitch({ checked, onCheckedChange, ariaLabel, disabled = false, variant = 'bento' }) {
  const { enabled } = useGlassPrefs();
  if (enabled) {
    return <Switch aria-label={ariaLabel} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />;
  }
  const isExport = variant === 'export';
  return (
    <label className={isExport ? 'export-toggle-switch' : 'bento-toggle-wrapper'}>
      <input type="checkbox" aria-label={ariaLabel} checked={checked} disabled={disabled} onChange={(e) => onCheckedChange(e.target.checked)} />
      <span className={isExport ? 'export-toggle-slider' : 'bento-toggle-track'} />
    </label>
  );
}

export default AppSwitch;
