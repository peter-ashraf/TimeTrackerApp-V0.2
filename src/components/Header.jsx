import React, { useState, useEffect, Suspense } from "react";
import { useTimeTracker } from '../context/TimeTrackerContext';
import { getDisplayName, getInitials } from '../utils/displayName';
import { useSupabaseAuth } from "../context/SupabaseAuthContext";
import OfflineIndicator from "./OfflineIndicator";
import LogoutModal from "./LogoutModal";
import SessionToast from "./SessionToast";
import { CLOUD_AUTH_EVENT } from '../utils/authHealth';
import { GlassButton } from '@pavlonekrasov/liquid-glass-web';
import { useGlassPrefs } from '../utils/glassPrefs';
import './bento-header.css';

// Lazy load modal components for better code splitting
const UserSettingsModal = React.lazy(() => import("./UserSettingsModal"));

function Header({ currentView, setCurrentView, isHeaderCollapsed, onRefresh, onSyncToCloud, onSyncFromCloud }) {
  const { theme, setTheme, activeTheme, employee } = useTimeTracker();
  const { currentUser, logout, isLoggingOut, showSessionWarning, setShowSessionWarning } = useSupabaseAuth();
  const { enabled: glassEnabled } = useGlassPrefs();
  
  const [cloudAuthMessage, setCloudAuthMessage] = useState(
    () => (typeof window !== 'undefined' && window.__ttCloudAuthFailure) || ''
  );

  // Non-destructive notice when a cloud pull failed authentication (data is left untouched)
  useEffect(() => {
    const onFailure = (e) => setCloudAuthMessage(e?.detail?.message || window.__ttCloudAuthFailure || '');
    window.addEventListener(CLOUD_AUTH_EVENT, onFailure);
    return () => window.removeEventListener(CLOUD_AUTH_EVENT, onFailure);
  }, []);

  const dismissCloudAuthMessage = () => {
    window.__ttCloudAuthFailure = '';
    setCloudAuthMessage('');
  };

  const [showLogoutModal, setShowLogoutModal] = useState(false);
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
      await new Promise(resolve => setTimeout(resolve, 600));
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
    let nextTheme;
    if (theme === 'light') nextTheme = 'dark';
    else if (theme === 'dark') nextTheme = 'system';
    else nextTheme = 'light';
    setTheme(nextTheme);
  };

  const handleNavClick = (view, event) => {
    setCurrentView(view);
    if (event && event.currentTarget) {
      event.currentTarget.blur();
    }
  };

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  // Keep the modal open with "Signing out…" until logout finishes (bounded
  // to a few seconds in SupabaseAuthContext), so the click has visible feedback.
  const confirmLogout = async () => {
    try {
      await logout();
    } finally {
      setShowLogoutModal(false);
    }
  };

  const cancelLogout = () => {
    if (isLoggingOut) return;
    setShowLogoutModal(false);
  };

  // "Log out" action on the cloud-auth notice: same logout as the header button.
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

  const closeUserSettings = () => {
    setShowUserSettingsModal(false);
  };

  const handleToastClick = () => {
    setShowSessionWarning(false);
    handleUserSettings('session');
  };

  const handleToastClose = () => {
    setShowSessionWarning(false);
  };

  const displayName = getDisplayName(employee, currentUser);

  const getPageTitle = () => {
    if (currentView === 'dashboard') return displayName ? `Hi, ${displayName.split(' ')[0]}` : 'Dashboard';
    if (currentView === 'timesheet') return 'Timesheet';
    if (currentView === 'settings') return 'Settings';
    return 'TimeTracker';
  };

  return (
    <>
      <header className={`bento-header ${isHeaderCollapsed ? "collapsed" : ""} ${glassEnabled ? "bento-header--glass" : ""}`}>
        {glassEnabled && <div className="bento-header-glass-backdrop" aria-hidden="true" />}
        <div className="bento-header-left">
          <div className="bento-logo">
            <i className="fa-regular fa-clock"></i>
          </div>
          <div style={{ fontSize: '1.2rem', fontWeight: 800, letterSpacing: '-0.02em', marginLeft: '4px', color: 'var(--text-primary)' }}>
            {getPageTitle()}
          </div>
        </div>

        <div className="bento-header-right">
          <OfflineIndicator
            onRefresh={handleRefresh}
            onSyncToCloud={handleSyncToCloud}
            onSyncFromCloud={handleSyncFromCloud}
            isRefreshing={isRefreshing}
            syncAction={syncDirectionState}
          />

          {glassEnabled ? (
            <GlassButton
              size="sm"
              type="button"
              className="lg-header-icon-btn"
              onClick={toggleTheme}
              title="Toggle theme"
              aria-label="Toggle theme"
            >
              <i className={`fa-solid ${theme === 'system' ? 'fa-circle-half-stroke' : theme === 'dark' ? 'fa-moon' : 'fa-sun'}`}></i>
            </GlassButton>
          ) : (
            <button
              className="bento-theme-btn"
              onClick={toggleTheme}
              title="Toggle theme"
            >
              <i className={`fa-solid ${theme === 'system' ? 'fa-circle-half-stroke' : theme === 'dark' ? 'fa-moon' : 'fa-sun'}`}></i>
            </button>
          )}

          {currentUser && (
            glassEnabled ? (
              <GlassButton
                size="sm"
                type="button"
                className="lg-header-icon-btn"
                onClick={handleLogout}
                title={isLoggingOut ? "Signing out…" : "Logout"}
                aria-label={isLoggingOut ? "Signing out" : "Logout"}
                disabled={isLoggingOut}
                aria-busy={isLoggingOut}
              >
                <i className={`fa-solid ${isLoggingOut ? 'fa-spinner fa-spin' : 'fa-arrow-right-from-bracket'}`}></i>
              </GlassButton>
            ) : (
              <button
                className="bento-theme-btn"
                onClick={handleLogout}
                title={isLoggingOut ? "Signing out…" : "Logout"}
                disabled={isLoggingOut}
                aria-busy={isLoggingOut}
              >
                <i className={`fa-solid ${isLoggingOut ? 'fa-spinner fa-spin' : 'fa-arrow-right-from-bracket'}`}></i>
              </button>
            )
          )}

          {currentUser && (
            glassEnabled ? (
              <GlassButton
                size="sm"
                type="button"
                className="lg-header-icon-btn lg-header-avatar-btn"
                onClick={() => handleUserSettings('username')}
                title="Settings & Profile"
                aria-label="Settings and Profile"
                optics={{ tintColor: activeTheme === 'light' ? '#0891b2' : '#00f0ff', bodyOpacity: 0.2 }}
              >
                <span className="lg-avatar-initials">
                  {displayName ? getInitials(displayName) : <i className="fa-solid fa-user" aria-hidden="true"></i>}
                </span>
              </GlassButton>
            ) : (
              <button
                className="bento-avatar-btn"
                onClick={() => handleUserSettings('username')}
                title="Settings & Profile"
              >
                <div className="avatar-circle">
                  {displayName ? getInitials(displayName) : <i className="fa-solid fa-user" aria-hidden="true"></i>}
                </div>
              </button>
            )
          )}
        </div>
      </header>

      <LogoutModal
        isOpen={showLogoutModal}
        onClose={cancelLogout}
        onConfirm={confirmLogout}
        isSigningOut={isLoggingOut}
      />
      <Suspense fallback={<div className="modal-loading-overlay">Loading...</div>}>
        <UserSettingsModal
          isOpen={showUserSettingsModal}
          onClose={closeUserSettings}
          defaultTab={userSettingsDefaultTab}
        />
      </Suspense>
      <SessionToast
        isVisible={showSessionWarning}
        message="You will be logged out in 5 minutes, click here to modify the session time"
        onClose={handleToastClose}
        onToastClick={handleToastClick}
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
