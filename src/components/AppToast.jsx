import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import '../styles/app-toast.css';

// App-level result toast. Rendered by TimeTrackerProvider in a portal on
// document.body, above every bottom sheet and modal, so it stays visible
// after the sheet that triggered it has closed.
const ICONS = { success: 'fa-circle-check', info: 'fa-circle-info', warning: 'fa-triangle-exclamation', error: 'fa-circle-xmark' };
export const TOAST_DURATIONS = { success: 3000, info: 3000, warning: 7000, error: 8000 };

// A Glisse sheet is a modal <dialog> in the top layer, which paints above anything on <body>.
// Showing the toast as a manual popover lifts it into the top layer too (above the open
// dialog), and it stays in <body>, so it outlives the sheet that triggered it.
const showOnTopLayer = (el) => {
  if (!el || typeof el.showPopover !== 'function') return;
  try { if (!el.matches(':popover-open')) el.showPopover(); } catch { /* falls back to z-index */ }
};

function AppToast({ toast, onDismiss }) {
  useEffect(() => {
    if (!toast) return undefined;
    const ms = toast.duration ?? TOAST_DURATIONS[toast.type] ?? 3000;
    const id = setTimeout(() => onDismiss(toast.id), ms);
    return () => clearTimeout(id);
  }, [toast, onDismiss]);

  if (!toast || typeof document === 'undefined') return null;
  const type = toast.type || 'info';
  const items = toast.items || [];
  const warnings = toast.warnings || [];

  return createPortal(
    <div
      key={toast.id}
      popover="manual"
      ref={showOnTopLayer}
      className={`app-toast app-toast-${type}`}
      role={type === 'error' || type === 'warning' ? 'alert' : 'status'}
      aria-live={type === 'error' || type === 'warning' ? 'assertive' : 'polite'}
      onClick={() => onDismiss(toast.id)}
    >
      <i className={`fa-solid ${ICONS[type] || ICONS.info} app-toast-icon`} aria-hidden="true" />
      <div className="app-toast-body">
        <div className="app-toast-title">{toast.title}</div>
        {toast.message && <div className="app-toast-message">{toast.message}</div>}
        {items.length > 0 && (
          <ul className="app-toast-list">
            {items.map((item) => <li key={item}>{item}</li>)}
          </ul>
        )}
        {warnings.map((w) => <div key={w} className="app-toast-warning">{w}</div>)}
      </div>
      <button
        type="button"
        className="app-toast-close"
        aria-label="Dismiss"
        onClick={(e) => { e.stopPropagation(); onDismiss(toast.id); }}
      >
        <i className="fa-solid fa-xmark" aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}

export default AppToast;
