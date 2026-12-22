import React, { useMemo } from 'react';
import { GlassButton } from '@pavlonekrasov/liquid-glass-web';
import { resolveGlassStageProps, useGlassPrefs } from '../utils/glassPrefs';
import { useLiquidStage } from '../hooks/useLiquidStage';
import { useUserPreferences } from '../context/UserPreferencesContext';
import RedesignButton from './redesign/RedesignButton';

const VARIANT_TINTS = {
  primary: { dark: '#00f0ff', light: '#0891b2', bodyOpacity: 0.28 },
  secondary: { dark: null, light: null, bodyOpacity: 0.16 },
  danger: { dark: '#ef4444', light: '#dc2626', bodyOpacity: 0.28 },
  success: { dark: '#10b981', light: '#059669', bodyOpacity: 0.28 },
  warning: { dark: '#f59e0b', light: '#d97706', bodyOpacity: 0.26 },
};

/**
 * Semantic GlassButton wrapper that falls back to a standard <button> when
 * Liquid Glass is off.
 */
function ClassicLiquidButton({
  variant = 'secondary',
  size = 'sm',
  className = '',
  style,
  children,
  type = 'button',
  ...rest
}) {
  const { enabled, intensity } = useGlassPrefs();
  const { isDark } = useLiquidStage();

  const stageProps = useMemo(
    () => resolveGlassStageProps(intensity, isDark),
    [intensity, isDark],
  );

  const optics = useMemo(() => {
    const preset = VARIANT_TINTS[variant] || VARIANT_TINTS.secondary;
    const tintColor = isDark ? preset.dark : preset.light;
    if (!tintColor) return { foreground: isDark ? 'light' : 'dark', bodyOpacity: preset.bodyOpacity };
    return { foreground: isDark ? 'light' : 'dark', tintColor, bodyOpacity: preset.bodyOpacity };
  }, [variant, isDark]);

  if (!enabled) {
    return (
      <button type={type} className={className} style={style} {...rest}>
        {children}
      </button>
    );
  }

  return (
    <GlassButton
      type={type}
      size={size}
      variant={stageProps.variant}
      refraction={stageProps.refraction}
      dispersion={stageProps.dispersion}
      frost={stageProps.frost}
      engine={stageProps.engine}
      optics={optics}
      className={['lg-action-btn', `lg-action-btn--${variant}`, className].filter(Boolean).join(' ')}
      style={style}
      {...rest}
    >
      {children}
    </GlassButton>
  );
}

function LiquidButton(props) {
  const { appStyle } = useUserPreferences();
  if (appStyle && appStyle !== "classic") return <RedesignButton {...props} />;
  return <ClassicLiquidButton {...props} />;
}

export default LiquidButton;
