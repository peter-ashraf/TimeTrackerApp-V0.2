import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GlassStage } from '@pavlonekrasov/liquid-glass-web';
import { resolveGlassStageProps, useGlassPrefs } from '../utils/glassPrefs';

export const LGW_CHROME_PORTAL_ID = 'lgw-chrome-portal';

/**
 * Returns the topmost open native <dialog> (e.g. a Glisse Sheet) if one is active,
 * so dropdowns and popovers opened inside a sheet render inside the top layer.
 * Otherwise returns #lgw-chrome-portal (inside GlassStage.Chrome) or document.body.
 */
export function getPortalTarget() {
  if (typeof document === 'undefined') return null;
  const openDialogs = document.querySelectorAll('dialog.lg-sheet[open], dialog[open]');
  if (openDialogs.length > 0) {
    return openDialogs[openDialogs.length - 1];
  }
  return document.getElementById(LGW_CHROME_PORTAL_ID) || document.body;
}

export const LiquidStageContext = createContext({
  tier: null,
  layoutVersion: 0,
  isDark: true,
  bumpLayoutVersion: () => {},
  bumpSceneKey: () => {},
  getPortalTarget,
});

export function useLiquidStage() {
  return useContext(LiquidStageContext);
}

/**
 * Stage wrapper for Liquid Glass mode.
 * Always passes explicit material props (variant, refraction, dispersion, frost, engine, optics)
 * to prevent GlassStage <-> GlassTabBar syncStageConfig loops.
 * <GlassStage.Chrome> MUST be passed as a direct child of <LiquidGlassStage>.
 */
export function LiquidGlassStage({ activeTheme = 'dark', currentView = 'dashboard', children }) {
  const { intensity } = useGlassPrefs();
  const isDark = activeTheme !== 'light';
  const [tier, setTier] = useState(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [manualSceneTick, setManualSceneTick] = useState(0);
  const layoutRafRef = useRef(0);

  useEffect(
    () => () => {
      if (layoutRafRef.current) cancelAnimationFrame(layoutRafRef.current);
    },
    [],
  );

  const bumpLayoutVersion = useCallback(() => {
    if (typeof requestAnimationFrame !== 'function') {
      setLayoutVersion((v) => v + 1);
      return;
    }
    if (layoutRafRef.current) return;
    layoutRafRef.current = requestAnimationFrame(() => {
      layoutRafRef.current = 0;
      setLayoutVersion((v) => v + 1);
    });
  }, []);

  const bumpSceneKey = useCallback(() => {
    setManualSceneTick((v) => v + 1);
  }, []);

  const stageProps = useMemo(
    () => resolveGlassStageProps(intensity, isDark),
    [intensity, isDark],
  );

  const sceneKey = `${currentView}:${intensity}:${isDark ? 'dark' : 'light'}:${manualSceneTick}`;

  const contextValue = useMemo(
    () => ({
      tier,
      layoutVersion,
      isDark,
      bumpLayoutVersion,
      bumpSceneKey,
      getPortalTarget,
    }),
    [tier, layoutVersion, isDark, bumpLayoutVersion, bumpSceneKey],
  );

  return (
    <LiquidStageContext.Provider value={contextValue}>
      <GlassStage
        fullscreen={false}
        {...stageProps}
        sceneKey={sceneKey}
        layoutVersion={layoutVersion}
        onTierChange={setTier}
      >
        {children}
      </GlassStage>
    </LiquidStageContext.Provider>
  );
}
