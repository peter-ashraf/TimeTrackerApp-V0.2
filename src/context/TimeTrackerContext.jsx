import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  Suspense,
} from "react";
import ConfirmModal from "../components/ConfirmModal";
import AlertModal from "../components/AlertModal";
import AppToast from "../components/AppToast";
import { normalizeTime } from "../utils/profilePrefs";
import { useSupabaseAuth } from "./SupabaseAuthContext";
import { supabase } from "./SupabaseAuthContext";
import { supabaseData } from "../utils/supabaseData";
import { dataMigration } from "../utils/dataMigration";
import { backgroundSync } from "../utils/backgroundSync";
import { useTimeEntry } from "./TimeEntryContext";
import { useUserPreferences, APP_STYLES } from "./UserPreferencesContext";
export { APP_STYLES };
import { usePayPeriod } from "./PayPeriodContext";
import {
  setSimpleEncryptedItem,
  getSimpleEncryptedItem,
} from "../utils/simple-encryption";
import {
  clearPendingTimeEntrySync,
  clearPendingTimeEntryDeletes,
  markPendingTimeEntryDelete,
} from "../utils/timeEntrySyncStatus";
import { hasWorkedTimes, isWorkedDay } from "../utils/entryType";
import { getLocalDateString, getCheckInBlockReason } from "../utils/dateUtils";
import { parseIntervals } from "../utils/timeEntrySyncPlanner";
import {
  calculateHoursWorkedFromIntervals,
  calculateHoursSpentOutsideFromIntervals,
  calculateEntryMetrics,
  calculateOvertimeDetailsForEntries,
  extractBreaksFromIntervals,
  applyBreakToIntervals,
} from "../hooks/useCalculations";

const BackupReminderModal = React.lazy(
  () => import("../components/BackupReminderModal"),
);
const ExportModal = React.lazy(() => import("../components/ExportModal"));

const TimeTrackerContext = createContext();

export const useTimeTracker = () => {
  const context = useContext(TimeTrackerContext);
  if (!context) {
    throw new Error("useTimeTracker must be used within TimeTrackerProvider");
  }
  return context;
};

export const TimeTrackerProvider = ({ children }) => {
  const { currentUser, isAuthenticated, getUserData, saveUserData } =
    useSupabaseAuth();

  const timeEntryContext = useTimeEntry();
  const userPreferencesContext = useUserPreferences();
  const payPeriodContext = usePayPeriod();

  const [isContextReady, setIsContextReady] = useState(false);

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: "",
    message: "",
    type: "warning",
    onConfirm: null,
  });

  const [showBackupReminder, setShowBackupReminder] = useState(false);
  const [showBackupExportModal, setShowBackupExportModal] = useState(false);
  const [alertModal, setAlertModal] = useState({
    isOpen: false,
    message: "",
    type: "info",
  });

  const migrationRef = useRef(false);
  const backupCheckedUserRef = useRef(null);

  const showAlert = useCallback((message, type = "info") => {
    setAlertModal({ isOpen: true, message, type });
  }, []);

  // App-level toast for short results (e.g. "Settings saved"). It renders
  // above every sheet and outlives the component that triggered it.
  const [toast, setToast] = useState(null);
  const toastSeqRef = useRef(0);
  const showToast = useCallback((next) => {
    toastSeqRef.current += 1;
    setToast({ type: "info", ...next, id: toastSeqRef.current });
  }, []);
  const dismissToast = useCallback((id) => {
    setToast((current) => (current && (id === undefined || current.id === id) ? null : current));
  }, []);

  const ensureTimeSeconds = useCallback((timeStr) => {
    if (!timeStr) return timeStr;
    return timeStr.split(":").length === 2 ? `${timeStr}:00` : timeStr;
  }, []);

  const timeToSeconds = useCallback((timeStr) => {
    if (!timeStr || timeStr.trim() === "") return 0;
    const parts = timeStr.split(":").map(Number);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      return parts[0] * 3600 + parts[1] * 60;
    }
    return 0;
  }, []);

  const secondsToTime = useCallback((totalSeconds) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }, []);

  const secondsToHours = useCallback((seconds) => {
    return seconds / 3600;
  }, []);

  const formatTimeDisplay = useCallback((timeStr) => {
    if (!timeStr) return "-";
    if (timeStr.split(":").length === 3) return timeStr;
    return `${timeStr}:00`;
  }, []);

  // Normalized "HH:MM"; every hours/overtime calculation depends on it, so
  // changing it in Settings gives these callbacks a new identity and all
  // memoized consumers (Timesheet rows, Dashboard, LeaveCalculator) recompute.
  const breakStartTime =
    normalizeTime(userPreferencesContext?.employee?.breakStartTime) || "13:00";

  const parsedDailyHours = Number(userPreferencesContext?.employee?.dailyHours);
  const dailyHours =
    Number.isFinite(parsedDailyHours) && parsedDailyHours > 0
      ? parsedDailyHours
      : 9;

  const calculateHoursWorked = useCallback(
    (intervals, date) => calculateHoursWorkedFromIntervals(intervals, breakStartTime),
    [breakStartTime],
  );

  const calculateHoursSpentOutside = useCallback(
    (intervals) => calculateHoursSpentOutsideFromIntervals(intervals, breakStartTime),
    [breakStartTime],
  );

  const recalculateEntryFields = useCallback(
    (entry) => {
      if (!entry.intervals || entry.intervals.length === 0) {
        return {
          ...entry,
          hoursWorked: 0,
          extraHours: 0,
          extraHoursWithFactor: 0,
          hoursSpentOutside: 0,
        };
      }

      const { hoursWorked, extraHours, extraHoursWithFactor, hoursSpentOutside } =
        calculateEntryMetrics(entry, { breakStartTime, dailyHours });

      // Safety net: warn if hours_worked is 0 on non-empty intervals
      if (hoursWorked === 0 && entry.intervals?.length > 0) {
        const hasValidIntervals = entry.intervals.some(
          (interval) => interval.in && interval.out,
        );
        if (hasValidIntervals) {
          console.warn(
            "[recalculateEntryFields] hours_worked=0 on non-empty intervals:",
            {
              date: entry.date,
              intervals: entry.intervals,
              hoursWorked,
            },
          );
        }
      }

      return {
        ...entry,
        hoursWorked,
        extraHours,
        extraHoursWithFactor,
        hoursSpentOutside,
      };
    },
    [breakStartTime, dailyHours],
  );

  const checkIn = useCallback(async () => {
    if (!currentUser || !isAuthenticated) return;

    const now = new Date();
    const today = getLocalDateString(now);
    const timeString = ensureTimeSeconds(now.toTimeString().split(" ")[0]);

    try {
      const todayEntry = timeEntryContext.entries.find((e) => e.date === today);

      if (todayEntry) {
        const blockReason = getCheckInBlockReason(todayEntry);

        if (blockReason === "already_checked_in") {
          showAlert("You are already checked in!", "warning");
          return;
        }

        if (blockReason === "shift_completed") {
          showAlert(
            "Today's shift is already completed. Use Add Break or Edit Entry if you need to adjust today's times.",
            "info",
          );
          return;
        }

        const updatedEntry = {
          ...todayEntry,
          intervals: [
            ...parseIntervals(todayEntry.intervals),
            { in: timeString, out: null },
          ],
          lastModified: now.toISOString(),
        };
        const recalculated = recalculateEntryFields(updatedEntry);

        const saveResult = await timeEntryContext.saveTimeEntriesData(
          recalculated,
          showAlert,
        );

        if (saveResult.success) {
          showAlert("Successfully checked in!", "success");
          if (navigator.onLine && !currentUser.isLocalOnly)
            supabaseData
              .suppressDailyReminder(currentUser.id, today)
              .catch((e) => console.error("Suppression failed:", e));
        } else if (saveResult.savedTo === "local") {
          showAlert("Checked in (saved locally)", "success");
        }
        return;
      }

      const newEntry = {
        date: today,
        intervals: [{ in: timeString, out: null }],
        type: "Regular",
        lastModified: now.toISOString(),
      };

      const saveResult = await timeEntryContext.saveTimeEntriesData(
        newEntry,
        showAlert,
      );

      if (saveResult.success) {
        showAlert("Successfully checked in!", "success");
        if (navigator.onLine && !currentUser.isLocalOnly)
          supabaseData
            .suppressDailyReminder(currentUser.id, today)
            .catch((e) => console.error("Suppression failed:", e));
      } else if (saveResult.savedTo === "local") {
        showAlert("Checked in (saved locally)", "success");
      }
    } catch (error) {
      console.error("Check-in failed:", error);
      showAlert("Failed to check in. Please try again.", "error");
    }
  }, [
    currentUser,
    isAuthenticated,
    timeEntryContext,
    showAlert,
    ensureTimeSeconds,
    recalculateEntryFields,
  ]);

  const checkOut = useCallback(async () => {
    if (!currentUser || !isAuthenticated) return;

    const now = new Date();
    const today = getLocalDateString(now);
    const timeString = ensureTimeSeconds(now.toTimeString().split(" ")[0]);

    try {
      const todayEntry = timeEntryContext.entries.find((e) => e.date === today);
      if (!todayEntry) {
        showAlert("No check-in found for today", "error");
        return;
      }

      const existingIntervals = parseIntervals(todayEntry.intervals);
      const hasOpen = existingIntervals.some((interval) => interval.in && !interval.out);
      if (!hasOpen) {
        showAlert("Today's shift is already checked out.", "info");
        return;
      }

      // Immutable update of intervals
      const updatedIntervals = existingIntervals.map((interval, index) => {
        if (index === existingIntervals.length - 1 && !interval.out) {
          return { ...interval, out: timeString };
        }
        return interval;
      });

      const updatedEntry = {
        ...todayEntry,
        intervals: updatedIntervals,
        lastModified: now.toISOString(),
      };

      // Recalculate computed fields now that checkout time is set
      const recalculated = recalculateEntryFields(updatedEntry);

      const saveResult = await timeEntryContext.saveTimeEntriesData(
        recalculated,
        showAlert,
      );

      if (saveResult.success) {
        showAlert("Successfully checked out!", "success");
      } else if (saveResult.savedTo === "local") {
        showAlert("Checked out (saved locally)", "success");
      }
    } catch (error) {
      console.error("Check-out failed:", error);
      showAlert("Failed to check out. Please try again.", "error");
    }
  }, [
    currentUser,
    isAuthenticated,
    timeEntryContext,
    showAlert,
    ensureTimeSeconds,
    recalculateEntryFields,
  ]);

  const calculateOvertimeDetails = useCallback(
    (entries, periodStart, periodEnd) =>
      calculateOvertimeDetailsForEntries(
        entries,
        periodStart,
        periodEnd,
        breakStartTime,
        dailyHours,
      ),
    [breakStartTime, dailyHours],
  );

  useEffect(() => {
    if (!currentUser) {
      backupCheckedUserRef.current = null;
      return;
    }

    if (backupCheckedUserRef.current === currentUser.id) return;
    if (timeEntryContext.entries.length === 0) return; // Wait to have entries before evaluating

    // Setting the ref so it only evaluates once per user session
    backupCheckedUserRef.current = currentUser.id;

    const lastBackup = localStorage.getItem("lastBackupDate");
    const dismissedReminder = localStorage.getItem("dismissedBackupReminder");
    const reminderDate = localStorage.getItem("backupReminderDate");

    if (dismissedReminder === "true") return;

    if (reminderDate) {
      const today = new Date();
      const reminderDateTime = new Date(reminderDate);

      if (today >= reminderDateTime) {
        localStorage.removeItem("backupReminderDate");
        setShowBackupReminder(true);
      }
      return;
    }

    const today = new Date();

    if (!lastBackup) {
      if (timeEntryContext.entries.length > 0) {
        const oldestEntry = [...timeEntryContext.entries].sort((a, b) =>
          a.date.localeCompare(b.date),
        )[0];
        const oldestDate = new Date(oldestEntry.date);
        const daysSinceFirst = Math.floor(
          (today - oldestDate) / (1000 * 60 * 60 * 24),
        );

        if (daysSinceFirst >= 7) {
          setShowBackupReminder(true);
        }
      }
    } else {
      const lastBackupDate = new Date(lastBackup);
      const daysSinceBackup = Math.floor(
        (today - lastBackupDate) / (1000 * 60 * 60 * 24),
      );

      if (daysSinceBackup >= 14) {
        setShowBackupReminder(true);
      }
    }
  }, [currentUser, timeEntryContext.entries]);

  useEffect(() => {
    if (
      !currentUser ||
      !isContextReady ||
      timeEntryContext.entries.length === 0
    )
      return;
    if (migrationRef.current) return;

    const needsMigration = timeEntryContext.entries.some(
      (e) =>
        e.hoursWorked === undefined ||
        e.extraHours === undefined ||
        e.hoursSpentOutside === undefined,
    );

    if (needsMigration) {
      migrationRef.current = true;

      const runMigration = () => {
        const migratedEntries = timeEntryContext.entries.map((entry) => {
          if (
            entry.hoursWorked !== undefined &&
            entry.extraHours !== undefined &&
            entry.hoursSpentOutside !== undefined
          ) {
            return entry;
          }

          const {
            hoursWorked,
            extraHours,
            extraHoursWithFactor,
            hoursSpentOutside,
          } = calculateEntryMetrics(entry, { breakStartTime, dailyHours });

          return {
            ...entry,
            id: entry.id ?? null,
            hoursWorked,
            extraHours,
            extraHoursWithFactor,
            hoursSpentOutside,
          };
        });

        timeEntryContext.setEntries(migratedEntries);

        setTimeout(() => {
          migrationRef.current = false;
        }, 100);
      };

      if (window.requestIdleCallback) {
        window.requestIdleCallback(runMigration, { timeout: 2000 });
      } else {
        setTimeout(runMigration, 0);
      }
    }
  }, [
    timeEntryContext.entries,
    currentUser,
    isContextReady,
    breakStartTime,
    dailyHours,
    timeEntryContext,
  ]);

  // When the break start time changes, refresh the stored per-entry totals
  // (hoursWorked / extraHours / hoursSpentOutside) that exports, the calendar
  // fallback and the HR compare read, so nothing keeps the old values.
  // Local only: time-entry sync compares intervals, not these fields, and
  // each entry's cloud row is refreshed the next time it is saved.
  const lastMetricsConfigRef = useRef({ breakStartTime, dailyHours });
  useEffect(() => {
    if (
      lastMetricsConfigRef.current.breakStartTime === breakStartTime &&
      lastMetricsConfigRef.current.dailyHours === dailyHours
    ) {
      return;
    }
    lastMetricsConfigRef.current = { breakStartTime, dailyHours };
    if (!timeEntryContext.entries?.length) return;
    const close = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 1e-9;
    // Functional update so a concurrent load/sync is never overwritten.
    timeEntryContext.setEntries((current = []) => {
      let changed = false;
      const next = current.map((entry) => {
        const intervals = Array.isArray(entry.intervals) ? entry.intervals : [];
        if (intervals.length === 0 || !intervals.every((i) => i && i.in && i.out)) {
          return entry;
        }
        const r = recalculateEntryFields(entry);
        if (
          close(r.hoursWorked, entry.hoursWorked) &&
          close(r.extraHours, entry.extraHours) &&
          close(r.extraHoursWithFactor, entry.extraHoursWithFactor) &&
          close(r.hoursSpentOutside, entry.hoursSpentOutside)
        ) {
          return entry;
        }
        changed = true;
        return r;
      });
      return changed ? next : current;
    });
    // Only a break-time or daily-hours change should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [breakStartTime, dailyHours]);

  useEffect(() => {
    if (isAuthenticated && currentUser) {
      setIsContextReady(true);
    } else {
      setIsContextReady(false);
    }
  }, [isAuthenticated, currentUser]);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      backgroundSync.init().catch((error) => {
        console.warn("Background sync init failed:", error);
      });
    }, 1000);
    return () => clearTimeout(initTimer);
  }, []);

  const handleBackupNow = useCallback(() => {
    setShowBackupReminder(false);
    setShowBackupExportModal(true);
  }, []);

  const handleBackupLater = useCallback((days) => {
    const reminderDate = new Date();
    reminderDate.setDate(reminderDate.getDate() + days);
    localStorage.setItem("backupReminderDate", reminderDate.toISOString());
    setShowBackupReminder(false);
  }, []);

  const handleDismissBackup = useCallback(() => {
    setShowBackupReminder(false);
    localStorage.setItem("dismissedBackupReminder", "true");
  }, []);

  const handleCloseBackup = useCallback(() => {
    setShowBackupReminder(false);
  }, []);

  const updateEntry = useCallback(
    async (date, updates) => {
      if (!date || !updates) return;

      try {
        const existingEntry = timeEntryContext.entries.find(
          (e) => e.date === date,
        );
        if (!existingEntry) {
          console.log("[Update] Entry not found for date:", date);
          return;
        }

        let normalizedUpdates = { ...updates };
        if (updates.intervals) {
          normalizedUpdates.intervals = updates.intervals.map((interval) => ({
            ...interval,
            in: interval.in ? ensureTimeSeconds(interval.in) : null,
            out: interval.out ? ensureTimeSeconds(interval.out) : null,
          }));
        }

        const updatedEntry = {
          ...existingEntry,
          ...normalizedUpdates,
          lastModified: new Date().toISOString(),
        };

        // Recalculate computed fields if intervals, type, duration, or doubleHours were updated
        const shouldRecalculate =
          updates.intervals !== undefined ||
          updates.type !== undefined ||
          updates.duration !== undefined ||
          updates.doubleHours !== undefined;
        const entryToSave = shouldRecalculate
          ? recalculateEntryFields(updatedEntry)
          : updatedEntry;

        return await timeEntryContext.saveTimeEntriesData(entryToSave, showAlert);
      } catch (error) {
        console.error("Error updating entry:", error);
        showAlert("Failed to update entry", "error");
        return { success: false, error };
      }
    },
    [timeEntryContext, ensureTimeSeconds, showAlert, recalculateEntryFields],
  );

  const deleteEntry = useCallback(
    async (date) => {
      if (!date) return;

      if (window._deletingEntry === date) {
        console.warn("[Delete] Delete guard already active for:", date);
        return;
      }

      window._deletingEntry = date;

      setConfirmModal({
        isOpen: true,
        title: "⚠️ Confirm Delete Entry",
        message: `Are you sure you want to delete the entry for ${date}? This action cannot be undone and will remove the entry from the database.`,
        type: "warning",
        confirmText: "Delete Entry",
        cancelText: "Cancel",
        showCancel: true,
        onConfirm: async () => {
          try {
            const entryToDelete = timeEntryContext.entries.find(
              (entry) => entry.date === date,
            );

            if (!entryToDelete) {
              console.error(
                "[Delete] Entry not found in local state for date:",
                date,
              );
              showAlert("Entry not found", "error");
              return;
            }

            if (navigator.onLine && currentUser && !currentUser.isLocalOnly) {
              try {
                let deleteSuccess = false;
                let lastError = null;

                for (let attempt = 1; attempt <= 2; attempt++) {
                  try {
                    let entryId = entryToDelete?.id ?? null;

                    if (!entryId && currentUser?.id && date) {
                      console.warn(
                        "[Delete] Entry id missing locally, resolving from server for date:",
                        date,
                      );

                      try {
                        let resolveToken = null;
                        for (let i = 0; i < localStorage.length; i++) {
                          const k = localStorage.key(i);
                          if (k && k.includes("auth-token")) {
                            const raw = localStorage.getItem(k);
                            const parsed = raw ? JSON.parse(raw) : null;
                            if (parsed?.access_token) {
                              resolveToken = parsed.access_token;
                              break;
                            }
                          }
                        }

                        if (resolveToken) {
                          const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
                          const supabaseKey = import.meta.env
                            .VITE_SUPABASE_PUBLISHABLE_KEY;
                          const resolveRes = await fetch(
                            `${supabaseUrl}/rest/v1/time_entries?user_id=eq.${currentUser.id}&date=eq.${date}&select=id`,
                            {
                              headers: {
                                apikey: supabaseKey,
                                Authorization: `Bearer ${resolveToken}`,
                              },
                            },
                          );
                          const resolveData = await resolveRes.json();
                          entryId = resolveData?.[0]?.id ?? null;
                        }
                      } catch (resolveError) {
                        console.error(
                          "[Delete] Failed to resolve entry id before delete:",
                          resolveError,
                        );
                      }
                    }

                    const result = await supabaseData.deleteTimeEntry({
                      id: entryId,
                      userId: currentUser.id,
                      date,
                    });

                    if (result?.success) {
                      timeEntryContext.setEntries((prev) =>
                        prev.filter((e) => e.date !== date),
                      );

                      const entriesKey = `timeEntries_${currentUser.id}`;
                      const currentEntries =
                        getSimpleEncryptedItem(
                          entriesKey,
                          currentUser.username,
                        ) || [];
                      setSimpleEncryptedItem(
                        entriesKey,
                        currentEntries.filter((e) => e.date !== date),
                        currentUser.username,
                      );
                      clearPendingTimeEntrySync(currentUser.id, date);
                      clearPendingTimeEntryDeletes(currentUser.id, date);

                      deleteSuccess = true;
                      break;
                    } else if (result?.reason === "missing_id") {
                      showAlert(
                        "Delete failed because this entry lost its database ID. Please refresh and try again.",
                        "error",
                      );
                      break;
                    } else if (result?.reason === "no_auth_token") {
                      showAlert(
                        "Delete failed: session expired. Please refresh the page and try again.",
                        "error",
                      );
                      break;
                    } else if (result?.reason === "fetch_error") {
                      if (attempt < 2) {
                        console.warn(
                          "[Delete] Attempt",
                          attempt,
                          "timed out, retrying...",
                        );
                        showAlert(
                          "Delete failed. Retrying automatically...",
                          "warning",
                        );
                        await new Promise((resolve) =>
                          setTimeout(resolve, 4000),
                        );
                      } else {
                        showAlert(
                          "Delete failed after retry. Please try again.",
                          "error",
                        );
                        break;
                      }
                    } else if (result?.reason === "timeout_or_permission") {
                      if (attempt < 2) {
                        showAlert(
                          "Delete timed out after tab switch. Retrying automatically...",
                          "warning",
                        );
                        console.warn(
                          "[Delete] Attempt",
                          attempt,
                          "timed out, retrying...",
                        );
                        await new Promise((resolve) =>
                          setTimeout(resolve, 4000),
                        );
                      } else {
                        showAlert(
                          "Delete failed after retry. Please try again.",
                          "error",
                        );
                        break;
                      }
                    } else {
                      showAlert(
                        "Delete failed. Entry was not removed. Please try again.",
                        "error",
                      );
                      break;
                    }
                  } catch (attemptError) {
                    console.error("[Delete] Error:", attemptError);
                    lastError = attemptError;

                    if (
                      attemptError.message?.includes("timeout") ||
                      attemptError.message?.includes("not found") ||
                      attemptError.code === "PGRST116"
                    ) {
                      break;
                    }

                    if (attempt < 2) {
                      await new Promise((resolve) => setTimeout(resolve, 1000));
                    }
                  }
                }

                if (deleteSuccess) {
                  showAlert(
                    "Entry deleted successfully from database",
                    "success",
                  );
                } else if (lastError) {
                  console.error(
                    "[Delete] Failed after all attempts for date:",
                    date,
                  );
                  showAlert("Delete failed. Entry was kept locally.", "error");
                }
              } catch (supabaseError) {
                console.error("[Delete] Error:", supabaseError);
                showAlert("Delete failed. Entry was kept locally.", "error");
              }
            } else {
              console.warn(
                "[Delete] Online delete unavailable, deleting locally only",
                {
                  isOnline: navigator.onLine,
                  hasCurrentUser: !!currentUser,
                  isLocalOnly: currentUser?.isLocalOnly,
                },
              );

              timeEntryContext.setEntries((prev) =>
                prev.filter((e) => e.date !== date),
              );

              if (currentUser) {
                const entriesKey = `timeEntries_${currentUser.id}`;
                const currentEntries =
                  getSimpleEncryptedItem(entriesKey, currentUser.username) ||
                  [];
                setSimpleEncryptedItem(
                  entriesKey,
                  currentEntries.filter((e) => e.date !== date),
                  currentUser.username,
                );
                if (!currentUser.isLocalOnly) {
                  markPendingTimeEntryDelete(currentUser.id, entryToDelete || { date });
                }
              }

              if (!currentUser) {
                showAlert(
                  "Entry deleted locally, but no active user session was available for cloud sync.",
                  "warning",
                );
              } else if (currentUser.isLocalOnly) {
                showAlert(
                  "Entry deleted locally in local-only mode.",
                  "success",
                );
              } else if (!navigator.onLine) {
                showAlert(
                  "Entry deleted locally while offline. It will sync when connection is restored.",
                  "success",
                );
              } else {
                showAlert(
                  "Entry deleted locally. Cloud delete was unavailable.",
                  "warning",
                );
              }
            }

            setConfirmModal({
              isOpen: false,
              title: "",
              message: "",
              type: "info",
              onConfirm: null,
            });
          } catch (error) {
            console.error("[Delete] Error:", error);
            showAlert("Failed to delete entry", "error");
            setConfirmModal({
              isOpen: false,
              title: "",
              message: "",
              type: "info",
              onConfirm: null,
            });
          } finally {
            delete window._deletingEntry;
          }
        },
        onCancel: () => {
          setConfirmModal({
            isOpen: false,
            title: "",
            message: "",
            type: "info",
            onConfirm: null,
          });
          delete window._deletingEntry;
        },
      });
    },
    [timeEntryContext, currentUser, showAlert],
  );

  useEffect(() => {
    return () => {
      if (window._deletingEntry) {
        delete window._deletingEntry;
      }
    };
  }, []);

  const syncToCloud = useCallback(
    async (options = {}) => {
      const entryResult = await timeEntryContext.syncEntriesToCloud(options);
      if (entryResult?.success && !entryResult?.requiresResolution) {
        await Promise.allSettled([
          payPeriodContext.syncPeriodsToCloud?.(),
          userPreferencesContext.pushPreferencesToCloud?.(),
        ]);
        timeEntryContext.setLastSaved?.(new Date().toISOString());
      }
      return entryResult;
    },
    [timeEntryContext, payPeriodContext, userPreferencesContext],
  );

  const syncFromCloud = useCallback(
    async (options = {}) => {
      const entryResult = await timeEntryContext.syncEntriesFromCloud(options);
      if (entryResult?.success && !entryResult?.requiresResolution) {
        await Promise.allSettled([
          payPeriodContext.pullPeriodsFromCloud?.(),
          userPreferencesContext.pullPreferencesFromCloud?.(),
        ]);
      }
      return entryResult;
    },
    [timeEntryContext, payPeriodContext, userPreferencesContext],
  );

  const contextValue = useMemo(
    () => ({
      ...timeEntryContext,
      ...userPreferencesContext,
      ...payPeriodContext,
      checkIn,
      checkOut,
      updateEntry,
      deleteEntry,
      syncToCloud,
      syncFromCloud,
      calculateOvertimeDetails,
      calculateHoursWorked,
      calculateHoursSpentOutside,
      extractBreaksFromIntervals,
      applyBreakToIntervals,
      timeToSeconds,
      secondsToTime,
      secondsToHours,
      formatTimeDisplay,
      ensureTimeSeconds,
      isContextReady,
      showAlert,
      showToast,
      dismissToast,
      breakStartTime,
      dailyHours,
      confirmModal,
      setConfirmModal,
      alertModal,
      setAlertModal,
      showBackupReminder,
      setShowBackupReminder,
      handleBackupNow,
      handleBackupLater,
      handleDismissBackup,
      handleCloseBackup,
    }),
    [
      timeEntryContext,
      userPreferencesContext,
      payPeriodContext,
      checkIn,
      checkOut,
      updateEntry,
      deleteEntry,
      syncToCloud,
      syncFromCloud,
      calculateOvertimeDetails,
      calculateHoursWorked,
      calculateHoursSpentOutside,
      extractBreaksFromIntervals,
      applyBreakToIntervals,
      timeToSeconds,
      secondsToTime,
      secondsToHours,
      formatTimeDisplay,
      ensureTimeSeconds,
      isContextReady,
      showAlert,
      showToast,
      dismissToast,
      breakStartTime,
      dailyHours,
      confirmModal,
      alertModal,
      showBackupReminder,
      handleBackupNow,
      handleBackupLater,
      handleDismissBackup,
      handleCloseBackup,
    ],
  );

  return (
    <TimeTrackerContext.Provider value={contextValue}>
      {children}
      <ConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        message={confirmModal.message}
        type={confirmModal.type}
        confirmText={confirmModal.confirmText || "Confirm"}
        cancelText={confirmModal.cancelText || "Cancel"}
        showCancel={confirmModal.showCancel !== false}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />
      <Suspense
        fallback={<div className="modal-loading-overlay">Loading...</div>}
      >
        <BackupReminderModal
          isOpen={showBackupReminder}
          onExport={handleBackupNow}
          onRemindLater={handleBackupLater}
          onDismiss={handleDismissBackup}
          onClose={handleCloseBackup}
        />
        {showBackupExportModal && (
          <ExportModal onClose={() => setShowBackupExportModal(false)} />
        )}
      </Suspense>
      <AppToast toast={toast} onDismiss={dismissToast} />
      <AlertModal
        isOpen={alertModal.isOpen}
        message={alertModal.message}
        type={alertModal.type}
        onClose={() =>
          setAlertModal({ isOpen: false, message: "", type: "info" })
        }
      />
    </TimeTrackerContext.Provider>
  );
};
