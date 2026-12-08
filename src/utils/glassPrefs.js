// Liquid Glass preference: on/off plus intensity. A local UI pref like theme and haptics
// (localStorage only, never sent to Supabase). Applied as data attributes on <html>, which
// the glass CSS reads to set transparency and blur.
import { useSyncExternalStore } from 'react';

const KEY_ENABLED = 'liquidGlass';
const KEY_INTENSITY = 'liquidGlassIntensity';
export const GLASS_INTENSITIES = ['low', 'medium', 'high'];

const read = (key) => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable: keep in memory */ }
};

let state = {
  enabled: read(KEY_ENABLED) !== 'false', // default on
  intensity: GLASS_INTENSITIES.includes(read(KEY_INTENSITY)) ? read(KEY_INTENSITY) : 'medium',
};
const listeners = new Set();

const apply = () => {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.glass = state.enabled ? 'on' : 'off';
  document.documentElement.dataset.glassIntensity = state.intensity;
};
apply();

const update = (patch) => {
  state = { ...state, ...patch };
  apply();
  listeners.forEach((l) => l());
};

export const setGlassEnabled = (enabled) => { write(KEY_ENABLED, String(!!enabled)); update({ enabled: !!enabled }); };
export const setGlassIntensity = (intensity) => {
  if (!GLASS_INTENSITIES.includes(intensity)) return;
  write(KEY_INTENSITY, intensity);
  update({ intensity });
};

/**
 * Returns explicit material props for <GlassStage> so GlassStage and child
 * components never ping-pong syncStageConfig into an infinite update loop.
 */
export function resolveGlassStageProps(intensity, isDark) {
  const normalized = GLASS_INTENSITIES.includes(intensity) ? intensity : 'medium';
  const optics = {
    tintColor: isDark ? '#00f0ff' : '#0891b2',
    foreground: isDark ? 'light' : 'dark',
  };

  if (normalized === 'low') {
    return {
      variant: 'tinted',
      refraction: 0.55,
      dispersion: 0.3,
      frost: 6,
      adaptiveContrast: false,
      engine: 'frost',
      optics,
    };
  }

  if (normalized === 'high') {
    return {
      variant: 'clear',
      refraction: 1.3,
      dispersion: 1.0,
      frost: 0.6,
      adaptiveContrast: false,
      engine: 'auto',
      optics,
    };
  }

  return {
    variant: 'regular',
    refraction: 1.08,
    dispersion: 0.78,
    frost: 1.6,
    adaptiveContrast: false,
    engine: 'auto',
    optics,
  };
}

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const getSnapshot = () => state;

export const useGlassPrefs = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
