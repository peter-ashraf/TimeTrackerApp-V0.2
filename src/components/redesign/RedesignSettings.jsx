import React, { useState, useEffect, useCallback, useRef } from "react";
import { useTimeTracker } from "../../context/TimeTrackerContext";
import { useSupabaseAuth } from "../../context/SupabaseAuthContext";
import { usePayPeriod } from "../../context/PayPeriodContext";
import { useUserPreferences } from "../../context/UserPreferencesContext";
import { supabaseData } from "../../utils/supabaseData";
import hapticFeedback from "../../utils/hapticFeedback";
import cacheManager from "../../utils/cacheManager";
import { backgroundSync } from "../../utils/backgroundSync";
import { offlineQueue } from "../../utils/offlineQueue";
import { setSimpleEncryptedItem } from "../../utils/simple-encryption";
import { getLocalDateString } from "../../utils/dateUtils";
import {
  saveLocalWorkFields,
  setWorkFieldsPending,
  isProfileSaveConfirmed,
  normalizeTime,
} from "../../utils/profilePrefs";
import {
  detectSettingsChanges,
  buildSaveResult,
  coerceBreakTime,
} from "../../utils/settingsSave";
import {
  formatTimeTyping,
  handleTimeKeyDown,
  normalizeTimeOnBlur,
} from "../../utils/timeInput";
import { notificationManager } from "../../utils/notificationManager";
import { APP_ICONS, appIconHandoffUrl, getAppIcon, setAppIcon } from "../../utils/appIcon";
import {
  clearPendingTimeEntrySync,
  getPendingTimeEntrySyncStatus,
  getPendingTimeEntryDeletesStatus,
  markPendingTimeEntryDelete,
} from "../../utils/timeEntrySyncStatus";
import ModalShell from "../ModalShell";
import AlertModal from "../AlertModal";
import LogoutModal from "../LogoutModal";
import CustomSelect from "../CustomSelect";
import AppSwitch from "../AppSwitch";
import LiquidSegmented from "../LiquidSegmented";
import StylePicker from "./StylePicker";

const ExportModal = React.lazy(() => import("../ExportModal"));
const ImportModal = React.lazy(() => import("../ImportModal"));

const SYNC_STATUS_EVENT = "time-entry-sync-status-changed";
const REMINDER_COUNT_PRESETS = ["1", "2", "3", "4", "5"];
const REMINDER_INTERVAL_PRESETS = ["5", "10", "15", "30"];
const REMINDER_SAVE_TIMEOUT_MS = 12000;
const MANUAL_SYNC_TIMEOUT_MS = 35000;

const withTimeout = (promise, timeoutMs, message) =>
  new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(message)), timeoutMs);
    Promise.resolve(promise).then(
      (v) => { clearTimeout(id); resolve(v); },
      (e) => { clearTimeout(id); reject(e); },
    );
  });

const normalizeReminderTime = (value, fallback = "09:00") => {
  if (typeof value !== "string") return fallback;
  const match = value.match(/^(\d{2}:\d{2})/);
  return match ? match[1] : fallback;
};

const getPresetOrCustomValue = (value, presets, fallback) => {
  const normalized = String(value ?? fallback);
  return presets.includes(normalized) ? normalized : "custom";
};

const getNumericString = (value, fallback) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? String(parsed) : fallback;
};

const getLeaveSettingsUpdatedAtKey = (userId) => `leaveSettingsUpdatedAt_${userId}`;

const validateEmployeeData = (name, salary, annualVacation, sickDays, employeeType, dailyHours, workDaysPerWeek) => {
  const errors = [];
  if (name && name.trim().length > 0 && name.trim().length < 2) errors.push("Employee name must be at least 2 characters");
  if (Number.isNaN(salary) || salary < 0 || salary > 10000000) errors.push("Salary must be a valid non-negative number");
  if (Number.isNaN(annualVacation) || annualVacation < 0 || annualVacation > 365) errors.push("Annual vacation days must be 0–365");
  if (Number.isNaN(sickDays) || sickDays < 0 || sickDays > 365) errors.push("Sick days must be 0–365");
  if (!["full-time", "part-time"].includes(employeeType)) errors.push("Employee type must be full-time or part-time");
  if (employeeType === "part-time") {
    if (!dailyHours || dailyHours < 6 || dailyHours > 9) errors.push("Part-time daily hours must be 6–9");
    if (!workDaysPerWeek || workDaysPerWeek < 3 || workDaysPerWeek > 5) errors.push("Part-time work days must be 3–5");
  }
  return errors;
};

const validatePeriodDates = (start, end, existingPeriods, editingId = null) => {
  const errors = [];
  if (!start || !end) {
    errors.push("Both start and end dates are required");
    return errors;
  }
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (startDate >= endDate) {
    errors.push("End date must be after start date");
    return errors;
  }
  const durationDays = Math.ceil((endDate - startDate) / 86400000) + 1;
  if (durationDays < 1) errors.push("Period must be at least 1 day long");
  if (errors.length > 0) return errors;

  const others = existingPeriods.filter((p) => p.id !== editingId);
  for (const period of others) {
    const ps = new Date(period.start_date || period.start);
    const pe = new Date(period.end_date || period.end);
    if (startDate <= pe && endDate >= ps) {
      errors.push(`Period overlaps with "${period.label}"`);
      break;
    }
  }
  return errors;
};

const SECTIONS = [
  { id: "theme", label: "Theme & Design", short: "Theme", icon: "fa-palette", desc: "Style, light/dark mode & icon" },
  { id: "profile", label: "Employee & Schedule", short: "Profile", icon: "fa-user", desc: "Name, salary, hours & leave" },
  { id: "periods", label: "Pay Periods", short: "Periods", icon: "fa-calendar-days", desc: "Add, edit & switch periods" },
  { id: "alerts", label: "Reminders & Alerts", short: "Alerts", icon: "fa-bell", desc: "Check-in reminders & haptics" },
  { id: "data", label: "Data & Sync", short: "Data", icon: "fa-database", desc: "Cloud sync, backup & updates" },
  { id: "more", label: "Account & Danger Zone", short: "More", icon: "fa-shield-halved", desc: "Sign out & destructive actions" },
];

const getSyncSnapshot = (currentUser) => {
  const bg = backgroundSync.getStatus();
  const oq = offlineQueue.getStatus();
  const ts = getPendingTimeEntrySyncStatus(currentUser?.id);
  const td = getPendingTimeEntryDeletesStatus(currentUser?.id);
  return {
    isOnline: navigator.onLine,
    isSyncing: bg.isSyncing || bg.syncInProgress || oq.isProcessing,
    pendingUploads: Math.max(bg.queueLength || 0, bg.queueStatus?.pending || 0, ts.pending + td.pending),
    offlinePending: (ts.pending + td.pending) + (oq.pending || 0),
    checkedAt: new Date(),
  };
};

function RedesignSettings() {
  const {
    employee,
    leaveSettings,
    entries,
    periods,
    currentPeriodId,
    hideSalary,
    lastSaved,
    pendingConflicts,
    syncToCloud,
    syncFromCloud,
    setEmployee,
    setLeaveSettings,
    clearAllData,
    setConfirmModal,
    showToast,
    setCurrentPeriod,
    deleteEntry,
    setEntries,
    setLastRefreshed,
  } = useTimeTracker();

  const { setPeriods, markPeriodDirty, setCurrentPeriodId, deletePeriod } = usePayPeriod();
  const { reminderSettings, setReminderSettings, theme, setTheme, activeTheme, appStyle } = useUserPreferences();
  const { currentUser, deleteUser, verifyPassword, logout, isLoggingOut } = useSupabaseAuth();

  const [daybreakSection, setDaybreakSection] = useState(null);
  const [openAccordion, setOpenAccordion] = useState("theme");
  const [slateTab, setSlateTab] = useState("profile");
  const [appIcon, setAppIconState] = useState(getAppIcon);
  const [isSaving, setIsSaving] = useState(false);

  // Employee & leave form
  const [name, setName] = useState(employee.name ?? "");
  const [salary, setSalary] = useState(employee.salary ?? 0);
  const [employeeType, setEmployeeType] = useState(employee.employeeType ?? "full-time");
  const [dailyHours, setDailyHours] = useState(employee.dailyHours ?? 9);
  const [monthlyHours, setMonthlyHours] = useState(employee.monthlyHours ?? 187);
  const [workDaysPerWeek, setWorkDaysPerWeek] = useState(employee.workDaysPerWeek ?? 5);
  const [breakStartTime, setBreakStartTime] = useState(normalizeTime(employee.breakStartTime) ?? "13:00");
  const [annualVacation, setAnnualVacation] = useState(leaveSettings.annualVacation ?? 10);
  const [sickDays, setSickDays] = useState(leaveSettings.sickDays ?? 7);
  const [leaveInputsDirty, setLeaveInputsDirty] = useState(false);

  // Reminder form
  const [remindersEnabled, setRemindersEnabled] = useState(reminderSettings?.enabled ?? false);
  const [reminderStartTime, setReminderStartTime] = useState(normalizeReminderTime(reminderSettings?.startTime));
  const [reminderCount, setReminderCount] = useState(getPresetOrCustomValue(getNumericString(reminderSettings?.reminderCount, "3"), REMINDER_COUNT_PRESETS, "3"));
  const [reminderInterval, setReminderInterval] = useState(getPresetOrCustomValue(getNumericString(reminderSettings?.intervalMinutes, "15"), REMINDER_INTERVAL_PRESETS, "15"));
  const [customReminderCount, setCustomReminderCount] = useState(getNumericString(reminderSettings?.reminderCount, "3"));
  const [customReminderInterval, setCustomReminderInterval] = useState(getNumericString(reminderSettings?.intervalMinutes, "15"));
  const [isNotificationSubscribed, setIsNotificationSubscribed] = useState(false);
  const [isNotificationBusy, setIsNotificationBusy] = useState(false);
  const [hapticEnabled, setHapticEnabled] = useState(hapticFeedback.isEnabled());

  // Period management
  const [showAddPeriod, setShowAddPeriod] = useState(false);
  const [editingPeriodId, setEditingPeriodId] = useState(null);
  const [newPeriodStart, setNewPeriodStart] = useState("");
  const [newPeriodEnd, setNewPeriodEnd] = useState("");
  const [settingCurrentPeriodId, setSettingCurrentPeriodId] = useState(null);
  const [showUpcoming, setShowUpcoming] = useState(true);
  const [showPrevious, setShowPrevious] = useState(false);

  // Data, updates, modals
  const [showExportModal, setShowExportModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [notifModal, setNotifModal] = useState({ isOpen: false, isError: false, title: "", message: "" });
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [syncDirectionBusy, setSyncDirectionBusy] = useState(null);
  const [isCheckingVersion, setIsCheckingVersion] = useState(false);
  const [versionCheckStatus, setVersionCheckStatus] = useState("");
  const [syncStatus, setSyncStatus] = useState(() => getSyncSnapshot(currentUser));

  // Danger zone
  const [isDangerUnlocked, setIsDangerUnlocked] = useState(false);
  const [dangerPassword, setDangerPassword] = useState("");
  const [dangerUnlockError, setDangerUnlockError] = useState("");
  const [isUnlockingDanger, setIsUnlockingDanger] = useState(false);

  const busyRef = useRef(false);
  const appVersion = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "0.1.0";

  useEffect(() => {
    setName(employee.name ?? "");
    setSalary(employee.salary ?? 0);
    setEmployeeType(employee.employeeType ?? "full-time");
    setDailyHours(employee.dailyHours ?? 9);
    setMonthlyHours(employee.monthlyHours ?? 187);
    setWorkDaysPerWeek(employee.workDaysPerWeek ?? 5);
    setBreakStartTime(normalizeTime(employee.breakStartTime) ?? "13:00");
  }, [employee]);

  useEffect(() => {
    if (leaveInputsDirty) return;
    setAnnualVacation(leaveSettings.annualVacation ?? 10);
    setSickDays(leaveSettings.sickDays ?? 7);
  }, [leaveSettings, leaveInputsDirty]);

  useEffect(() => {
    if (!reminderSettings) return;
    const rc = getNumericString(reminderSettings.reminderCount, "3");
    const ri = getNumericString(reminderSettings.intervalMinutes, "15");
    setRemindersEnabled(reminderSettings.enabled ?? false);
    setReminderStartTime(normalizeReminderTime(reminderSettings.startTime));
    setReminderCount(getPresetOrCustomValue(rc, REMINDER_COUNT_PRESETS, "3"));
    setReminderInterval(getPresetOrCustomValue(ri, REMINDER_INTERVAL_PRESETS, "15"));
    setCustomReminderCount(rc);
    setCustomReminderInterval(ri);
  }, [reminderSettings]);

  useEffect(() => {
    if (employeeType === "full-time") {
      setDailyHours(9);
      setWorkDaysPerWeek(5);
      setMonthlyHours(187);
    }
  }, [employeeType]);

  const refreshSyncStatus = useCallback(() => setSyncStatus(getSyncSnapshot(currentUser)), [currentUser]);

  useEffect(() => {
    const update = () => refreshSyncStatus();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener(SYNC_STATUS_EVENT, update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener(SYNC_STATUS_EVENT, update);
    };
  }, [refreshSyncStatus]);

  useEffect(() => {
    notificationManager.isSubscribed().then(setIsNotificationSubscribed).catch(() => setIsNotificationSubscribed(false));
  }, [currentUser?.id]);

  // Listen for "Create Pay Period" jump from Timesheet
  useEffect(() => {
    const openPeriod = () => {
      localStorage.removeItem("shouldOpenAddPeriod");
      setDaybreakSection("periods");
      setOpenAccordion("periods");
      setSlateTab("periods");
      setEditingPeriodId(null);
      setNewPeriodStart("");
      setNewPeriodEnd("");
      setShowAddPeriod(true);
    };
    if (localStorage.getItem("shouldOpenAddPeriod") === "true") openPeriod();
    window.addEventListener("open-add-period-settings", openPeriod);
    return () => window.removeEventListener("open-add-period-settings", openPeriod);
  }, []);

  const handleSaveAll = async (forceReminderSave = false) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsSaving(true);
    try {
      const parsedSalary = parseFloat(salary) || 0;
      const parsedVacation = parseFloat(annualVacation) || 0;
      const parsedSickDays = parseFloat(sickDays) || 0;
      const parsedDailyHours = parseFloat(dailyHours) || 9;
      const parsedWorkDays = parseFloat(workDaysPerWeek) || 5;
      const parsedMonthlyHours = parseFloat(monthlyHours) || 187;
      const normalizedBreak = coerceBreakTime(breakStartTime);
      const normalizedRemTime = normalizeReminderTime(reminderStartTime);
      const finalCount = reminderCount === "custom" ? parseInt(customReminderCount, 10) : parseInt(reminderCount, 10);
      const finalInterval = reminderInterval === "custom" ? parseInt(customReminderInterval, 10) : parseInt(reminderInterval, 10);

      const errors = validateEmployeeData(name, parsedSalary, parsedVacation, parsedSickDays, employeeType, parsedDailyHours, parsedWorkDays);
      if (!normalizedBreak) errors.push("Daily Break Start must be a valid time (HH:MM, 00:00–23:59)");

      if (errors.length > 0) {
        setConfirmModal({
          isOpen: true,
          title: "Validation Error",
          message: errors.join("\n"),
          type: "danger",
          confirmText: "OK",
          showCancel: false,
          onConfirm: () => setConfirmModal((p) => ({ ...p, isOpen: false })),
        });
        return;
      }

      const changes = detectSettingsChanges({
        form: {
          name,
          salary: parsedSalary,
          employeeType,
          dailyHours: parsedDailyHours,
          workDaysPerWeek: parsedWorkDays,
          monthlyHours: parsedMonthlyHours,
          breakStartTime: normalizedBreak,
          annualVacation: parsedVacation,
          sickDays: parsedSickDays,
          remindersEnabled,
          reminderStartTime: normalizedRemTime,
          reminderCount: finalCount,
          reminderInterval: finalInterval,
        },
        employee,
        leaveSettings,
        reminderSettings,
        hideSalary,
      });

      if (changes.length === 0 && !forceReminderSave) {
        setBreakStartTime(normalizedBreak);
        showToast({ type: "info", title: "No changes to save", message: "Your settings are already up to date." });
        return;
      }

      const trimmedName = name.trim();
      const employeeData = {
        name: trimmedName,
        employeeType,
        dailyHours: parsedDailyHours,
        monthlyHours: parsedMonthlyHours,
        workDaysPerWeek: parsedWorkDays,
        breakStartTime: normalizedBreak,
        ...(hideSalary ? {} : { salary: parsedSalary }),
      };
      const nextLeave = { ...leaveSettings, annualVacation: parsedVacation, sickDays: parsedSickDays };
      const nextRem = {
        enabled: remindersEnabled,
        startTime: normalizedRemTime,
        reminderCount: finalCount,
        intervalMinutes: finalInterval,
        timezone: reminderSettings?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      };

      if (currentUser) {
        saveLocalWorkFields(currentUser.id, employeeData);
        setWorkFieldsPending(currentUser.id, true);
        if (!hideSalary) setSimpleEncryptedItem(`salary_${currentUser.id}`, parsedSalary, currentUser.username);
        localStorage.setItem(getLeaveSettingsUpdatedAtKey(currentUser.id), String(Date.now()));
        setSimpleEncryptedItem(`leaveSettings_${currentUser.id}`, nextLeave, currentUser.username);
        cacheManager.setCachedData(`leaveSettings_${currentUser.id}`, nextLeave);
      }
      if (trimmedName) {
        localStorage.setItem("userDisplayName", trimmedName);
        localStorage.setItem("userDisplayNameTimestamp", String(Date.now()));
        localStorage.setItem("displayNameCloudPending", "true");
      }

      setEmployee((prev) => ({ ...prev, ...employeeData }));
      setBreakStartTime(normalizedBreak);
      setLeaveSettings(nextLeave);
      setLeaveInputsDirty(false);
      setReminderSettings((prev) => ({ ...prev, ...nextRem }));

      const warnings = [];
      if (currentUser && !currentUser.isLocalOnly && navigator.onLine) {
        const tasks = [
          withTimeout(
            supabaseData.saveUserProfile(currentUser.id, {
              employee_type: employeeType,
              daily_hours: parsedDailyHours,
              monthly_hours: parsedMonthlyHours,
              work_days_per_week: parsedWorkDays,
              break_start_time: normalizedBreak,
              ...(trimmedName ? { full_name: trimmedName, username: currentUser.username } : {}),
            }),
            REMINDER_SAVE_TIMEOUT_MS,
            "Profile sync timed out",
          ).then((saved) => {
            if (saved && isProfileSaveConfirmed(saved)) {
              setWorkFieldsPending(currentUser.id, false);
              if (trimmedName) localStorage.removeItem("displayNameCloudPending");
            }
          }).catch((e) => warnings.push(e?.message || "Profile saved locally only.")),
          withTimeout(
            supabaseData.saveLeaveSettings(currentUser.id, {
              annual_vacation: nextLeave.annualVacation,
              sick_days: nextLeave.sickDays,
              personal_days: nextLeave.personalDays,
              used_vacation_days: nextLeave.usedVacationDays,
              used_sick_days: nextLeave.usedSickDays,
              used_personal_days: nextLeave.usedPersonalDays,
            }),
            REMINDER_SAVE_TIMEOUT_MS,
            "Leave settings sync timed out",
          ).catch((e) => warnings.push(e?.message || "Leave settings saved locally only.")),
          withTimeout(
            supabaseData.saveReminderPreferences(currentUser.id, {
              enabled: nextRem.enabled,
              start_time: nextRem.startTime,
              reminder_count: nextRem.reminderCount,
              interval_minutes: nextRem.intervalMinutes,
              timezone: nextRem.timezone,
            }),
            REMINDER_SAVE_TIMEOUT_MS,
            "Reminder sync timed out",
          ).catch((e) => warnings.push(e?.message || "Reminders saved locally only.")),
        ];
        await Promise.all(tasks);
      }

      showToast(buildSaveResult({ changes, warnings }));
    } finally {
      busyRef.current = false;
      setIsSaving(false);
    }
  };

  const handleAddPeriod = (e) => {
    e.preventDefault();
    const errors = validatePeriodDates(newPeriodStart, newPeriodEnd, periods, editingPeriodId);
    if (errors.length > 0) {
      setConfirmModal({
        isOpen: true,
        title: "Invalid Period",
        message: errors.join("\n"),
        type: "danger",
        confirmText: "OK",
        showCancel: false,
        onConfirm: () => setConfirmModal((p) => ({ ...p, isOpen: false })),
      });
      return;
    }

    const fmt = (d) => `${d.getDate()} ${d.toLocaleString("en-US", { month: "short" })}`;
    const sd = new Date(newPeriodStart);
    const ed = new Date(newPeriodEnd);
    const autoLabel = `${fmt(sd)} - ${fmt(ed)} ${ed.getFullYear()}`;

    if (editingPeriodId) {
      markPeriodDirty(editingPeriodId);
      setPeriods(periods.map((p) => (p.id === editingPeriodId ? { ...p, label: autoLabel, start_date: newPeriodStart, end_date: newPeriodEnd } : p)));
    } else {
      setPeriods([...periods, { id: `period-${Date.now()}`, label: autoLabel, start_date: newPeriodStart, end_date: newPeriodEnd }]);
    }

    setShowAddPeriod(false);
    setEditingPeriodId(null);
    setNewPeriodStart("");
    setNewPeriodEnd("");
    showToast({ type: "success", title: editingPeriodId ? "Period updated" : "Period added", message: autoLabel });
  };

  const handleSetCurrentPeriod = async (period) => {
    if (!period || settingCurrentPeriodId) return;
    setSettingCurrentPeriodId(period.id);
    try {
      const result = await setCurrentPeriod(period.id);
      setNotifModal({
        isOpen: true,
        isError: !result?.success,
        title: result?.success ? "Period Updated" : "Update Failed",
        message: result?.success ? `"${period.label}" is now the active period.` : (result?.error || "Could not switch period."),
      });
    } finally {
      setSettingCurrentPeriodId(null);
    }
  };

  const handleDeletePeriod = (periodId) => {
    if (periods.length <= 1) {
      setConfirmModal({
        isOpen: true,
        title: "Cannot Delete",
        message: "You must keep at least one pay period.",
        type: "warning",
        confirmText: "OK",
        showCancel: false,
        onConfirm: () => setConfirmModal((p) => ({ ...p, isOpen: false })),
      });
      return;
    }
    const target = periods.find((p) => p.id === periodId);
    setConfirmModal({
      isOpen: true,
      title: "Delete Pay Period?",
      message: `Delete "${target?.label}"? This cannot be undone.`,
      type: "danger",
      confirmText: "Delete",
      cancelText: "Cancel",
      showCancel: true,
      onConfirm: () => {
        const remaining = periods.filter((p) => p.id !== periodId);
        deletePeriod(periodId);
        if (String(currentPeriodId) === String(periodId) && remaining[0]) {
          setCurrentPeriodId(remaining[0].id);
          setPeriods(remaining.map((p) => ({ ...p, is_current: p.id === remaining[0].id })));
        }
        setConfirmModal((p) => ({ ...p, isOpen: false }));
        showToast({ type: "success", title: "Period deleted", message: target?.label });
      },
    });
  };

  const handleSync = async (direction) => {
    if (!navigator.onLine) {
      setNotifModal({ isOpen: true, isError: false, title: "Offline", message: "Connect to the internet to sync." });
      return;
    }
    setIsSyncingNow(true);
    setSyncDirectionBusy(direction);
    try {
      const fn = direction === "push" ? syncToCloud : syncFromCloud;
      const res = await withTimeout(fn({ waitForCurrentSyncMs: 10000 }), MANUAL_SYNC_TIMEOUT_MS, "Sync timed out.");
      if (direction === "pull" && res?.success) setLastRefreshed(new Date().toISOString());
      if (currentUser?.id && res?.success) clearPendingTimeEntrySync(currentUser.id, []);
      refreshSyncStatus();
      if (!res?.requiresResolution) {
        setNotifModal({ isOpen: true, isError: !res?.success, title: res?.success ? "Sync Complete" : "Sync Failed", message: res?.message || "Done." });
      }
    } catch (err) {
      setNotifModal({ isOpen: true, isError: true, title: "Sync Failed", message: err?.message || "Unknown error" });
    } finally {
      setIsSyncingNow(false);
      setSyncDirectionBusy(null);
    }
  };

  const handleCheckUpdate = async () => {
    setIsCheckingVersion(true);
    setVersionCheckStatus("");
    try {
      if (!import.meta.env.PROD) {
        setVersionCheckStatus("Update checks are active in installed production builds.");
        return;
      }
      const reg = await navigator.serviceWorker?.ready;
      await reg?.update?.();
      setVersionCheckStatus(reg?.waiting ? "New version ready — reload to update." : "You are on the latest version.");
    } catch (e) {
      setVersionCheckStatus(e?.message || "Could not check for updates.");
    } finally {
      setIsCheckingVersion(false);
    }
  };

  const handleUnlockDanger = async (e) => {
    e.preventDefault();
    setDangerUnlockError("");
    setIsUnlockingDanger(true);
    try {
      await withTimeout(verifyPassword(dangerPassword), 10000, "Verification timed out.");
      setIsDangerUnlocked(true);
      setDangerPassword("");
    } catch (err) {
      setDangerUnlockError(err?.message || "Incorrect password");
    } finally {
      setIsUnlockingDanger(false);
    }
  };

  const handleClearToday = () => {
    const today = getLocalDateString();
    if (!entries.some((e) => e.date === today)) {
      setNotifModal({ isOpen: true, isError: false, title: "No Data", message: `No entry found for today (${today}).` });
      return;
    }
    deleteEntry(today);
  };

  const handleClearPeriod = () => {
    const cp = periods.find((p) => String(p.id) === String(currentPeriodId));
    if (!cp) return;
    const ps = cp.start_date || cp.start;
    const pe = cp.end_date || cp.end;
    const removed = entries.filter((e) => e.date >= ps && e.date <= pe);
    if (!removed.length) {
      setNotifModal({ isOpen: true, isError: false, title: "No Data", message: `No entries in ${cp.label}.` });
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: "Clear Current Period?",
      message: `Remove ${removed.length} entries from "${cp.label}"?`,
      type: "danger",
      confirmText: "Clear Period",
      showCancel: true,
      onConfirm: () => {
        if (currentUser?.id && !currentUser.isLocalOnly) markPendingTimeEntryDelete(currentUser.id, removed);
        setEntries(entries.filter((e) => e.date < ps || e.date > pe));
        setConfirmModal((p) => ({ ...p, isOpen: false }));
        showToast({ type: "success", title: "Period cleared", message: cp.label });
      },
    });
  };

  const handleClearAll = () => {
    setConfirmModal({
      isOpen: true,
      title: "Delete All Data?",
      message: `This permanently wipes ${entries.length} entries and ${periods.length} periods.`,
      type: "danger",
      confirmText: "Delete All",
      showCancel: true,
      onConfirm: () => {
        if (window.prompt("Type DELETE to confirm:") === "DELETE") {
          clearAllData();
          showToast({ type: "success", title: "All data deleted" });
        }
        setConfirmModal((p) => ({ ...p, isOpen: false }));
      },
    });
  };

  const handleDeleteAccount = () => {
    if (!currentUser) return;
    setConfirmModal({
      isOpen: true,
      title: "Delete Account?",
      message: `Permanently delete "${currentUser.username}" and all data?`,
      type: "danger",
      confirmText: "Delete Account",
      showCancel: true,
      onConfirm: () => {
        if (window.prompt(`Type "${currentUser.username}" to confirm:`) === currentUser.username) {
          deleteUser(currentUser.username);
          window.location.reload();
        }
        setConfirmModal((p) => ({ ...p, isOpen: false }));
      },
    });
  };

  // Categorize pay periods
  const activePeriod = periods.find((p) => String(p.id) === String(currentPeriodId)) || periods.find((p) => p.is_current);
  const activeStart = activePeriod?.start_date || activePeriod?.start || "";
  const others = periods.filter((p) => String(p.id) !== String(activePeriod?.id));
  const upcoming = activePeriod ? others.filter((p) => (p.start_date || p.start || "") > activeStart) : [];
  const previous = activePeriod ? others.filter((p) => (p.start_date || p.start || "") <= activeStart) : others;

  const renderSectionBody = (sectionId) => {
    if (sectionId === "theme") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="tt-section-box">
            <div className="tt-section-label">App Theme</div>
            <StylePicker />
          </div>

          <div className="tt-section-box">
            <div className="tt-section-label">Color Mode</div>
            <LiquidSegmented
              ariaLabel="Color mode"
              value={theme}
              onChange={(next) => setTheme(next)}
              options={[
                { value: "light", label: "Light", icon: <i className="fa-solid fa-sun" aria-hidden="true" /> },
                { value: "dark", label: "Dark", icon: <i className="fa-solid fa-moon" aria-hidden="true" /> },
                { value: "system", label: "System", icon: <i className="fa-solid fa-desktop" aria-hidden="true" /> },
              ]}
            />
            <span className="tt-form-hint">Currently rendering {activeTheme} mode.</span>
          </div>

          <div className="tt-section-box">
            <div className="tt-section-label">App Icon</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: 8 }}>
              {APP_ICONS.map((icon) => (
                <button
                  key={icon.id}
                  type="button"
                  aria-pressed={appIcon === icon.id}
                  onClick={() => { setAppIcon(icon.id); setAppIconState(icon.id); }}
                  style={{
                    display: "grid",
                    justifyItems: "center",
                    gap: 5,
                    padding: 7,
                    borderRadius: 12,
                    background: appIcon === icon.id ? "var(--tt-accent-soft)" : "var(--tt-surface-2)",
                    border: appIcon === icon.id ? "1.5px solid var(--tt-accent)" : "1px solid var(--tt-border)",
                    color: "var(--tt-text-2)",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <span style={{ display: "flex", gap: 3 }}>
                    <img src={icon.light} alt="" width="24" height="24" style={{ borderRadius: 6 }} />
                    <img src={icon.dark} alt="" width="24" height="24" style={{ borderRadius: 6 }} />
                  </span>
                  {icon.label}
                </button>
              ))}
            </div>
            <span className="tt-form-hint">
              On iPhone, open <a href={appIconHandoffUrl(appIcon)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--tt-accent)" }}>Safari</a> › Share › Add to Home Screen.
            </span>
          </div>
        </div>
      );
    }

    if (sectionId === "profile") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="tt-section-box">
            <div className="tt-section-label">Personal &amp; Pay</div>
            <div className="tt-form-row">
              <label className="tt-form-label">Display Name</label>
              <input type="text" className="tt-field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your display name" />
            </div>
            {!hideSalary && (
              <div className="tt-form-row">
                <label className="tt-form-label">Monthly Salary (L.E.)</label>
                <input type="number" inputMode="decimal" className="tt-field tt-mono" value={salary} onChange={(e) => setSalary(e.target.value)} min="0" step="0.01" />
              </div>
            )}
            <div className="tt-form-row">
              <label className="tt-form-label">Employee Type</label>
              <CustomSelect
                id="employee-type-select"
                name="employeeType"
                value={employeeType}
                onChange={(e) => setEmployeeType(e.target.value)}
                options={[{ label: "Full-Time", value: "full-time" }, { label: "Part-Time", value: "part-time" }]}
              />
            </div>
            {employeeType === "part-time" && (
              <div className="tt-grid-2">
                <div className="tt-form-row">
                  <label className="tt-form-label">Daily Hours</label>
                  <input type="number" inputMode="decimal" className="tt-field tt-mono" value={dailyHours} onChange={(e) => setDailyHours(e.target.value)} min="6" max="9" step="0.5" />
                </div>
                <div className="tt-form-row">
                  <label className="tt-form-label">Days / Week</label>
                  <input type="number" inputMode="numeric" className="tt-field tt-mono" value={workDaysPerWeek} onChange={(e) => setWorkDaysPerWeek(e.target.value)} min="3" max="5" />
                </div>
              </div>
            )}
          </div>

          <div className="tt-section-box">
            <div className="tt-section-label">Breaks &amp; Leave Policy</div>
            <div className="tt-form-row">
              <label className="tt-form-label">Daily Break Start (HH:MM)</label>
              <input
                type="text"
                inputMode="numeric"
                className="tt-field tt-mono"
                placeholder="13:00"
                maxLength={8}
                value={breakStartTime || ""}
                onChange={(e) => setBreakStartTime(formatTimeTyping(e.target.value))}
                onKeyDown={(e) => handleTimeKeyDown(e, breakStartTime, setBreakStartTime)}
                onBlur={(e) => {
                  const next = normalizeTimeOnBlur(e.target.value, { includeSeconds: false });
                  if (next) setBreakStartTime(next);
                }}
              />
            </div>
            <div className="tt-grid-2">
              <div className="tt-form-row">
                <label className="tt-form-label">Vacation Days</label>
                <input type="number" inputMode="numeric" className="tt-field tt-mono" value={annualVacation} onChange={(e) => { setLeaveInputsDirty(true); setAnnualVacation(e.target.value); }} min="0" max="365" />
              </div>
              <div className="tt-form-row">
                <label className="tt-form-label">Sick Days</label>
                <input type="number" inputMode="numeric" className="tt-field tt-mono" value={sickDays} onChange={(e) => { setLeaveInputsDirty(true); setSickDays(e.target.value); }} min="0" max="365" />
              </div>
            </div>
          </div>

          <button type="button" className="tt-btn tt-btn--primary" disabled={isSaving} onClick={() => handleSaveAll(false)}>
            {isSaving ? <><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />Saving…</> : "Save Changes"}
          </button>
        </div>
      );
    }

    if (sectionId === "periods") {
      const renderPeriodRow = (p, isCurrent = false) => (
        <div key={p.id} className="tt-period-item">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span>{p.label}</span>
              {isCurrent && <span className="tt-badge-active">Active</span>}
            </div>
            <div className="tt-mono" style={{ fontSize: 11, color: "var(--tt-text-3)" }}>
              {p.start_date || p.start} → {p.end_date || p.end}
            </div>
          </div>
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
            {!isCurrent && (
              <button
                type="button"
                className="tt-btn tt-btn--secondary tt-btn--sm"
                disabled={settingCurrentPeriodId === p.id}
                onClick={() => handleSetCurrentPeriod(p)}
              >
                {settingCurrentPeriodId === p.id ? "…" : "Set Active"}
              </button>
            )}
            <button
              type="button"
              className="tt-btn tt-btn--secondary tt-btn--sm"
              onClick={() => {
                setEditingPeriodId(p.id);
                setNewPeriodStart(p.start_date || p.start);
                setNewPeriodEnd(p.end_date || p.end);
                setShowAddPeriod(true);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className="tt-btn tt-btn--danger tt-btn--sm"
              disabled={periods.length <= 1}
              onClick={() => handleDeletePeriod(p.id)}
            >
              Delete
            </button>
          </div>
        </div>
      );

      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <button
            type="button"
            className="tt-btn tt-btn--primary"
            onClick={() => {
              setEditingPeriodId(null);
              setNewPeriodStart("");
              setNewPeriodEnd("");
              setShowAddPeriod(true);
            }}
          >
            <i className="fa-solid fa-plus" aria-hidden="true" />
            <span>Add Pay Period</span>
          </button>

          {activePeriod && (
            <div className="tt-section-box">
              <div className="tt-section-label">Active Period</div>
              {renderPeriodRow(activePeriod, true)}
            </div>
          )}

          {upcoming.length > 0 && (
            <div className="tt-section-box">
              <button type="button" className="tt-inline-row" style={{ border: 0, background: "transparent", padding: 0, color: "var(--tt-text)", fontWeight: 700, cursor: "pointer" }} onClick={() => setShowUpcoming((p) => !p)}>
                <span className="tt-section-label">Upcoming ({upcoming.length})</span>
                <i className={`fa-solid fa-chevron-${showUpcoming ? "up" : "down"}`} style={{ fontSize: 11, color: "var(--tt-text-3)" }} />
              </button>
              {showUpcoming && upcoming.map((p) => renderPeriodRow(p))}
            </div>
          )}

          {previous.length > 0 && (
            <div className="tt-section-box">
              <button type="button" className="tt-inline-row" style={{ border: 0, background: "transparent", padding: 0, color: "var(--tt-text)", fontWeight: 700, cursor: "pointer" }} onClick={() => setShowPrevious((p) => !p)}>
                <span className="tt-section-label">Previous ({previous.length})</span>
                <i className={`fa-solid fa-chevron-${showPrevious ? "up" : "down"}`} style={{ fontSize: 11, color: "var(--tt-text-3)" }} />
              </button>
              {showPrevious && previous.map((p) => renderPeriodRow(p))}
            </div>
          )}
        </div>
      );
    }

    if (sectionId === "alerts") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="tt-section-box">
            <div className="tt-inline-row">
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Check-in Reminders</div>
                <div className="tt-form-hint">Daily automated shift notifications</div>
              </div>
              <AppSwitch ariaLabel="Enable check-in reminders" checked={remindersEnabled} onCheckedChange={setRemindersEnabled} />
            </div>

            {remindersEnabled && (
              <>
                <div className="tt-form-row">
                  <label className="tt-form-label">Start Time (HH:MM:SS)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="tt-field tt-mono"
                    placeholder="09:00"
                    value={reminderStartTime || ""}
                    onChange={(e) => setReminderStartTime(formatTimeTyping(e.target.value))}
                    onKeyDown={(e) => handleTimeKeyDown(e, reminderStartTime, setReminderStartTime)}
                    onBlur={(e) => {
                      const next = normalizeTimeOnBlur(e.target.value, { includeSeconds: false });
                      if (next) setReminderStartTime(next);
                    }}
                  />
                </div>
                <div className="tt-grid-2">
                  <div className="tt-form-row">
                    <label className="tt-form-label">Count</label>
                    {reminderCount === "custom" ? (
                      <div className="tt-custom-input-wrap">
                        <input type="number" inputMode="numeric" className="tt-field tt-mono" value={customReminderCount} onChange={(e) => setCustomReminderCount(e.target.value)} min="1" max="100" />
                        <button
                          type="button"
                          className="tt-custom-reset-btn"
                          title="Choose from presets"
                          aria-label="Choose count from presets"
                          onClick={() => setReminderCount(REMINDER_COUNT_PRESETS[0] || "3")}
                        >
                          <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <CustomSelect
                        name="reminderCount"
                        value={reminderCount}
                        onChange={(e) => setReminderCount(e.target.value)}
                        options={[...REMINDER_COUNT_PRESETS.map((n) => ({ label: n, value: n })), { label: "Custom", value: "custom" }]}
                      />
                    )}
                  </div>
                  <div className="tt-form-row">
                    <label className="tt-form-label">Interval (min)</label>
                    {reminderInterval === "custom" ? (
                      <div className="tt-custom-input-wrap">
                        <input type="number" inputMode="numeric" className="tt-field tt-mono" value={customReminderInterval} onChange={(e) => setCustomReminderInterval(e.target.value)} min="1" max="1440" />
                        <button
                          type="button"
                          className="tt-custom-reset-btn"
                          title="Choose from presets"
                          aria-label="Choose interval from presets"
                          onClick={() => setReminderInterval(REMINDER_INTERVAL_PRESETS[0] || "5")}
                        >
                          <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <CustomSelect
                        name="reminderInterval"
                        value={reminderInterval}
                        onChange={(e) => setReminderInterval(e.target.value)}
                        options={[...REMINDER_INTERVAL_PRESETS.map((n) => ({ label: `${n} min`, value: n })), { label: "Custom", value: "custom" }]}
                      />
                    )}
                  </div>
                </div>
                <div className="tt-inline-row">
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>Web Push</div>
                    <div className="tt-form-hint">{import.meta.env.PROD ? "Requires Home Screen install on iOS" : "Production HTTPS only"}</div>
                  </div>
                  <button
                    type="button"
                    className="tt-btn tt-btn--secondary tt-btn--sm"
                    disabled={!import.meta.env.PROD || isNotificationBusy}
                    onClick={async () => {
                      setIsNotificationBusy(true);
                      try {
                        if (isNotificationSubscribed) await notificationManager.unsubscribeUser(currentUser?.id);
                        else await notificationManager.subscribeUser(currentUser?.id);
                        setIsNotificationSubscribed(await notificationManager.isSubscribed());
                      } catch (e) {
                        setNotifModal({ isOpen: true, isError: true, title: "Push Error", message: e?.message || "Failed" });
                      } finally {
                        setIsNotificationBusy(false);
                      }
                    }}
                  >
                    {isNotificationBusy ? "…" : isNotificationSubscribed ? "Disable" : "Enable"}
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="tt-section-box">
            <div className="tt-inline-row">
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Haptic Feedback</div>
                <div className="tt-form-hint">Subtle tap vibration on supported devices</div>
              </div>
              <AppSwitch
                ariaLabel="Haptic feedback"
                checked={hapticEnabled}
                onCheckedChange={() => {
                  const next = !hapticEnabled;
                  setHapticEnabled(next);
                  hapticFeedback.setEnabled(next);
                }}
              />
            </div>
          </div>

          <button type="button" className="tt-btn tt-btn--primary" disabled={isSaving} onClick={() => handleSaveAll(true)}>
            {isSaving ? "Saving…" : "Save Alerts"}
          </button>
        </div>
      );
    }

    if (sectionId === "data") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="tt-section-box">
            <div className="tt-section-label">Cloud Sync</div>
            <div className="tt-grid-2" style={{ fontSize: 12 }}>
              <div><span style={{ color: "var(--tt-text-3)" }}>Status:</span> <strong>{syncStatus.isOnline ? "Online" : "Offline"}</strong></div>
              <div><span style={{ color: "var(--tt-text-3)" }}>Pending:</span> <strong className="tt-mono">{syncStatus.pendingUploads}</strong></div>
              <div><span style={{ color: "var(--tt-text-3)" }}>Conflicts:</span> <strong className="tt-mono">{pendingConflicts?.length || 0}</strong></div>
              <div><span style={{ color: "var(--tt-text-3)" }}>Saved:</span> <strong>{lastSaved ? new Date(lastSaved).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</strong></div>
            </div>
            <div className="tt-grid-2">
              <button type="button" className="tt-btn tt-btn--secondary tt-btn--sm" disabled={isSyncingNow} onClick={() => handleSync("push")}>
                <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" />
                <span>{syncDirectionBusy === "push" ? "Uploading…" : "Push"}</span>
              </button>
              <button type="button" className="tt-btn tt-btn--primary tt-btn--sm" disabled={isSyncingNow} onClick={() => handleSync("pull")}>
                <i className="fa-solid fa-cloud-arrow-down" aria-hidden="true" />
                <span>{syncDirectionBusy === "pull" ? "Pulling…" : "Pull"}</span>
              </button>
            </div>
          </div>

          <div className="tt-section-box">
            <div className="tt-section-label">Backup &amp; Restore</div>
            <div className="tt-grid-2">
              <button type="button" className="tt-btn tt-btn--secondary" onClick={() => { localStorage.setItem("lastBackupDate", new Date().toISOString()); setShowExportModal(true); }}>
                <i className="fa-solid fa-file-export" aria-hidden="true" />
                <span>Export</span>
              </button>
              <button type="button" className="tt-btn tt-btn--secondary" onClick={() => setShowImportModal(true)}>
                <i className="fa-solid fa-file-import" aria-hidden="true" />
                <span>Import</span>
              </button>
            </div>
          </div>

          <div className="tt-section-box">
            <div className="tt-inline-row">
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>App Version v{appVersion}</div>
                <div className="tt-form-hint">{versionCheckStatus || (import.meta.env.PROD ? "Installed PWA" : "Development preview")}</div>
              </div>
              <button type="button" className="tt-btn tt-btn--secondary tt-btn--sm" disabled={isCheckingVersion} onClick={handleCheckUpdate}>
                {isCheckingVersion ? "…" : "Check"}
              </button>
            </div>
          </div>
        </div>
      );
    }

    // More: Account + Danger Zone
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="tt-section-box">
          <div className="tt-inline-row">
            <div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{currentUser?.username || "Account"}</div>
              <div className="tt-form-hint">{currentUser?.email || (currentUser?.isLocalOnly ? "Guest / local session" : "Signed in")}</div>
            </div>
            <button type="button" className="tt-btn tt-btn--danger tt-btn--sm" onClick={() => setShowLogoutModal(true)}>
              <i className="fa-solid fa-right-from-bracket" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        <div className="tt-section-box" style={{ borderColor: "var(--tt-danger-soft)" }}>
          <div className="tt-inline-row">
            <span className="tt-section-label" style={{ color: "var(--tt-danger)" }}>Danger Zone</span>
            {isDangerUnlocked && (
              <button type="button" className="tt-btn tt-btn--secondary tt-btn--sm" onClick={() => setIsDangerUnlocked(false)}>Lock</button>
            )}
          </div>
          {!isDangerUnlocked ? (
            <form onSubmit={handleUnlockDanger} style={{ display: "flex", gap: 8 }}>
              <input type="password" className="tt-field" value={dangerPassword} onChange={(e) => { setDangerPassword(e.target.value); setDangerUnlockError(""); }} placeholder="Enter password to unlock" />
              <button type="submit" className="tt-btn tt-btn--danger" disabled={isUnlockingDanger || !dangerPassword.trim()}>
                {isUnlockingDanger ? "…" : "Unlock"}
              </button>
            </form>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button type="button" className="tt-btn tt-btn--danger" onClick={handleClearToday}>Clear Today&apos;s Entry</button>
              <button type="button" className="tt-btn tt-btn--danger" onClick={handleClearPeriod}>Clear Current Period</button>
              <button type="button" className="tt-btn tt-btn--danger" onClick={handleClearAll}>Delete All Data</button>
              <button type="button" className="tt-btn tt-btn--danger" onClick={handleDeleteAccount}>Delete Account</button>
            </div>
          )}
          {dangerUnlockError && <div style={{ fontSize: 12, color: "var(--tt-danger)" }}>{dangerUnlockError}</div>}
        </div>
      </div>
    );
  };

  // DAYBREAK: Drill-down list -> fixed "< All Settings" header + scrollable body
  const renderDaybreak = () => {
    if (daybreakSection) {
      const meta = SECTIONS.find((s) => s.id === daybreakSection);
      return (
        <>
          <div className="tt-st-head tt-st-back-bar">
            <button type="button" className="tt-btn tt-btn--ghost tt-btn--sm" style={{ paddingLeft: 4 }} onClick={() => setDaybreakSection(null)}>
              <i className="fa-solid fa-chevron-left" aria-hidden="true" />
              <span>All Settings</span>
            </button>
            <strong style={{ fontSize: 14, flex: 1, textAlign: "right" }}>{meta?.label}</strong>
          </div>
          <div className="tt-scroll-area sub-enter-fwd" style={{ paddingBottom: 14 }}>
            {renderSectionBody(daybreakSection)}
          </div>
        </>
      );
    }

    return (
      <div className="tt-scroll-area sub-enter-back" style={{ paddingBottom: 14 }}>
        <div className="tt-st-list">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" className="tt-st-row" onClick={() => setDaybreakSection(s.id)}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <span className={`tt-st-row-icon ${s.id === "more" ? "danger" : ""}`}>
                  <i className={`fa-solid ${s.icon}`} aria-hidden="true" />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{s.label}</div>
                  <div style={{ fontSize: 11.5, color: "var(--tt-text-3)" }}>{s.desc}</div>
                </div>
              </div>
              <i className="fa-solid fa-chevron-right" style={{ fontSize: 11, color: "var(--tt-text-3)" }} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    );
  };

  // ATELIER & SAGE: Smooth CSS grid accordions / grouped expandable cards
  const renderAccordions = () => (
    <div
      className={`tt-scroll-area tt-acc-list ${openAccordion ? "has-open" : ""}`}
      style={{ display: "flex", flexDirection: "column", gap: appStyle === "sage" ? 9 : 0, paddingBottom: 14 }}
    >
      {SECTIONS.map((s) => {
        const isOpen = openAccordion === s.id;
        return (
          <div key={s.id} className={`tt-acc-item ${isOpen ? "open" : ""}`}>
            <button type="button" className="tt-acc-head" onClick={() => setOpenAccordion(isOpen ? null : s.id)} aria-expanded={isOpen}>
              <div className="tt-acc-head-main">
                {appStyle === "sage" && (
                  <span className={`tt-st-row-icon ${s.id === "more" ? "danger" : ""}`}>
                    <i className={`fa-solid ${s.icon}`} aria-hidden="true" />
                  </span>
                )}
                <div>
                  <div className={appStyle === "atelier" ? "tt-serif" : ""} style={{ fontSize: 14.5, fontWeight: 700 }}>{s.label}</div>
                  <div className="tt-acc-desc" style={{ fontSize: 11.5, color: "var(--tt-text-3)" }}>{s.desc}</div>
                </div>
              </div>
              <i className="fa-solid fa-chevron-down tt-acc-chev" aria-hidden="true" />
            </button>
            <div className="tt-acc-body">
              <div className="tt-acc-body-inner">
                <div className="tt-acc-pad">{renderSectionBody(s.id)}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  // SLATE: Fixed top sliding segmented tabs + scrollable panel below
  const renderSlate = () => {
    const order = ["profile", "periods", "alerts", "data", "theme", "more"];
    const tabs = order.map((id) => {
      const s = SECTIONS.find((x) => x.id === id);
      return { value: id, label: s.short };
    });
    return (
      <>
        <div className="tt-st-head">
          <LiquidSegmented
            role="tablist"
            ariaLabel="Settings sections"
            className="seg-accent"
            compact
            value={slateTab}
            onChange={setSlateTab}
            options={tabs}
          />
        </div>
        <div key={slateTab} className="tt-scroll-area sub-enter-fade" style={{ paddingBottom: 14 }}>
          {renderSectionBody(slateTab)}
        </div>
      </>
    );
  };

  return (
    <section className="tt-st" aria-label="Settings">
      {appStyle === "slate"
        ? renderSlate()
        : appStyle === "atelier" || appStyle === "sage"
          ? renderAccordions()
          : renderDaybreak()}

      {/* Add / Edit Pay Period Modal — 4-style chrome + non-overflowing iOS date inputs */}
      {showAddPeriod && (
        <ModalShell
          compact
          showCloseButton={false}
          title={editingPeriodId ? "Edit Pay Period" : "Add Pay Period"}
          contentClassName={`tt-period-modal tt-eem tt-eem--${appStyle}`}
          onClose={() => { setShowAddPeriod(false); setEditingPeriodId(null); }}
        >
          {appStyle === "daybreak" ? (
            <div className="tt-eem-db-nav">
              <button
                type="button"
                className="tt-eem-db-nav-btn is-cancel"
                onClick={() => { setShowAddPeriod(false); setEditingPeriodId(null); }}
              >
                Cancel
              </button>
              <div className="tt-eem-db-nav-center">
                <h2 className="tt-eem-db-title">{editingPeriodId ? "Edit Pay Period" : "Add Pay Period"}</h2>
              </div>
              <button
                type="submit"
                form="rd-period-form"
                className="tt-eem-db-nav-btn is-save"
              >
                {editingPeriodId ? "Save" : "Add"}
              </button>
            </div>
          ) : appStyle === "atelier" ? (
            <div className="tt-eem-at-head">
              <div>
                <div className="tt-eem-at-eyebrow tt-mono">PAY CYCLE</div>
                <h2 className="tt-eem-at-title">{editingPeriodId ? "Edit Pay Period" : "Add Pay Period"}</h2>
              </div>
              <button
                type="button"
                className="tt-eem-close-icon"
                onClick={() => { setShowAddPeriod(false); setEditingPeriodId(null); }}
                aria-label="Close"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          ) : appStyle === "sage" ? (
            <div className="tt-eem-sg-head">
              <div>
                <span className="tt-eem-sg-pill">Pay Cycle</span>
                <h2 className="tt-eem-sg-title">{editingPeriodId ? "Edit Pay Period" : "Add Pay Period"}</h2>
              </div>
              <button
                type="button"
                className="tt-eem-close-icon"
                onClick={() => { setShowAddPeriod(false); setEditingPeriodId(null); }}
                aria-label="Close"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="tt-eem-sl-head">
              <div className="tt-eem-sl-head-left">
                <span className="tt-eem-sl-tag tt-mono">{editingPeriodId ? "PERIOD // EDIT" : "PERIOD // NEW"}</span>
                <h2 className="tt-eem-sl-title">{editingPeriodId ? "Edit Pay Period" : "Add Pay Period"}</h2>
              </div>
              <button
                type="button"
                className="tt-eem-close-icon"
                onClick={() => { setShowAddPeriod(false); setEditingPeriodId(null); }}
                aria-label="Close"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          )}

          <form id="rd-period-form" onSubmit={handleAddPeriod} className="tt-eem-body tt-period-form">
            <div className="tt-eem-section">
              <div className="tt-eem-section-label">Date Range</div>
              <div className="tt-eem-group tt-period-date-stack">
                <div className="tt-form-row">
                  <label htmlFor="rd-period-start" className="tt-eem-sublabel">Start Date</label>
                  <input
                    id="rd-period-start"
                    type="date"
                    className="tt-eem-input tt-date-input tt-mono"
                    value={newPeriodStart}
                    onChange={(e) => setNewPeriodStart(e.target.value)}
                    required
                  />
                </div>
                <div className="tt-form-row">
                  <label htmlFor="rd-period-end" className="tt-eem-sublabel">End Date</label>
                  <input
                    id="rd-period-end"
                    type="date"
                    className="tt-eem-input tt-date-input tt-mono"
                    value={newPeriodEnd}
                    onChange={(e) => setNewPeriodEnd(e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>
            <div className="tt-form-hint">Periods must be 1–35 days long and cannot overlap existing periods.</div>
          </form>

          {appStyle !== "daybreak" && (
            <div className="tt-eem-foot">
              <button
                type="button"
                className="tt-eem-btn is-cancel"
                onClick={() => { setShowAddPeriod(false); setEditingPeriodId(null); }}
              >
                Cancel
              </button>
              <button type="submit" form="rd-period-form" className="tt-eem-btn is-save">
                {editingPeriodId ? (appStyle === "slate" ? "UPDATE" : "Update Period") : (appStyle === "slate" ? "CREATE" : "Add Period")}
              </button>
            </div>
          )}
        </ModalShell>
      )}

      <React.Suspense fallback={null}>
        {showExportModal && <ExportModal onClose={() => setShowExportModal(false)} />}
        {showImportModal && <ImportModal onClose={() => setShowImportModal(false)} />}
      </React.Suspense>

      <LogoutModal
        isOpen={showLogoutModal}
        onClose={() => !isLoggingOut && setShowLogoutModal(false)}
        onConfirm={async () => {
          try { await logout(); } finally { setShowLogoutModal(false); }
        }}
        isSigningOut={isLoggingOut}
      />

      <AlertModal
        isOpen={notifModal.isOpen}
        title={notifModal.title}
        message={notifModal.message}
        type={notifModal.isError ? "error" : "success"}
        onClose={() => setNotifModal((p) => ({ ...p, isOpen: false }))}
      />
    </section>
  );
}

export default RedesignSettings;
