import React from 'react';
import { TabBar } from 'glisse';
import './BottomNav.css';

const NAV_ITEMS = [
  { value: 'dashboard', label: 'Dashboard', icon: <i className="fa-solid fa-house" aria-hidden="true"></i> },
  { value: 'timesheet', label: 'Timesheet', icon: <i className="fa-solid fa-table" aria-hidden="true"></i> },
  { value: 'settings', label: 'Settings', icon: <i className="fa-solid fa-gear" aria-hidden="true"></i> },
];

function BottomNav({ currentView, setCurrentView }) {
  return (
    <nav className="bento-bottom-nav" aria-label="Main navigation">
      <TabBar
        className="bento-nav-container"
        aria-label="Main navigation"
        items={NAV_ITEMS}
        value={currentView}
        onValueChange={setCurrentView}
      />
    </nav>
  );
}

export default BottomNav;
