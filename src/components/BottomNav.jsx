import React, { useEffect, useState } from 'react';
import { GlassTabBar } from '@pavlonekrasov/liquid-glass-web';
import { useGlassPrefs } from '../utils/glassPrefs';
import './BottomNav.css';
import './GlassNav.css';

const NAV_ITEMS = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    ariaLabel: 'Dashboard',
    icon: () => <i className="fa-solid fa-house" aria-hidden="true" />,
  },
  {
    id: 'timesheet',
    label: 'Timesheet',
    ariaLabel: 'Timesheet',
    icon: () => <i className="fa-solid fa-table" aria-hidden="true" />,
  },
  {
    id: 'settings',
    label: 'Settings',
    ariaLabel: 'Settings',
    icon: () => <i className="fa-solid fa-gear" aria-hidden="true" />,
  },
];

// Original nav, used when Liquid Glass is off.
function SolidNav({ currentView, setCurrentView }) {
  const handleNavClick = (view, event) => {
    setCurrentView(view);
    if (event && event.currentTarget) {
      event.currentTarget.blur();
    }
  };
  const tab = (view, icon, label) => (
    <button
      className={`bento-nav-btn ${currentView === view ? 'active' : ''}`}
      onClick={(event) => handleNavClick(view, event)}
      aria-label={label}
    >
      <i className={`fa-solid ${icon}`}></i>
      <span className="bento-nav-label">{label}</span>
    </button>
  );
  return (
    <nav className="bento-bottom-nav">
      <div className="bento-nav-container">
        {tab('dashboard', 'fa-house', 'Dashboard')}
        {tab('timesheet', 'fa-table', 'Timesheet')}
        {tab('settings', 'fa-gear', 'Settings')}
      </div>
    </nav>
  );
}

function BottomNav({ currentView, setCurrentView }) {
  const { enabled } = useGlassPrefs();
  const [isMobileView, setIsMobileView] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : true,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e) => setIsMobileView(e.matches);
    setIsMobileView(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  if (!enabled) {
    return <SolidNav currentView={currentView} setCurrentView={setCurrentView} />;
  }

  return (
    <nav className="bento-bottom-nav bento-bottom-nav--glass" aria-label="Main navigation">
      <div className="bento-glass-nav-wrap">
        <GlassTabBar
          className="bento-glass-nav"
          aria-label="Main navigation"
          items={NAV_ITEMS}
          value={currentView}
          onChange={setCurrentView}
          size={isMobileView ? 'icons' : 'compact'}
          activePill="refracting-loupe"
        />
      </div>
    </nav>
  );
}

export default BottomNav;
