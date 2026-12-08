import React, { useMemo } from 'react';
import { GlassTabBar } from '@pavlonekrasov/liquid-glass-web';
import { resolveGlassStageProps, useGlassPrefs } from '../utils/glassPrefs';
import { useLiquidStage } from '../hooks/useLiquidStage';

/**
 * Liquid Glass segmented control / tab strip powered by GlassTabBar with
 * activePill="refracting-loupe" for genuine Cauchy chromatic dispersion,
 * light-bending refraction, hold-and-drag scrubbing, and release-to-select.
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
  const { enabled, intensity } = useGlassPrefs();
  const { isDark } = useLiquidStage();

  const stageProps = useMemo(
    () => resolveGlassStageProps(intensity, isDark),
    [intensity, isDark],
  );

  const tabItems = useMemo(
    () =>
      options.map((opt) => ({
        id: String(opt.value),
        label: String(opt.label),
        icon: opt.icon,
        ariaLabel: typeof opt.label === 'string' ? opt.label : undefined,
      })),
    [options],
  );

  const hasIcons = useMemo(
    () => options.some((opt) => opt.icon != null),
    [options],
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
    <GlassTabBar
      items={tabItems}
      value={String(value ?? '')}
      onChange={(nextId) => {
        const matched = options.find((opt) => String(opt.value) === String(nextId));
        if (matched && !matched.disabled) {
          onChange?.(matched.value);
        }
      }}
      size={hasIcons ? 'compact' : 'text'}
      activePill="refracting-loupe"
      aria-label={ariaLabel}
      {...stageProps}
      className={[
        'lg-segmented-tabbar',
        compact ? 'lg-segmented-tabbar--compact' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    />
  );
}

export default LiquidSegmented;
