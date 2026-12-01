import React from 'react';
import { TabBar } from 'glisse';
import { useGlassPrefs } from '../utils/glassPrefs';
import './BottomNav.css';
import './GlassNav.css';

// Labels stay in the DOM as the tabs' accessible names; on mobile they are visually hidden.
const NAV_ITEMS = [
  { value: 'dashboard', label: <span className="bento-nav-label">Dashboard</span>, icon: <i className="fa-solid fa-house" aria-hidden="true"></i> },
  { value: 'timesheet', label: <span className="bento-nav-label">Timesheet</span>, icon: <i className="fa-solid fa-table" aria-hidden="true"></i> },
  { value: 'settings', label: <span className="bento-nav-label">Settings</span>, icon: <i className="fa-solid fa-gear" aria-hidden="true"></i> },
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
      className={`bento-nav-btn ${currentView === view ? "active" : ""}`}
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
        {tab("dashboard", "fa-house", "Dashboard")}
        {tab("timesheet", "fa-table", "Timesheet")}
        {tab("settings", "fa-gear", "Settings")}
      </div>
    </nav>
  );
}

function BottomNav({ currentView, setCurrentView }) {
  const { enabled } = useGlassPrefs();
  if (!enabled) return <SolidNav currentView={currentView} setCurrentView={setCurrentView} />;
  return (
    <nav className="bento-bottom-nav" aria-label="Main navigation">
      <TabBar
        className="bento-glass-nav"
        aria-label="Main navigation"
        items={NAV_ITEMS}
        value={currentView}
        onValueChange={setCurrentView}
      />
    </nav>
  );
}

export default BottomNav;
