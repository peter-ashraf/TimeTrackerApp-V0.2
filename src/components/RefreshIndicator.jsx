import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUserPreferences } from '../context/UserPreferencesContext';
import '../styles/refresh-indicator.css';

const RefreshIndicator = ({ lastRefreshed }) => {
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');
  const [isVisible, setIsVisible] = useState(false);
  const [shouldShow, setShouldShow] = useState(false);

  useEffect(() => {
    if (!lastRefreshed) return undefined;
    setShouldShow(true);
    const showFrame = requestAnimationFrame(() => setIsVisible(true));
    const hideDelay = isRedesigned ? 2200 : 3000;

    const timer = setTimeout(() => {
      setIsVisible(false);
    }, hideDelay);

    const cleanupTimer = setTimeout(() => {
      setShouldShow(false);
    }, hideDelay + 450);

    return () => {
      cancelAnimationFrame(showFrame);
      clearTimeout(timer);
      clearTimeout(cleanupTimer);
    };
  }, [lastRefreshed, isRedesigned]);

  if (!shouldShow) return null;

  const formatTime = (dateString) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const node = isRedesigned ? (
    <div
      className={`tt-refresh-toast tt-refresh-toast--${appStyle} ${isVisible ? 'visible' : ''}`}
      role="status"
      aria-live="polite"
    >
      {appStyle === 'slate' ? (
        <>
          <span className="tt-refresh-dot" aria-hidden="true" />
          <span className="tt-refresh-label tt-mono">SYNCED // {formatTime(lastRefreshed)}</span>
        </>
      ) : (
        <>
          <span className="tt-refresh-ico" aria-hidden="true">
            <i className="fa-solid fa-rotate" />
          </span>
          <span className="tt-refresh-label">Refreshed</span>
          <span className="tt-refresh-sep" aria-hidden="true">·</span>
          <span className="tt-refresh-time tt-mono">{formatTime(lastRefreshed)}</span>
        </>
      )}
    </div>
  ) : (
    <div className={`refresh-indicator ${isVisible ? 'visible' : ''}`}>
      <div className="refresh-indicator-content">
        <div className="refresh-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
          </svg>
        </div>
        <div className="refresh-text">
          <div className="refresh-title">Refreshed</div>
          <div className="refresh-time">{formatTime(lastRefreshed)}</div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return node;
  return createPortal(node, document.body);
};

export default RefreshIndicator;
