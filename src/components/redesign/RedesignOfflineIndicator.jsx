import React, { useState, useEffect, useRef } from 'react';
import { useNetworkStatus } from '../../hooks/useNetworkStatus';
import { useOfflineQueue } from '../../hooks/useOfflineQueue';
import { useSupabaseAuth } from '../../context/SupabaseAuthContext';
import { useTimeEntry } from '../../context/TimeEntryContext';
import { backgroundSync } from '../../utils/backgroundSync';
import {
  getPendingTimeEntrySyncStatus,
  getPendingTimeEntryDeletesStatus,
} from '../../utils/timeEntrySyncStatus';
import {
  pickStatusBanner,
  OFFLINE_GRACE_MS,
  OFFLINE_BANNER_MS,
  BACK_ONLINE_MS,
} from '../../utils/statusBanner';
import '../../styles/offline-indicator.css';

const SYNC_STATUS_EVENT = 'time-entry-sync-status-changed';

const OfflineIndicator = ({
  onRefresh,
  onSyncToCloud,
  onSyncFromCloud,
  isRefreshing,
  syncAction = null,
}) => {
  const { isOnline, isSlowConnection } = useNetworkStatus();
  const { queuedRequests, isSyncing } = useOfflineQueue();
  const { currentUser } = useSupabaseAuth();
  const { lastRefreshed } = useTimeEntry();

  const [showOfflineBanner, setShowOfflineBanner] = useState(false);
  const [showBackOnline, setShowBackOnline] = useState(false);
  const offlineConfirmedRef = useRef(false);
  const [showSyncPopover, setShowSyncPopover] = useState(false);
  const [pendingLocalCount, setPendingLocalCount] = useState(0);
  const statusContainerRef = useRef(null);

  useEffect(() => {
    const refreshPendingCount = () => {
      if (!currentUser?.id) {
        setPendingLocalCount(0);
        return;
      }
      const syncPending = getPendingTimeEntrySyncStatus(currentUser.id).pending || 0;
      const deletePending = getPendingTimeEntryDeletesStatus(currentUser.id).pending || 0;
      setPendingLocalCount(syncPending + deletePending);
    };

    refreshPendingCount();
    window.addEventListener(SYNC_STATUS_EVENT, refreshPendingCount);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, refreshPendingCount);
  }, [currentUser?.id]);

  useEffect(() => {
    if (!showSyncPopover) return undefined;
    const handleOutside = (e) => {
      if (statusContainerRef.current && !statusContainerRef.current.contains(e.target)) {
        setShowSyncPopover(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setShowSyncPopover(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showSyncPopover]);

  useEffect(() => {
    if (!isOnline) {
      setShowBackOnline(false);
      let hideTimer;
      const showTimer = setTimeout(() => {
        offlineConfirmedRef.current = true;
        setShowOfflineBanner(true);
        hideTimer = setTimeout(() => setShowOfflineBanner(false), OFFLINE_BANNER_MS);
      }, OFFLINE_GRACE_MS);
      return () => {
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
      };
    }

    setShowOfflineBanner(false);
    if (!offlineConfirmedRef.current) return undefined;
    offlineConfirmedRef.current = false;
    setShowBackOnline(true);
    const timer = setTimeout(() => setShowBackOnline(false), BACK_ONLINE_MS);
    return () => clearTimeout(timer);
  }, [isOnline]);

  const handleStatusPillClick = () => {
    if (onSyncToCloud || onSyncFromCloud) {
      setShowSyncPopover((prev) => !prev);
      return;
    }
    if (onRefresh && !isRefreshing) {
      onRefresh();
    }
  };

  const handleForceSync = async () => {
    try {
      await backgroundSync.forceSync();
      if (onSyncToCloud) {
        await onSyncToCloud();
      } else if (onRefresh) {
        await onRefresh();
      }
    } catch (error) {
      console.warn('Force sync failed:', error);
    }
  };

  const handlePopoverSyncToCloud = async () => {
    setShowSyncPopover(false);
    if (isRefreshing) return;
    try {
      await backgroundSync.forceSync();
    } catch (err) {
      console.warn('Background queue flush failed:', err);
    }
    if (onSyncToCloud) {
      await onSyncToCloud();
    }
  };

  const handlePopoverSyncFromCloud = async () => {
    setShowSyncPopover(false);
    if (isRefreshing) return;
    if (onSyncFromCloud) {
      await onSyncFromCloud();
    } else if (onRefresh) {
      await onRefresh();
    }
  };

  const totalPendingBadge = (queuedRequests || 0) + pendingLocalCount;

  const activeBanner = pickStatusBanner({
    isOnline,
    showOfflineBanner,
    showBackOnline,
    isSyncing,
    queuedRequests,
    isSlowConnection,
  });

  const formatLastSynced = () => {
    if (!lastRefreshed) return 'Not pulled yet';
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(lastRefreshed).getTime()) / 1000));
    if (diffSec < 60) return 'Synced just now';
    if (diffSec < 3600) return `Synced ${Math.floor(diffSec / 60)}m ago`;
    return `Synced ${Math.floor(diffSec / 3600)}h ago`;
  };

  const statusLabel = isRefreshing
    ? (syncAction === 'push' ? 'Uploading' : syncAction === 'pull' ? 'Pulling' : 'Syncing')
    : (isOnline ? 'Synced' : 'Offline');

  return (
    <>
      <div className="bento-status-anchor tt-sync-anchor" ref={statusContainerRef}>
        <button
          type="button"
          className="tt-sync-pill"
          onClick={handleStatusPillClick}
          title="Cloud Sync options"
          aria-haspopup="menu"
          aria-expanded={showSyncPopover}
        >
          {isRefreshing ? (
            <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
          ) : (
            <span className={`tt-status-dot ${isOnline ? (isSlowConnection ? 'slow' : 'online') : 'offline'}`} />
          )}
          <span className="tt-sync-pill-text">{statusLabel}</span>
          {totalPendingBadge > 0 && (
            <span className="tt-sync-badge">{totalPendingBadge}</span>
          )}
        </button>

        <div className={`tt-sync-pop ${showSyncPopover ? 'open' : ''}`} role="menu" aria-label="Cloud sync actions">
          <div className="tt-sync-pop-head">
            <div className="tt-sync-pop-title">
              <span className={`tt-status-dot ${isOnline ? (isSlowConnection ? 'slow' : 'online') : 'offline'}`} />
              <span>{isOnline ? 'Cloud Sync · Online' : 'Cloud Sync · Offline'}</span>
            </div>
            <div className="tt-sync-pop-meta">
              {totalPendingBadge > 0 ? `${totalPendingBadge} pending · ` : ''}{formatLastSynced()}
            </div>
          </div>

          <div className="tt-sync-pop-actions">
            <button
              type="button"
              className="tt-btn tt-btn--secondary tt-sync-pop-btn"
              onClick={handlePopoverSyncToCloud}
              disabled={!isOnline || isRefreshing}
              role="menuitem"
            >
              <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" />
              <span>Sync to Cloud{totalPendingBadge > 0 ? ` (${totalPendingBadge})` : ''}</span>
            </button>
            <button
              type="button"
              className="tt-btn tt-btn--secondary tt-sync-pop-btn"
              onClick={handlePopoverSyncFromCloud}
              disabled={!isOnline || isRefreshing}
              role="menuitem"
            >
              <i className="fa-solid fa-cloud-arrow-down" aria-hidden="true" />
              <span>Sync from Cloud</span>
            </button>
          </div>
        </div>
      </div>

      {activeBanner === 'back-online' && (
        <div className="back-online-flash" role="status">
          <div className="back-online-content">
            <span className="back-online-icon">✅</span>
            <div className="back-online-text">
              <strong>Back Online</strong>
              <p>Your connection is back</p>
            </div>
          </div>
        </div>
      )}

      {activeBanner === 'offline' && (
        <div className="offline-banner" role="status">
          <div className="offline-banner-content">
            <span className="offline-banner-icon">📴</span>
            <div className="offline-banner-text">
              <strong>You&apos;re offline</strong>
              <p>
                {queuedRequests > 0
                  ? `${queuedRequests} actions queued for sync`
                  : 'Data will sync when you reconnect'}
              </p>
            </div>
            {queuedRequests > 0 && (
              <button
                className="sync-button"
                onClick={handleForceSync}
                disabled={!isOnline || isSyncing}
              >
                {isSyncing ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
          </div>
        </div>
      )}

      {activeBanner === 'queued' && (
        <div className="sync-notification">
          <div className="sync-notification-content">
            <span className="sync-icon">🔄</span>
            <div className="sync-text">
              <strong>{queuedRequests} actions to sync</strong>
              <p>Tap to sync your data</p>
            </div>
            <button
              className="sync-button"
              onClick={handleForceSync}
              disabled={isSyncing}
            >
              {isSyncing ? 'Syncing...' : 'Sync'}
            </button>
          </div>
        </div>
      )}

      {activeBanner === 'syncing' && (
        <div className="syncing-indicator" role="status">
          <div className="syncing-content">
            <span className="syncing-icon">🔄</span>
            <div className="syncing-text">
              <strong>Syncing data...</strong>
              <p>Please wait while we sync your changes</p>
            </div>
          </div>
        </div>
      )}

      {activeBanner === 'slow' && (
        <div className="slow-connection-warning" role="status">
          <div className="slow-connection-content">
            <span className="slow-connection-icon">🐢</span>
            <div className="slow-connection-text">
              <strong>Slow connection detected</strong>
              <p>Some features may be limited</p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default OfflineIndicator;
