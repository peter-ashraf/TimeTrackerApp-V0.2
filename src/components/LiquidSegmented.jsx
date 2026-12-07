import React, { useMemo } from 'react';
import { GlassContainer, GlassSurface } from '@pavlonekrasov/liquid-glass-web';
import { useGlassPrefs } from '../utils/glassPrefs';
import { useLiquidStage } from '../hooks/useLiquidStage';

/**
 * Liquid Glass segmented control / tab strip using GlassContainer (mergeRadius={0})
 * with the active segment backed by a cyan-tinted GlassSurface pill.
 * Falls back to a plain flex/grid button group when Liquid Glass is off.
 */
function LiquidSegmented({
  options = [],
  value,
  onChange,
  ariaLabel,
  role = 'group',
  className = '',
  compact = false,
}) {
  const { enabled } = useGlassPrefs();
  const { isDark } = useLiquidStage();

  const activeOptics = useMemo(
    () => ({
      tintColor: isDark ? '#00f0ff' : '#0891b2',
      bodyOpacity: isDark ? 0.28 : 0.22,
    }),
    [isDark],
  );

  const isTablist = role === 'tablist';

  if (!enabled) {
    return (
      <div
        role={role}
        aria-label={ariaLabel}
        className={['lg-seg-fallback', compact ? 'is-compact' : '', className].filter(Boolean).join(' ')}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = String(opt.value) === String(value);
          return (
            <button
              key={opt.value}
              type="button"
              role={isTablist ? 'tab' : undefined}
              aria-selected={isTablist ? active : undefined}
              aria-pressed={!isTablist ? active : undefined}
              disabled={opt.disabled}
              className={`lg-seg-fallback-btn ${active ? 'active' : ''}`}
              onClick={() => !opt.disabled && onChange?.(opt.value)}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <GlassContainer
      mergeRadius={0}
      className={['lg-segmented', compact ? 'lg-segmented--compact' : '', className].filter(Boolean).join(' ')}
    >
      <div
        role={role}
        aria-label={ariaLabel}
        className="lg-segmented__grid"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = String(opt.value) === String(value);
          return (
            <button
              key={opt.value}
              type="button"
              role={isTablist ? 'tab' : undefined}
              aria-selected={isTablist ? active : undefined}
              aria-pressed={!isTablist ? active : undefined}
              disabled={opt.disabled}
              className={`lg-segmented__btn ${active ? 'is-active' : ''}`}
              onClick={() => !opt.disabled && onChange?.(opt.value)}
            >
              {active && (
                <GlassSurface
                  radius={999}
                  applyScrim
                  interactive={false}
                  optics={activeOptics}
                  className="lg-segmented__pill"
                />
              )}
              <span className="lg-segmented__content">
                {opt.icon}
                <span>{opt.label}</span>
              </span>
            </button>
          );
        })}
      </div>
    </GlassContainer>
  );
}

export default LiquidSegmented;
