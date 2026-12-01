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

const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
const getSnapshot = () => state;

export const useGlassPrefs = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
