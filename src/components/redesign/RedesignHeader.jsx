import React, { useState, useEffect, useMemo, Suspense } from "react";
import { useTimeTracker } from '../../context/TimeTrackerContext';
import { getDisplayName, getInitials } from '../../utils/displayName';
import { useSupabaseAuth } from "../../context/SupabaseAuthContext";
import OfflineIndicator from "./RedesignOfflineIndicator";
import SessionToast from "../SessionToast";
import { CLOUD_AUTH_EVENT } from '../../utils/authHealth';
import { getHeaderGreeting } from '../../utils/headerGreeting';

const UserSettingsModal = React.lazy(() => import("../UserSettingsModal"));

function Header({ currentView, setCurrentView, isHeaderCollapsed, onRefresh, onSyncToCloud, onSyncFromCloud }) {
  const { theme, setTheme, activeTheme, appStyle, employee, entries } = useTimeTracker();
  const { currentUser, logout, isLoggingOut, showSessionWarning, setShowSessionWarning } = useSupabaseAuth();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  const [cloudAuthMessage, setCloudAuthMessage] = useState(
    () => (typeof window !== 'undefined' && window.__ttCloudAuthFailure) || '',
  );

  useEffect(() => {
    const onFailure = (e) => setCloudAuthMessage(e?.detail?.message || window.__ttCloudAuthFailure || '');
    window.addEventListener(CLOUD_AUTH_EVENT, onFailure);
    return () => window.removeEventListener(CLOUD_AUTH_EVENT, onFailure);
  }, []);

  const dismissCloudAuthMessage = () => {
    window.__ttCloudAuthFailure = '';
    setCloudAuthMessage('');
  };

  const [showUserSettingsModal, setShowUserSettingsModal] = useState(false);
  const [userSettingsDefaultTab, setUserSettingsDefaultTab] = useState('username');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [syncDirectionState, setSyncDirectionState] = useState(null);

  const handleRefresh = async () => {
    if (isRefreshing || !onRefresh) return;
    setIsRefreshing(true);
    setSyncDirectionState('pull');
    try {
      await onRefresh();
      await new Promise((resolve) => setTimeout(resolve, 400));
    } finally {
      setIsRefreshing(false);
      setSyncDirectionState(null);
    }
  };

  const handleSyncToCloud = async () => {
    if (isRefreshing || !onSyncToCloud) return;
    setIsRefreshing(true);
    setSyncDirectionState('push');
    try {
      await onSyncToCloud();
    } finally {
      setIsRefreshing(false);
      setSyncDirectionState(null);
    }
  };

  const handleSyncFromCloud = async () => {
    if (isRefreshing || !onSyncFromCloud) return;
    setIsRefreshing(true);
    setSyncDirectionState('pull');
    try {
      await onSyncFromCloud();
    } finally {
      setIsRefreshing(false);
      setSyncDirectionState(null);
    }
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
    setTheme(nextTheme);
  };

  const logoutFromCloudNotice = async () => {
    if (isLoggingOut) return;
    try {
      await logout();
    } finally {
      dismissCloudAuthMessage();
    }
  };

  const handleUserSettings = (defaultTab = 'username') => {
    const tab = typeof defaultTab === 'string' ? defaultTab : 'username';
    setUserSettingsDefaultTab(tab);
    setShowUserSettingsModal(true);
  };

  const displayName = getDisplayName(employee, currentUser);
  const initials = displayName ? getInitials(displayName) : (currentUser?.username ? currentUser.username.slice(0, 2).toUpperCase() : 'TT');

  const isAtelier = appStyle === 'atelier';
  const navItems = [
    { id: 'dashboard', label: isAtelier ? 'Journal' : 'Today' },
    { id: 'timesheet', label: isAtelier ? 'Ledger' : 'Timesheet' },
    { id: 'settings', label: 'Settings' },
  ];

  const pageTitle = navItems.find((item) => item.id === currentView)?.label || 'Today';
  const { greeting, subtitle } = useMemo(
    () => getHeaderGreeting({ displayName, entries, now }),
    [displayName, entries, now],
  );
  const modeIcon = theme === 'system' ? 'fa-circle-half-stroke' : activeTheme === 'dark' ? 'fa-sun' : 'fa-moon';
  const modeLabel = theme === 'system' ? 'Theme: System' : activeTheme === 'dark' ? 'Theme: Dark' : 'Theme: Light';

  return (
    <>
      <header className={`tt-header ${isHeaderCollapsed ? 'collapsed' : ''}`}>
        <div className="tt-header-inner">
          <div className="tt-header-left">
            <h1 className={`tt-header-title ${isAtelier ? 'tt-serif' : ''}`}>{pageTitle}</h1>
          </div>

          <div className="tt-header-center">
            <div className={`tt-header-greeting ${isAtelier ? 'tt-serif' : ''}`}>{greeting}</div>
            <div className="tt-header-quote">{subtitle}</div>
          </div>

          <div className="tt-header-right">
            <OfflineIndicator
              onRefresh={handleRefresh}
              onSyncToCloud={handleSyncToCloud}
              onSyncFromCloud={handleSyncFromCloud}
              isRefreshing={isRefreshing}
              syncAction={syncDirectionState}
            />

            <button
              type="button"
              className="tt-icon-btn"
              onClick={toggleTheme}
              title={modeLabel}
              aria-label={modeLabel}
            >
              <i className={`fa-solid ${modeIcon}`} aria-hidden="true" />
            </button>

            {currentUser && (
              <button
                type="button"
                className="tt-avatar-btn"
                onClick={() => handleUserSettings('username')}
                title="Account & Appearance"
                aria-label="Account and Appearance"
              >
                {initials}
              </button>
            )}
          </div>
        </div>
      </header>

      <Suspense fallback={null}>
        <UserSettingsModal
          isOpen={showUserSettingsModal}
          onClose={() => setShowUserSettingsModal(false)}
          defaultTab={userSettingsDefaultTab}
        />
      </Suspense>

      <SessionToast
        isVisible={showSessionWarning}
        message="You will be logged out in 5 minutes, click here to modify the session time"
        onClose={() => setShowSessionWarning(false)}
        onToastClick={() => {
          setShowSessionWarning(false);
          handleUserSettings('session');
        }}
      />
      <SessionToast
        isVisible={!!cloudAuthMessage}
        message={cloudAuthMessage}
        onClose={dismissCloudAuthMessage}
        onToastClick={dismissCloudAuthMessage}
        actionLabel={isLoggingOut ? 'Signing out…' : 'Log out'}
        actionBusy={isLoggingOut}
        onAction={logoutFromCloudNotice}
      />
    </>
  );
}

export default Header;
