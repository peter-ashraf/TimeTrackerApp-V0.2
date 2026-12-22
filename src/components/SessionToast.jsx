import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useUserPreferences } from '../context/UserPreferencesContext';
import '../styles/session-toast.css';

const showOnTopLayer = (el) => {
  if (!el || typeof el.showPopover !== 'function') return;
  try {
    if (!el.matches(':popover-open')) el.showPopover();
  } catch {
    /* falls back to z-index */
  }
};

const SessionToast = ({ isVisible, message, onClose, onToastClick, actionLabel, onAction, actionBusy = false }) => {
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');
  const [isAnimating, setIsAnimating] = useState(false);

  useEffect(() => {
    if (isVisible) {
      setIsAnimating(true);
    } else {
      setIsAnimating(false);
    }
  }, [isVisible]);

  if (!isVisible && !isAnimating) return null;

  const toastEl = (
    <div
      popover="manual"
      ref={isVisible ? showOnTopLayer : undefined}
      className={`session-toast ${isVisible ? 'show' : 'hide'}`}
      onClick={onToastClick}
      role="alert"
      aria-live="polite"
    >
      <div className="toast-content">
        <span className="toast-icon" aria-hidden="true">
          {isRedesigned ? <i className="fa-solid fa-clock" /> : '⏰'}
        </span>
        <span className="toast-message">{message}</span>
        {actionLabel && onAction && (
          <button
            type="button"
            className="toast-action-btn"
            disabled={actionBusy}
            aria-busy={actionBusy}
            onClick={(e) => {
              e.stopPropagation();
              onAction();
            }}
          >
            {actionBusy && <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />}
            {actionLabel}
          </button>
        )}
        <button
          type="button"
          className="toast-close-btn"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close notification"
        >
          {isRedesigned ? <i className="fa-solid fa-xmark" aria-hidden="true" /> : '×'}
        </button>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return toastEl;
  return createPortal(toastEl, document.body);
};

export default SessionToast;
