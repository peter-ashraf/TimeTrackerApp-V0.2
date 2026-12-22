import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GlassTabBar } from '@pavlonekrasov/liquid-glass-web';
import { resolveGlassStageProps, useGlassPrefs } from '../utils/glassPrefs';
import { useLiquidStage } from '../hooks/useLiquidStage';
import { useUserPreferences } from '../context/UserPreferencesContext';
import RedesignSegmented from './redesign/RedesignSegmented';

/**
 * Liquid Glass segmented control / tab strip powered by GlassTabBar with
 * activePill="refracting-loupe" for genuine Cauchy chromatic dispersion,
 * light-bending refraction, hold-and-drag scrubbing, and release-to-select.
 * Dynamically sizes the lifted loupe to match each segment's actual width.
 * Falls back to a plain flex/grid button group when Liquid Glass is off.
 */
function ClassicLiquidSegmented({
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
  const hostRef = useRef(null);
  const [hostWidth, setHostWidth] = useState(0);

  const stageProps = useMemo(
    () => resolveGlassStageProps(intensity, isDark),
    [intensity, isDark],
  );

  const segmentedOptics = useMemo(
    () => ({
      ...stageProps.optics,
      loupeBezel: compact ? 9 : 11,
      loupeThickness: compact ? 9 : 10,
      loupeStrength: 0.42,
    }),
    [stageProps.optics, compact],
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

  useLayoutEffect(() => {
    if (!enabled || !hostRef.current) return;
    const w = hostRef.current.offsetWidth;
    if (w > 0) setHostWidth(w);
  }, [enabled, options.length]);

  useEffect(() => {
    if (!enabled || !hostRef.current) return undefined;
    const el = hostRef.current;
    const updateWidth = () => {
      const w = el.offsetWidth;
      if (w > 0) setHostWidth((prev) => (prev === w ? prev : w));
    };
    const raf = requestAnimationFrame(updateWidth);
    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf);
    }
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [enabled]);

  const loupeVars = useMemo(() => {
    const count = Math.max(1, options.length);
    const measuredW = hostWidth > 0
      ? Math.max(64, Math.round((hostWidth - 10) / count + 12))
      : 120;
    const loupeH = compact ? 44 : 48;
    return {
      '--seg-loupe-w': `${measuredW}px`,
      '--seg-loupe-ml': `${-Math.round(measuredW / 2)}px`,
      '--seg-loupe-h': `${loupeH}px`,
      '--seg-loupe-mt': `${-Math.round(loupeH / 2)}px`,
    };
  }, [hostWidth, options.length, compact]);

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

  const blurActiveTab = () => {
    const focused = hostRef.current?.querySelector('.lgw-tab:focus');
    focused?.blur?.();
  };

  return (
    <div
      ref={hostRef}
      className={['lg-segmented-host', className].filter(Boolean).join(' ')}
      style={loupeVars}
      onPointerDownCapture={blurActiveTab}
    >
      <GlassTabBar
        items={tabItems}
        value={String(value ?? '')}
        onChange={(nextId) => {
          blurActiveTab();
          const matched = options.find((opt) => String(opt.value) === String(nextId));
          if (matched && !matched.disabled) {
            onChange?.(matched.value);
          }
        }}
        size={hasIcons ? 'compact' : 'text'}
        activePill="refracting-loupe"
        aria-label={ariaLabel}
        {...stageProps}
        optics={segmentedOptics}
        className={[
          'lg-segmented-tabbar',
          compact ? 'lg-segmented-tabbar--compact' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      />
    </div>
  );
}

function LiquidSegmented(props) {
  const { appStyle } = useUserPreferences();
  if (appStyle && appStyle !== "classic") return <RedesignSegmented {...props} />;
  return <ClassicLiquidSegmented {...props} />;
}

export default LiquidSegmented;
