import React, { useMemo } from 'react';
import { GlassSwitch } from '@pavlonekrasov/liquid-glass-web';
import { resolveGlassStageProps, useGlassPrefs } from '../utils/glassPrefs';
import { useLiquidStage } from '../hooks/useLiquidStage';

// Toggle switch: liquid-glass-web's GlassSwitch when Liquid Glass is on, the app's original
// checkbox toggle when it is off. `variant` picks which original toggle style.
function AppSwitch({ checked, onCheckedChange, ariaLabel, disabled = false, variant = 'bento' }) {
  const { enabled, intensity } = useGlassPrefs();
  const { isDark } = useLiquidStage();
  const stageProps = useMemo(
    () => resolveGlassStageProps(intensity, isDark),
    [intensity, isDark],
  );
  if (enabled) {
    return (
      <GlassSwitch
        className="app-glass-switch"
        aria-label={ariaLabel}
        checked={Boolean(checked)}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        {...stageProps}
      />
    );
  }
  const isExport = variant === 'export';
  return (
    <label className={isExport ? 'export-toggle-switch' : 'bento-toggle-wrapper'}>
      <input
        type="checkbox"
        aria-label={ariaLabel}
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onCheckedChange(e.target.checked)}
      />
      <span className={isExport ? 'export-toggle-slider' : 'bento-toggle-track'} />
    </label>
  );
}

export default AppSwitch;
