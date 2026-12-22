import React from 'react';
import { APP_STYLES, useUserPreferences } from '../../context/UserPreferencesContext';

const SWATCHES = {
  classic: ['#050507', '#00f0ff', '#39FF14'],
  daybreak: ['#F2F3F7', '#007AFF', '#16A34A'],
  atelier: ['#F6F2EB', '#C24D2C', '#2A6F4E'],
  sage: ['#F3F5F2', '#1F6F54', '#B86E08'],
  slate: ['#F5F6FA', '#2563EB', '#059669'],
};

function StylePicker() {
  const { appStyle, setAppStyle } = useUserPreferences();

  return (
    <div className="tt-style-grid" role="radiogroup" aria-label="App theme style">
      {APP_STYLES.map((style) => {
        const active = appStyle === style.id;
        const swatches = SWATCHES[style.id] || SWATCHES.classic;
        return (
          <button
            key={style.id}
            type="button"
            role="radio"
            aria-checked={active}
            className={`tt-style-card ${active ? 'active' : ''}`}
            onClick={() => setAppStyle(style.id)}
            style={
              appStyle === 'classic'
                ? {
                    border: active ? '2px solid var(--accent-cyan, #00f0ff)' : '1px solid var(--border-light, rgba(255,255,255,0.12))',
                    background: active ? 'rgba(0, 240, 255, 0.10)' : 'var(--bg-tertiary, rgba(30,30,45,0.6))',
                    borderRadius: 12,
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--text-primary)',
                  }
                : undefined
            }
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, width: '100%' }}>
              <span className="tt-swatches" style={{ display: 'flex', gap: 4 }}>
                {swatches.map((color) => (
                  <span
                    key={color}
                    className="tt-swatch"
                    style={{
                      width: 13,
                      height: 13,
                      borderRadius: '9999px',
                      background: color,
                      border: '1px solid rgba(128,128,128,0.3)',
                      display: 'inline-block',
                    }}
                  />
                ))}
              </span>
              {active && <i className="fa-solid fa-check" style={{ fontSize: 11, color: appStyle === 'classic' ? 'var(--accent-cyan)' : 'var(--tt-accent)' }} aria-hidden="true" />}
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.2 }}>{style.name}</div>
            <div style={{ fontSize: 10.5, opacity: 0.72, lineHeight: 1.2 }}>{style.desc}</div>
          </button>
        );
      })}
    </div>
  );
}

export default StylePicker;
