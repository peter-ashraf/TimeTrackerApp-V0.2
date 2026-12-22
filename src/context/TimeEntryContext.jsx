import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useSupabaseAuth } from './SupabaseAuthContext';
import { supabase } from './SupabaseAuthContext';
import { supabaseData } from '../utils/supabaseData';
import { setSimpleEncryptedItem, getSimpleEncryptedItem } from '../utils/simple-encryption';
import { multiTabSync } from '../utils/multiTabSync';
import { cacheManager } from '../utils/cacheManager';
import {
  clearPendingTimeEntrySync,
  clearPendingTimeEntryDeletes,
  getPendingTimeEntrySyncStatus,
  markPendingTimeEntrySync,
  readPendingTimeEntryDeletes,
} from '../utils/timeEntrySyncStatus';
import { syncTimeEntryToCloud } from '../utils/timeEntrySyncManager';
import {
  buildTimeEntrySyncPlan,
  buildPushTimeEntryPlan,
  buildPullTimeEntryPlan,
  normalizeDateKey as normalizeSyncDateKey,
} from '../utils/timeEntrySyncPlanner';
import { getLocalDateString } from '../utils/dateUtils';

const TimeEntryContext = createContext();

export const useTimeEntry = () => {
  const context = useContext(TimeEntryContext);
  if (!context) {
    throw new Error('useTimeEntry must be used within TimeEntryProvider');
  }
  return context;
};

export const TimeEntryProvider = ({ children }) => {
  const { currentUser, isAuthenticated, getUserData, saveUserData } = useSupabaseAuth();

  // Time Entries State
  const [entries, setEntries] = useState([]);
  const [lastSaved, setLastSaved] = useState(null);
  const [lastRefreshed, setLastRefreshed] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState({ message: '', type: '' });
  const [pendingConflicts, setPendingConflicts] = useState([]);
  const [conflictResolver, setConflictResolver] = useState(null);
  const [isConflictModalOpen, setIsConflictModalOpen] = useState(false);
  const [syncDirection, setSyncDirection] = useState(null);

  // Refs to track state
  const isRefreshingRef = useRef(false);
  const isLoadingRef = useRef(false);
  const loadedForUserRef = useRef(null); // user id whose local entries have been loaded
  const loadStartedAtRef = useRef(null);
  const isInitialSyncRef = useRef(true);
  const initialSyncTimeoutRef = useRef(null);
  const entriesRef = useRef(entries);
  const realtimeDebounceRef = useRef(null);
  const lastCloudFetchAtRef = useRef(0);
  const realtimeRetryTimeoutRef = useRef(null);
  const [realtimeRetryCount, setRealtimeRetryCount] = useState(0);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  // Helper functions
  const formatDate = useCallback((date) => {
    return getLocalDateString(date);
  }, []);

  const formatTime = useCallback((date) => {
    const d = new Date(date);
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const seconds = String(d.getSeconds()).padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
  }, []);

  const normalizeDateKey = useCallback(normalizeSyncDateKey, []);

  // Update entries function
  const updateEntries = useCallback((newEntries) => {
    setEntries(newEntries);
    if (!isRefreshingRef.current) {
      setLastSaved(new Date().toISOString());
    }
  }, []);

  // Save time entries data with enhanced retry logic and user feedback
  const saveTimeEntriesData = useCallback(async (entriesToSave, showAlert = null) => {
    if (!currentUser) return;

    setIsSaving(true);
    setSaveStatus({ message: 'Saving...', type: 'info' });

    let retryCount = 0;
    const maxRetries = 5;
    const baseRetryDelay = 1000;

    const attemptSave = async () => {
      try {
        // Always save to local storage first as backup
        clearPendingTimeEntryDeletes(currentUser.id, entriesToSave);
        const entriesKey = `timeEntries_${currentUser.id}`;
        let finalEntries;
        if (Array.isArray(entriesToSave)) {
          setSimpleEncryptedItem(entriesKey, entriesToSave, currentUser.username);
          setEntries(entriesToSave);
          finalEntries = entriesToSave;
        } else {
          // Use functional update to avoid stale closure issues and minimize dependency changes
          // Capture the updated entries for later use
          let updatedEntriesList;
          setEntries(prev => {
            const updatedEntries = prev.filter(e => e.date !== entriesToSave.date);
            updatedEntries.unshift(entriesToSave);

            // Sync to local storage within the update
            setSimpleEncryptedItem(entriesKey, updatedEntries, currentUser.username);
            
            // Also save to cacheManager for offline access - use updatedEntries to avoid stale closure
            try {
              cacheManager.setCachedData('timeEntries', updatedEntries);
            } catch (cacheError) {
              console.warn('Failed to save to cacheManager:', cacheError);
            }
            
            // Capture for later use in Supabase save
            updatedEntriesList = updatedEntries;
            
            return updatedEntries;
          });
          
          // Set finalEntries to the captured updated entries
          finalEntries = updatedEntriesList;
        }

        // Try to save to Supabase if online, authenticated, and not local-only
        if (currentUser && isAuthenticated && !currentUser.isLocalOnly && navigator.onLine) {
          try {
            // Add timeout to handle intermittent connectivity issues
            const savePromise = Array.isArray(entriesToSave)
              ? Promise.all(entriesToSave.map(entry => supabaseData.saveTimeEntry(currentUser.id, entry)))
              : supabaseData.saveTimeEntry(currentUser.id, entriesToSave);

            const savedData = await savePromise;

            // ✅ ADD THIS — merge returned Supabase id back into local state
            const returnedEntry = Array.isArray(savedData) ? savedData[0] : savedData;
            if (returnedEntry?.id && !Array.isArray(entriesToSave)) {
              setEntries(prev => {
                const repairedEntries = prev.map(e =>
                  normalizeDateKey(e.date) === normalizeDateKey(entriesToSave.date)
                    ? { ...e, ...returnedEntry }
                    : e
                );
                setSimpleEncryptedItem(entriesKey, repairedEntries, currentUser.username);
                try {
                  cacheManager.setCachedData('timeEntries', repairedEntries);
                } catch (cacheError) {
                  console.warn('Failed to cache saved entry with cloud id:', cacheError);
                }
                return repairedEntries;
              });
            }

            if (returnedEntry?.id || Array.isArray(entriesToSave)) {
              clearPendingTimeEntrySync(currentUser.id, entriesToSave);
            } else {
              markPendingTimeEntrySync(currentUser.id, entriesToSave, 'missing_cloud_id');
            }
            setLastSaved(new Date().toISOString());
            return { success: true, savedTo: 'supabase' };
          } catch (saveError) {
            console.error('[Save] Supabase save failed:', saveError.message);
            // For intermittent issues, continue with local save and don't retry
            markPendingTimeEntrySync(currentUser.id, entriesToSave, 'connectivity_issue');
            setLastSaved(new Date().toISOString());
            return { success: true, savedTo: 'local', reason: 'connectivity_issue' };
          }
        } else {
          if (isAuthenticated && !currentUser.isLocalOnly) {
            markPendingTimeEntrySync(currentUser.id, entriesToSave, navigator.onLine ? 'local_only' : 'offline');
          }
          setLastSaved(new Date().toISOString());
          return { success: true, savedTo: 'local' };
        }
      } catch (error) {
        console.error(`Save attempt ${retryCount + 1} failed:`, error);

        // Handle auth-related errors - don't retry these
        if (error.status === 401 || error.status === 406 || (error.message && (error.message.includes('401') || error.message.includes('406')))) {
          if (showAlert) {
            showAlert('Authentication issue. Data saved locally only.', 'warning');
          }
          return { success: false, error: 'auth', savedTo: 'local' };
        }

        // Handle network errors with exponential backoff
        if (retryCount < maxRetries) {
          retryCount++;
          const exponentialDelay = baseRetryDelay * Math.pow(2, retryCount - 1);
          const jitter = Math.random() * 0.1 * exponentialDelay; // Add 10% jitter
          const delay = exponentialDelay + jitter;

          if (showAlert && retryCount === 2) {
            showAlert('Connection issues. Retrying save...', 'info');
          }

          await new Promise(resolve => setTimeout(resolve, delay));
          return attemptSave();
        } else {
          // Max retries reached - data is already saved locally
          if (showAlert) {
            showAlert('Failed to save to server. Data saved locally.', 'error');
          }
          return { success: false, error: 'max_retries', savedTo: 'local' };
        }
      }
    };

    try {
      const result = await attemptSave();
      return result;
    } finally {
      // Clear save status after a delay
      setTimeout(() => {
        setIsSaving(false);
        setSaveStatus({ message: '', type: '' });
      }, 2000);
    }
  }, [currentUser, isAuthenticated, normalizeDateKey]);

  // Load time entries data
  const loadTimeEntriesData = useCallback(async (options = {}) => {
    const forceConflictCheck = options?.forceConflictCheck === true;
    const fetchTimeoutMs = options?.fetchTimeoutMs ?? (forceConflictCheck ? 30000 : 20000);
    const waitForCurrentSyncMs = options?.waitForCurrentSyncMs ?? 0;
    const staleLoadMs = Math.max(fetchTimeoutMs + 15000, 45000);

    if (!currentUser || !isAuthenticated) {
      return {
        success: false,
        reason: 'not_authenticated',
        message: 'You are not signed in.'
      };
    }

    if (isLoadingRef.current) {
      const loadAge = Date.now() - (loadStartedAtRef.current || 0);

      if (loadAge > staleLoadMs) {
        console.warn(`[Sync] Clearing stale sync guard after ${Math.round(loadAge / 1000)} seconds`);
        isLoadingRef.current = false;
        loadStartedAtRef.current = null;
      } else if (waitForCurrentSyncMs > 0) {
        const waitStartedAt = Date.now();

        while (
          isLoadingRef.current &&
          Date.now() - waitStartedAt < waitForCurrentSyncMs
        ) {
          await new Promise(resolve => setTimeout(resolve, 250));
        }

        if (isLoadingRef.current) {
          return {
            success: false,
            skipped: true,
            reason: 'already_loading',
            message: 'A sync is already running. Please try again in a few seconds.'
          };
        }
      } else {
        return {
          success: false,
          skipped: true,
          reason: 'already_loading',
          message: 'A sync is already running.'
        };
      }
    }

    const sortEntries = (entryList) =>
      [...entryList].sort((a, b) => normalizeDateKey(b.date).localeCompare(normalizeDateKey(a.date)));

    const persistEntriesSnapshot = (entryList) => {
      if (!currentUser || !Array.isArray(entryList)) return;

      try {
        const entriesKey = `timeEntries_${currentUser.id}`;
        setSimpleEncryptedItem(entriesKey, entryList, currentUser.username);
      } catch (storageError) {
        console.warn('Failed to persist synced entries to local storage:', storageError);
      }

      try {
        cacheManager.setCachedData('timeEntries', entryList);
      } catch (cacheError) {
        console.warn('Failed to persist synced entries to cache:', cacheError);
      }
    };

    const syncResult = {
      success: true,
      source: navigator.onLine ? 'cloud' : 'local',
      localCount: 0,
      remoteCount: 0,
      mergedCount: 0,
      pulledCount: 0,
      uploadCount: 0,
      failedUploadCount: 0,
      conflictCount: 0,
      requiresResolution: false,
      message: ''
    };

    const uploadLocalEntries = async (entriesToUpload) => {
      if (!entriesToUpload.length) return { uploaded: 0, failed: 0 };

      console.log(`[Sync] Uploading ${entriesToUpload.length} local entries to Supabase...`);

      const uploadResults = await Promise.all(
        entriesToUpload.map(async (entry) => {
          const result = await syncTimeEntryToCloud({
            userId: currentUser.id,
            entry,
            saveTimeEntry: (userId, entryToSave) => supabaseData.saveTimeEntry(userId, entryToSave),
          });

          if (result.returnedEntry?.id) {
            setEntries(prev => prev.map(e =>
              normalizeDateKey(e.date) === normalizeDateKey(entry.date)
                ? { ...e, id: result.returnedEntry.id }
                : e
            ));
          }

          if (!result.success) {
            console.error(`[Sync] Failed to upload entry for ${entry.date}:`, result.error);
          }

          return result;
        })
      );

      return {
        uploaded: uploadResults.filter(result => result.success).length,
        failed: uploadResults.filter(result => !result.success).length,
        returnedEntries: uploadResults
          .filter(result => result.success && result.returnedEntry)
          .map(result => result.returnedEntry)
      };
    };

    try {
      isLoadingRef.current = true;
      loadStartedAtRef.current = Date.now();

      let localEntries = [];

      if (forceConflictCheck) {
        localEntries = entriesRef.current || [];
      } else {
        // Try cacheManager first for instant loading
        try {
          const cachedEntries = await cacheManager.getCachedData('timeEntries', null);
          if (cachedEntries && cachedEntries.length > 0) {
            localEntries = cachedEntries;
          }
        } catch (cacheError) {
          console.warn('CacheManager failed, falling back to localStorage:', cacheError);
        }

        // Fallback to encrypted localStorage if cacheManager fails or returns empty
        if (localEntries.length === 0) {
          const entriesKey = `timeEntries_${currentUser.id}`;
          localEntries = getSimpleEncryptedItem(entriesKey, currentUser.username) || [];
        }

        setEntries(sortEntries(localEntries));
      }

      // Local entries are now in state: the persist effect may write for this user.
      loadedForUserRef.current = currentUser.id;

      syncResult.localCount = localEntries.length;

      if (!navigator.onLine || currentUser.isLocalOnly || !currentUser) {
        syncResult.source = 'local';
        syncResult.mergedCount = localEntries.length;
        syncResult.message = currentUser.isLocalOnly
          ? 'Loaded local entries. This account is local only.'
          : 'Loaded local entries. Cloud sync will run when you are online.';
        return syncResult;
      }

      // Auth failures are retried once after a session refresh, then surfaced; local data is kept.
      const entriesData = await supabaseData
        .getTimeEntriesWithAuthRecovery(currentUser.id, { timeoutMs: fetchTimeoutMs })
        .catch(err => {
          if (err.isAuthFailure) {
            throw new Error('Session expired while fetching cloud entries.');
          }
          throw err;
        });
      lastCloudFetchAtRef.current = Date.now();
      setLastRefreshed(new Date().toISOString());
      syncResult.remoteCount = entriesData?.length || 0;

      const pendingSync = getPendingTimeEntrySyncStatus(currentUser.id);
      const {
        entriesToUpload,
        finalEntries,
        conflicts,
        pulledCount,
      } = buildTimeEntrySyncPlan({
        localEntries,
        remoteEntries: entriesData || [],
        pendingSyncDates: pendingSync.dates,
      });

      syncResult.pulledCount = pulledCount;

      finalEntries.forEach((entry) => {
        if (entry?.id) {
          clearPendingTimeEntrySync(currentUser.id, entry);
        }
      });

      syncResult.conflictCount = conflicts.length;
      syncResult.uploadCount = entriesToUpload.length;

      const conflictDates = new Set(conflicts.map(conflict => normalizeDateKey(conflict.date)));
      const cloudConfirmedEntries = (entriesData || []).filter(entry =>
        entry?.id && !conflictDates.has(normalizeDateKey(entry.date))
      );
      if (cloudConfirmedEntries.length > 0) {
        clearPendingTimeEntrySync(currentUser.id, cloudConfirmedEntries);
      }

      if (conflicts.length > 0) {
        console.log(`[Sync] Found ${conflicts.length} conflicts, pausing sync for user resolution`);
        
        const entriesWithLocalConflicts = sortEntries([
          ...finalEntries,
          ...conflicts.map(c => c.localEntry)
        ]);
        setEntries(entriesWithLocalConflicts);
        persistEntriesSnapshot(entriesWithLocalConflicts);

        // Batch both state updates together so the modal never sees an empty
        // conflicts array on the first render (race condition fix).
        setSyncDirection(null);
        setPendingConflicts(conflicts);
        setConflictResolver(() => async (resolutions) => {
          const resolutionMap = new Map(resolutions.map(r => [r.entryId || r.date, r]));
          let mergedEntries = [...finalEntries];

          const localEntriesToUpload = [...entriesToUpload];
          const remoteEntriesToDelete = [];
          const datesToClearSync = [];
          const datesToClearDelete = [];

          conflicts.forEach(conflict => {
            const resolution = resolutionMap.get(conflict.entryId || conflict.date);
            if (!resolution) return;
            const { choice, chosenEntry } = resolution;

            mergedEntries = mergedEntries.filter(e => normalizeDateKey(e.date) !== conflict.date);

            if (chosenEntry?._isDeleted || chosenEntry?._isMissingRemote) {
              if (choice === 'local' && conflict.localEntry?._isDeleted && conflict.remoteEntry?.id) {
                remoteEntriesToDelete.push(conflict.remoteEntry);
              } else {
                datesToClearDelete.push(conflict.date);
                datesToClearSync.push(conflict.date);
              }
            } else if (chosenEntry) {
              mergedEntries.push(chosenEntry);
              if (choice === 'local') {
                localEntriesToUpload.push(chosenEntry);
                datesToClearDelete.push(conflict.date);
              } else {
                datesToClearSync.push(conflict.date);
                datesToClearDelete.push(conflict.date);
              }
            }
          });

          const finalMerged = sortEntries(mergedEntries);
          setEntries(finalMerged);
          persistEntriesSnapshot(finalMerged);

          setPendingConflicts([]);
          setConflictResolver(null);
          setSyncDirection(null);
          setIsConflictModalOpen(false);

          if (datesToClearSync.length > 0) {
            clearPendingTimeEntrySync(currentUser.id, datesToClearSync);
          }
          if (datesToClearDelete.length > 0) {
            clearPendingTimeEntryDeletes(currentUser.id, datesToClearDelete);
          }

          if (remoteEntriesToDelete.length > 0) {
            await Promise.all(remoteEntriesToDelete.map(async (entry) => {
              const delRes = await supabaseData.deleteTimeEntry({
                id: entry.id,
                userId: currentUser.id,
                date: entry.date,
              });
              if (delRes?.success) {
                clearPendingTimeEntryDeletes(currentUser.id, entry.date);
              }
            }));
          }

          if (localEntriesToUpload.length > 0) {
            uploadLocalEntries(localEntriesToUpload).catch(err => {
              console.error('[Sync] Error uploading user-chosen entries:', err);
            });
          }
        });
        // Open the modal AFTER setting conflicts and resolver so the modal
        // always has a populated conflicts array on its first render.
        setIsConflictModalOpen(true);
        syncResult.requiresResolution = true;
        syncResult.mergedCount = finalEntries.length;
        syncResult.message = `Found ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}. Resolve the modal to finish syncing.`;
        return syncResult;
      }

      const sortedFinalEntries = sortEntries(finalEntries);
      setPendingConflicts([]);
      setConflictResolver(null);
      setIsConflictModalOpen(false);
      setEntries(sortedFinalEntries);
      persistEntriesSnapshot(sortedFinalEntries);
      syncResult.mergedCount = sortedFinalEntries.length;
      syncResult.mergedEntries = sortedFinalEntries;

      const uploadSummary = await uploadLocalEntries(entriesToUpload);
      syncResult.uploadCount = uploadSummary.uploaded;
      syncResult.failedUploadCount = uploadSummary.failed;

      if (uploadSummary.returnedEntries?.length) {
        const returnedByDate = new Map(
          uploadSummary.returnedEntries.map((entry) => [normalizeDateKey(entry.date), entry])
        );
        const postUploadEntries = sortEntries(
          sortedFinalEntries.map((entry) => {
            const returnedEntry = returnedByDate.get(normalizeDateKey(entry.date));
            return returnedEntry ? { ...entry, ...returnedEntry } : entry;
          })
        );

        setEntries(postUploadEntries);
        persistEntriesSnapshot(postUploadEntries);
        syncResult.mergedCount = postUploadEntries.length;
        syncResult.mergedEntries = postUploadEntries;
      }

      if (syncResult.failedUploadCount > 0) {
        syncResult.success = false;
        syncResult.message = `Cloud fetch worked, but ${syncResult.failedUploadCount} local entr${syncResult.failedUploadCount === 1 ? 'y' : 'ies'} could not upload.`;
      } else if (syncResult.pulledCount > 0 || syncResult.uploadCount > 0) {
        syncResult.message = `Sync completed. Pulled ${syncResult.pulledCount} cloud entr${syncResult.pulledCount === 1 ? 'y' : 'ies'} and uploaded ${syncResult.uploadCount} local entr${syncResult.uploadCount === 1 ? 'y' : 'ies'}.`;
      } else {
        syncResult.message = `Sync completed. ${syncResult.remoteCount} cloud entr${syncResult.remoteCount === 1 ? 'y' : 'ies'} checked.`;
      }

      return syncResult;
    } catch (error) {
      console.error('Failed to fetch from Supabase, staying with local data', error);
      return {
        ...syncResult,
        success: false,
        source: 'local',
        reason: 'cloud_fetch_failed',
        error,
        message: error.message || 'Failed to fetch cloud entries.'
      };
    } finally {
      isLoadingRef.current = false;
      loadStartedAtRef.current = null;
    }
  }, [currentUser, isAuthenticated, normalizeDateKey]);

  // Explicit Push: Sync local entries & pending deletes to cloud, triggering ConflictResolutionModal on divergence
  const syncEntriesToCloud = useCallback(async (options = {}) => {
    const fetchTimeoutMs = options?.fetchTimeoutMs ?? 30000;
    const waitForCurrentSyncMs = options?.waitForCurrentSyncMs ?? 10000;
    const staleLoadMs = Math.max(fetchTimeoutMs + 15000, 45000);

    if (!currentUser || !isAuthenticated) {
      return { success: false, reason: 'not_authenticated', message: 'You are not signed in.' };
    }
    if (currentUser.isLocalOnly) {
      return { success: false, reason: 'local_only', message: 'This account is local only.' };
    }
    if (!navigator.onLine) {
      return { success: false, reason: 'offline', message: 'You are offline. Connect to sync to cloud.' };
    }

    if (isLoadingRef.current) {
      const loadAge = Date.now() - (loadStartedAtRef.current || 0);
      if (loadAge > staleLoadMs) {
        isLoadingRef.current = false;
        loadStartedAtRef.current = null;
      } else if (waitForCurrentSyncMs > 0) {
        const waitStartedAt = Date.now();
        while (isLoadingRef.current && Date.now() - waitStartedAt < waitForCurrentSyncMs) {
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
      if (isLoadingRef.current) {
        return { success: false, skipped: true, reason: 'already_loading', message: 'A sync is already running.' };
      }
    }

    const sortEntries = (entryList) =>
      [...entryList].sort((a, b) => normalizeDateKey(b.date).localeCompare(normalizeDateKey(a.date)));

    const persistEntriesSnapshot = (entryList) => {
      if (!currentUser || !Array.isArray(entryList)) return;
      try {
        setSimpleEncryptedItem(`timeEntries_${currentUser.id}`, entryList, currentUser.username);
      } catch (storageError) {
        console.warn('Failed to persist entries:', storageError);
      }
      try {
        cacheManager.setCachedData('timeEntries', entryList);
      } catch (cacheError) {
        console.warn('Failed to cache entries:', cacheError);
      }
    };

    const uploadLocalEntries = async (entriesToUpload) => {
      if (!entriesToUpload.length) return { uploaded: 0, failed: 0, returnedEntries: [] };
      const uploadResults = await Promise.all(
        entriesToUpload.map(async (entry) => syncTimeEntryToCloud({
          userId: currentUser.id,
          entry,
          saveTimeEntry: (userId, entryToSave) => supabaseData.saveTimeEntry(userId, entryToSave),
        }))
      );
      return {
        uploaded: uploadResults.filter(r => r.success).length,
        failed: uploadResults.filter(r => !r.success).length,
        returnedEntries: uploadResults.filter(r => r.success && r.returnedEntry).map(r => r.returnedEntry),
      };
    };

    const deleteCloudEntries = async (entriesToDelete) => {
      if (!entriesToDelete.length) return { deleted: 0, failed: 0 };
      const results = await Promise.all(
        entriesToDelete.map(async (entry) => {
          const res = await supabaseData.deleteTimeEntry({
            id: entry.id,
            userId: currentUser.id,
            date: entry.date,
          });
          if (res?.success) {
            clearPendingTimeEntryDeletes(currentUser.id, entry.date);
          }
          return res;
        })
      );
      return {
        deleted: results.filter(r => r?.success).length,
        failed: results.filter(r => !r?.success).length,
      };
    };

    try {
      isLoadingRef.current = true;
      loadStartedAtRef.current = Date.now();

      const localEntries = entriesRef.current || [];
      const pendingDeletes = readPendingTimeEntryDeletes(currentUser.id);
      const remoteEntries = await supabaseData.getTimeEntries(currentUser.id, { timeoutMs: fetchTimeoutMs });
      lastCloudFetchAtRef.current = Date.now();

      const {
        finalEntries,
        entriesToUpload,
        entriesToDeleteFromCloud,
        resolvedDeleteDates,
        conflicts,
        alreadySyncedCount,
        remoteOnlyCount,
      } = buildPushTimeEntryPlan({
        localEntries,
        remoteEntries: remoteEntries || [],
        pendingDeletes,
      });

      if (resolvedDeleteDates.length > 0) {
        clearPendingTimeEntryDeletes(currentUser.id, resolvedDeleteDates);
      }

      const conflictDates = new Set(conflicts.map(c => normalizeDateKey(c.date)));
      const confirmedLocalDates = finalEntries
        .filter(e => e?.id && !conflictDates.has(normalizeDateKey(e.date)))
        .map(e => e.date);
      if (confirmedLocalDates.length > 0) {
        clearPendingTimeEntrySync(currentUser.id, confirmedLocalDates);
      }

      if (conflicts.length > 0) {
        setSyncDirection('push');
        setPendingConflicts(conflicts);
        setConflictResolver(() => async (resolutions) => {
          const resolutionMap = new Map(resolutions.map(r => [r.entryId || r.date, r]));
          let mergedEntries = [...finalEntries];
          const toUpload = [...entriesToUpload];
          const toDelete = [...entriesToDeleteFromCloud];
          const syncDatesToClear = [];
          const deleteDatesToClear = [];

          conflicts.forEach(conflict => {
            const resolution = resolutionMap.get(conflict.entryId || conflict.date);
            if (!resolution) return;
            const { choice, chosenEntry } = resolution;

            mergedEntries = mergedEntries.filter(e => normalizeDateKey(e.date) !== conflict.date);
            if (chosenEntry?._isDeleted) {
              if (conflict.remoteEntry?.id) {
                toDelete.push(conflict.remoteEntry);
              } else {
                deleteDatesToClear.push(conflict.date);
              }
            } else if (chosenEntry) {
              mergedEntries.push(chosenEntry);
              if (choice === 'local') {
                toUpload.push(chosenEntry);
                deleteDatesToClear.push(conflict.date);
              } else {
                syncDatesToClear.push(conflict.date);
                deleteDatesToClear.push(conflict.date);
              }
            }
          });

          const sortedMerged = sortEntries(mergedEntries);
          setEntries(sortedMerged);
          persistEntriesSnapshot(sortedMerged);

          setPendingConflicts([]);
          setConflictResolver(null);
          setSyncDirection(null);
          setIsConflictModalOpen(false);

          if (syncDatesToClear.length > 0) clearPendingTimeEntrySync(currentUser.id, syncDatesToClear);
          if (deleteDatesToClear.length > 0) clearPendingTimeEntryDeletes(currentUser.id, deleteDatesToClear);

          await deleteCloudEntries(toDelete);
          const uploadSummary = await uploadLocalEntries(toUpload);
          if (uploadSummary.returnedEntries?.length) {
            const returnedByDate = new Map(uploadSummary.returnedEntries.map(e => [normalizeDateKey(e.date), e]));
            const postUpload = sortEntries(sortedMerged.map(e => {
              const ret = returnedByDate.get(normalizeDateKey(e.date));
              return ret ? { ...e, ...ret } : e;
            }));
            setEntries(postUpload);
            persistEntriesSnapshot(postUpload);
          }
        });
        setIsConflictModalOpen(true);

        return {
          success: true,
          requiresResolution: true,
          conflictCount: conflicts.length,
          message: `Found ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} between your device and cloud. Resolve the modal to finish syncing to cloud.`,
        };
      }

      const sortedFinal = sortEntries(finalEntries);
      setEntries(sortedFinal);
      persistEntriesSnapshot(sortedFinal);

      const deleteSummary = await deleteCloudEntries(entriesToDeleteFromCloud);
      const uploadSummary = await uploadLocalEntries(entriesToUpload);

      let postEntries = sortedFinal;
      if (uploadSummary.returnedEntries?.length) {
        const returnedByDate = new Map(uploadSummary.returnedEntries.map(e => [normalizeDateKey(e.date), e]));
        postEntries = sortEntries(sortedFinal.map(e => {
          const ret = returnedByDate.get(normalizeDateKey(e.date));
          return ret ? { ...e, ...ret } : e;
        }));
        setEntries(postEntries);
        persistEntriesSnapshot(postEntries);
      }

      const totalFailed = deleteSummary.failed + uploadSummary.failed;
      const parts = [];
      if (uploadSummary.uploaded > 0) parts.push(`uploaded ${uploadSummary.uploaded}`);
      if (deleteSummary.deleted > 0) parts.push(`deleted ${deleteSummary.deleted} from cloud`);
      if (parts.length === 0 && alreadySyncedCount > 0) parts.push(`all ${alreadySyncedCount} local entries are up to date`);
      if (remoteOnlyCount > 0) parts.push(`${remoteOnlyCount} cloud-only entr${remoteOnlyCount === 1 ? 'y' : 'ies'} kept in cloud`);

      return {
        success: totalFailed === 0,
        uploadCount: uploadSummary.uploaded,
        deletedCount: deleteSummary.deleted,
        failedUploadCount: totalFailed,
        alreadySyncedCount,
        remoteOnlyCount,
        mergedEntries: postEntries,
        message: totalFailed > 0
          ? `Sync to cloud partially completed (${totalFailed} failed).`
          : `Synced to cloud: ${parts.join(', ') || 'nothing pending'}.`,
      };
    } catch (error) {
      console.error('[Sync to Cloud] Failed:', error);
      return {
        success: false,
        reason: 'cloud_push_failed',
        error,
        message: error.message || 'Failed to sync to cloud.',
      };
    } finally {
      isLoadingRef.current = false;
      loadStartedAtRef.current = null;
    }
  }, [currentUser, isAuthenticated, normalizeDateKey]);

  // Explicit Pull: Align local storage with cloud entries, triggering ConflictResolutionModal if local data diverges
  const syncEntriesFromCloud = useCallback(async (options = {}) => {
    const fetchTimeoutMs = options?.fetchTimeoutMs ?? 30000;
    const waitForCurrentSyncMs = options?.waitForCurrentSyncMs ?? 10000;
    const staleLoadMs = Math.max(fetchTimeoutMs + 15000, 45000);

    if (!currentUser || !isAuthenticated) {
      return { success: false, reason: 'not_authenticated', message: 'You are not signed in.' };
    }
    if (currentUser.isLocalOnly) {
      return { success: false, reason: 'local_only', message: 'This account is local only.' };
    }
    if (!navigator.onLine) {
      return { success: false, reason: 'offline', message: 'You are offline. Connect to sync from cloud.' };
    }

    if (isLoadingRef.current) {
      const loadAge = Date.now() - (loadStartedAtRef.current || 0);
      if (loadAge > staleLoadMs) {
        isLoadingRef.current = false;
        loadStartedAtRef.current = null;
      } else if (waitForCurrentSyncMs > 0) {
        const waitStartedAt = Date.now();
        while (isLoadingRef.current && Date.now() - waitStartedAt < waitForCurrentSyncMs) {
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
      if (isLoadingRef.current) {
        return { success: false, skipped: true, reason: 'already_loading', message: 'A sync is already running.' };
      }
    }

    const sortEntries = (entryList) =>
      [...entryList].sort((a, b) => normalizeDateKey(b.date).localeCompare(normalizeDateKey(a.date)));

    const persistEntriesSnapshot = (entryList) => {
      if (!currentUser || !Array.isArray(entryList)) return;
      try {
        setSimpleEncryptedItem(`timeEntries_${currentUser.id}`, entryList, currentUser.username);
      } catch (storageError) {
        console.warn('Failed to persist pulled entries:', storageError);
      }
      try {
        cacheManager.setCachedData('timeEntries', entryList);
      } catch (cacheError) {
        console.warn('Failed to cache pulled entries:', cacheError);
      }
    };

    try {
      isLoadingRef.current = true;
      loadStartedAtRef.current = Date.now();

      const localEntries = entriesRef.current || [];
      const pendingSync = getPendingTimeEntrySyncStatus(currentUser.id);
      const pendingDeletes = readPendingTimeEntryDeletes(currentUser.id);
      const remoteEntries = await supabaseData.getTimeEntries(currentUser.id, { timeoutMs: fetchTimeoutMs });
      lastCloudFetchAtRef.current = Date.now();

      const {
        finalEntries,
        conflicts,
        pulledCount,
        preservedLocalCount,
      } = buildPullTimeEntryPlan({
        localEntries,
        remoteEntries: remoteEntries || [],
        pendingSyncDates: pendingSync.dates,
        pendingDeletes,
      });

      if (conflicts.length > 0) {
        setSyncDirection('pull');
        setPendingConflicts(conflicts);
        setConflictResolver(() => async (resolutions) => {
          const resolutionMap = new Map(resolutions.map(r => [r.entryId || r.date, r]));
          let mergedEntries = [...finalEntries];
          const datesToClearSync = [];
          const datesToClearDelete = [];
          const localChoicesToMark = [];

          conflicts.forEach(conflict => {
            const resolution = resolutionMap.get(conflict.entryId || conflict.date);
            if (!resolution) return;
            const { choice, chosenEntry } = resolution;

            mergedEntries = mergedEntries.filter(e => normalizeDateKey(e.date) !== conflict.date);
            if (chosenEntry?._isDeleted || chosenEntry?._isMissingRemote) {
              datesToClearSync.push(conflict.date);
              if (choice === 'remote') {
                datesToClearDelete.push(conflict.date);
              }
            } else if (chosenEntry) {
              mergedEntries.push(chosenEntry);
              if (choice === 'remote') {
                datesToClearSync.push(conflict.date);
                datesToClearDelete.push(conflict.date);
              } else {
                localChoicesToMark.push(chosenEntry);
                datesToClearDelete.push(conflict.date);
              }
            }
          });

          const sortedMerged = sortEntries(mergedEntries);
          setEntries(sortedMerged);
          persistEntriesSnapshot(sortedMerged);

          setPendingConflicts([]);
          setConflictResolver(null);
          setSyncDirection(null);
          setIsConflictModalOpen(false);

          if (datesToClearSync.length > 0) clearPendingTimeEntrySync(currentUser.id, datesToClearSync);
          if (datesToClearDelete.length > 0) clearPendingTimeEntryDeletes(currentUser.id, datesToClearDelete);
          if (localChoicesToMark.length > 0) {
            markPendingTimeEntrySync(currentUser.id, localChoicesToMark, 'conflict_kept_local');
          }
          setLastRefreshed(new Date().toISOString());
        });
        setIsConflictModalOpen(true);

        return {
          success: true,
          requiresResolution: true,
          conflictCount: conflicts.length,
          message: `Found ${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} with local data. Resolve the modal to finish syncing from cloud.`,
        };
      }

      const sortedFinal = sortEntries(finalEntries);
      setPendingConflicts([]);
      setConflictResolver(null);
      setSyncDirection(null);
      setIsConflictModalOpen(false);
      setEntries(sortedFinal);
      persistEntriesSnapshot(sortedFinal);

      const syncedRemoteDates = (remoteEntries || [])
        .filter(entry => entry?.id)
        .map(entry => entry.date);
      if (syncedRemoteDates.length > 0) {
        clearPendingTimeEntrySync(currentUser.id, syncedRemoteDates);
      }

      setLastRefreshed(new Date().toISOString());

      return {
        success: true,
        pulledCount,
        preservedLocalCount,
        remoteCount: remoteEntries?.length || 0,
        mergedEntries: sortedFinal,
        message: pulledCount > 0
          ? `Synced from cloud: pulled ${pulledCount} entr${pulledCount === 1 ? 'y' : 'ies'}${preservedLocalCount > 0 ? ` (${preservedLocalCount} unuploaded local kept)` : ''}.`
          : `Local storage matches cloud (${remoteEntries?.length || 0} cloud entries checked).`,
      };
    } catch (error) {
      console.error('[Sync from Cloud] Failed:', error);
      return {
        success: false,
        reason: 'cloud_pull_failed',
        error,
        message: error.message || 'Failed to sync from cloud.',
      };
    } finally {
      isLoadingRef.current = false;
      loadStartedAtRef.current = null;
    }
  }, [currentUser, isAuthenticated, normalizeDateKey]);

  // Only save local storage heavily on array change.
  // We remove the cloud save from here to prevent loops on 100 items.
  useEffect(() => {
    if (!currentUser || !entries) return;
    if (isRefreshingRef.current) return;
    // Don't persist before the initial load for this user finished (entries is still the initial []).
    if (loadedForUserRef.current !== currentUser.id) return;

    // Skip save status updates during initial sync
    const isInitialSync = isInitialSyncRef.current;
    if (isInitialSync) {
      // Just save to localStorage without triggering save status
      const entriesKey = `timeEntries_${currentUser.id}`;
      setSimpleEncryptedItem(entriesKey, entries, currentUser.username);
      multiTabSync.notifyDataChange('timeEntries', entries, currentUser.username);
      // Also save to cacheManager, but only if data is not empty
      if (entries.length > 0) {
        try {
          cacheManager.setCachedData('timeEntries', entries);
        } catch (cacheError) {
          console.warn('Failed to save to cacheManager in useEffect:', cacheError);
        }
      }
      return;
    }

    // Always store to local encrypted storage instantly for offline access
    const entriesKey = `timeEntries_${currentUser.id}`;
    setSimpleEncryptedItem(entriesKey, entries, currentUser.username);
    multiTabSync.notifyDataChange('timeEntries', entries, currentUser.username);
    // Also save to cacheManager, but only if data is not empty
    if (entries.length > 0) {
      try {
        cacheManager.setCachedData('timeEntries', entries);
      } catch (cacheError) {
        console.warn('Failed to save to cacheManager in useEffect:', cacheError);
      }
    }
  }, [entries, currentUser]);

  // Load entries when user changes
  useEffect(() => {
    if (currentUser && isAuthenticated) {
      loadTimeEntriesData();
      // Clear initial sync flag after 3 seconds to prevent save status
      if (initialSyncTimeoutRef.current) {
        clearTimeout(initialSyncTimeoutRef.current);
      }
      initialSyncTimeoutRef.current = setTimeout(() => {
        isInitialSyncRef.current = false;
      }, 3000);
    } else {
      loadedForUserRef.current = null;
      setEntries([]);
      isInitialSyncRef.current = true; // Reset flag for next login
      if (initialSyncTimeoutRef.current) {
        clearTimeout(initialSyncTimeoutRef.current);
      }
    }
  }, [currentUser, isAuthenticated, loadTimeEntriesData]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (initialSyncTimeoutRef.current) {
        clearTimeout(initialSyncTimeoutRef.current);
      }
    };
  }, []);

  // Trigger conflict detection when device comes online
  useEffect(() => {
      let onlineTimer = null;

      const handleOnline = () => {
        if (!currentUser || !isAuthenticated) return;

        if (onlineTimer) {
          clearTimeout(onlineTimer);
        }

        onlineTimer = setTimeout(() => {
          loadTimeEntriesData();
        }, 300);
      };

      window.addEventListener('online', handleOnline);

      return () => {
        window.removeEventListener('online', handleOnline);
        if (onlineTimer) {
          clearTimeout(onlineTimer);
        }
      };
    }, [currentUser, isAuthenticated, loadTimeEntriesData]);

  // Trigger foreground catch-up sync when returning to the tab/window
  useEffect(() => {
    let focusTimer = null;

    const triggerForegroundSync = () => {
      if (document.visibilityState === 'hidden') return;
      if (!currentUser || !isAuthenticated || currentUser.isLocalOnly) return;
      if (!navigator.onLine || isLoadingRef.current || isConflictModalOpen) return;
      if (Date.now() - lastCloudFetchAtRef.current < 5000) return;

      if (focusTimer) {
        clearTimeout(focusTimer);
      }
      focusTimer = setTimeout(() => {
        if (!isLoadingRef.current) {
          loadTimeEntriesData({ forceConflictCheck: true }).catch((err) => {
            console.warn('[ForegroundSync] Auto-sync on focus failed:', err);
          });
        }
      }, 300);
    };

    document.addEventListener('visibilitychange', triggerForegroundSync);
    window.addEventListener('focus', triggerForegroundSync);

    return () => {
      document.removeEventListener('visibilitychange', triggerForegroundSync);
      window.removeEventListener('focus', triggerForegroundSync);
      if (focusTimer) {
        clearTimeout(focusTimer);
      }
    };
  }, [currentUser, isAuthenticated, isConflictModalOpen, loadTimeEntriesData]);

  // Supabase Realtime subscription — auto-sync when another device changes time entries
  useEffect(() => {
    if (!currentUser || !isAuthenticated || currentUser.isLocalOnly) return;

    const channelName = `time_entries_${currentUser.id}`;

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'time_entries',
          filter: `user_id=eq.${currentUser.id}`,
        },
        (payload) => {
          // Ignore changes that originated from this tab's own save
          // (the save already updates local state synchronously)
          if (payload.eventType === 'UPDATE' || payload.eventType === 'INSERT' || payload.eventType === 'DELETE') {
            // Debounce rapid-fire events (e.g. bulk imports) to a single sync call
            if (realtimeDebounceRef.current) {
              clearTimeout(realtimeDebounceRef.current);
            }
            realtimeDebounceRef.current = setTimeout(() => {
              realtimeDebounceRef.current = null;
              // Only run if not already syncing and user is still authenticated
              if (!isLoadingRef.current) {
                console.log('[Realtime] Remote change detected — triggering sync with conflict check');
                loadTimeEntriesData({ forceConflictCheck: true }).catch((err) => {
                  console.warn('[Realtime] Auto-sync after remote change failed:', err);
                });
              }
            }, 1500);
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('[Realtime] Subscribed to time_entries changes for user', currentUser.id);
          if (realtimeRetryTimeoutRef.current) {
            clearTimeout(realtimeRetryTimeoutRef.current);
            realtimeRetryTimeoutRef.current = null;
          }
          if (realtimeRetryCount > 0 && !isLoadingRef.current) {
            loadTimeEntriesData({ forceConflictCheck: true }).catch((err) => {
              console.warn('[Realtime] Catch-up sync after reconnect failed:', err);
            });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          console.warn('[Realtime] Subscription issue:', status);
          if (!realtimeRetryTimeoutRef.current) {
            realtimeRetryTimeoutRef.current = setTimeout(() => {
              realtimeRetryTimeoutRef.current = null;
              setRealtimeRetryCount((count) => count + 1);
            }, 5000);
          }
        }
      });

    return () => {
      if (realtimeDebounceRef.current) {
        clearTimeout(realtimeDebounceRef.current);
        realtimeDebounceRef.current = null;
      }
      if (realtimeRetryTimeoutRef.current) {
        clearTimeout(realtimeRetryTimeoutRef.current);
        realtimeRetryTimeoutRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [currentUser, isAuthenticated, loadTimeEntriesData, realtimeRetryCount]);

    const closeConflictModal = useCallback(() => {
      setIsConflictModalOpen(false);
      setPendingConflicts([]);
      setConflictResolver(null);
      setSyncDirection(null);
    }, []);

    const clearConflicts = useCallback(() => {
      setPendingConflicts([]);
      setConflictResolver(null);
      setSyncDirection(null);
      setIsConflictModalOpen(false);
    }, []);

  const resolveConflict = useCallback((date, chosenEntry) => {
    // 1. Update entries state
    setEntries(current => {
      const updated = current.filter(e => e.date !== date);
      updated.push(chosenEntry);
      return updated.sort((a, b) => b.date.localeCompare(a.date));
    });

    // 2. Remove from pending conflicts
    setPendingConflicts(prev => prev.filter(c => c.date !== date));

    // 3. Save to Supabase — wrap in setTimeout to run after state settles
    setTimeout(() => {
      saveTimeEntriesData(chosenEntry);
    }, 0);
  }, [saveTimeEntriesData]);

  const contextValue = {
    // State
    entries,
    setEntries: updateEntries,
    lastSaved,
    setLastSaved,
    lastRefreshed,
    setLastRefreshed,
    isSaving,
    saveStatus,
    pendingConflicts,
    conflictResolver,
    isConflictModalOpen,
    syncDirection,

    // Helper functions
    formatDate,
    formatTime,

    // Data operations
    loadTimeEntriesData,
    syncEntriesToCloud,
    syncEntriesFromCloud,
    saveTimeEntriesData,
    resolveConflict,
    clearConflicts,
    closeConflictModal,

    // Ref management
    setRefreshing: (isRefreshing) => {
      isRefreshingRef.current = isRefreshing;
    }
  };

  return (
    <TimeEntryContext.Provider value={contextValue}>
      {children}
    </TimeEntryContext.Provider>
  );
};
