import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { useSupabaseAuth } from "./SupabaseAuthContext";
import { supabaseData } from "../utils/supabaseData";
import {
  setSimpleEncryptedItem,
  getSimpleEncryptedItem,
} from "../utils/simple-encryption";
import { multiTabSync } from "../utils/multiTabSync";
import cacheManager from "../utils/cacheManager";
import { isRealName, resolveDisplayName } from "../utils/displayName";
import {
  DEFAULT_WORK_FIELDS,
  resolveWorkFields,
  toCloudWorkFields,
  loadLocalWorkFields,
  saveLocalWorkFields,
  isWorkFieldsPending,
  setWorkFieldsPending,
  hasRealWorkFields,
  isProfileSaveConfirmed,
} from "../utils/profilePrefs";

const UserPreferencesContext = createContext();

const DEFAULT_LEAVE_SETTINGS = {
  annualVacation: 10,
  sickDays: 7,
  personalDays: 2,
  usedVacationDays: 0,
  usedSickDays: 0,
  usedPersonalDays: 0,
};

const toFiniteNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const normalizeLeaveSettings = (settings = {}) => ({
  annualVacation: toFiniteNumber(
    settings.annualVacation ?? settings.annual_vacation,
    DEFAULT_LEAVE_SETTINGS.annualVacation,
  ),
  sickDays: toFiniteNumber(
    settings.sickDays ?? settings.sick_days,
    DEFAULT_LEAVE_SETTINGS.sickDays,
  ),
  personalDays: toFiniteNumber(
    settings.personalDays ?? settings.personal_days,
    DEFAULT_LEAVE_SETTINGS.personalDays,
  ),
  usedVacationDays: toFiniteNumber(
    settings.usedVacationDays ?? settings.used_vacation_days,
    DEFAULT_LEAVE_SETTINGS.usedVacationDays,
  ),
  usedSickDays: toFiniteNumber(
    settings.usedSickDays ?? settings.used_sick_days,
    DEFAULT_LEAVE_SETTINGS.usedSickDays,
  ),
  usedPersonalDays: toFiniteNumber(
    settings.usedPersonalDays ?? settings.used_personal_days,
    DEFAULT_LEAVE_SETTINGS.usedPersonalDays,
  ),
});

const normalizeReminderTime = (value, fallback = "09:00") => {
  if (typeof value !== "string") return fallback;
  const match = value.match(/^(\d{2}:\d{2})/);
  return match ? match[1] : fallback;
};

const getLeaveSettingsUpdatedAtKey = (userId) =>
  `leaveSettingsUpdatedAt_${userId}`;

const getTimestampMs = (value) => {
  if (!value) return 0;
  const numeric = Number(value);
  if (Number.isFinite(numeric)) return numeric;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const APP_STYLES = [
  { id: "classic", name: "Classic", desc: "Original Bento design" },
  { id: "daybreak", name: "Daybreak", desc: "Native iOS craft" },
  { id: "atelier", name: "Atelier", desc: "Warm editorial ledger" },
  { id: "sage", name: "Sage", desc: "Nordic botanical calm" },
  { id: "slate", name: "Slate", desc: "Pro studio tabular" },
];

const VALID_APP_STYLES = APP_STYLES.map((s) => s.id);

const STYLE_THEME_COLORS = {
  classic: { light: "#F8FAFC", dark: "#050507" },
  daybreak: { light: "#F2F3F7", dark: "#000000" },
  atelier: { light: "#F6F2EB", dark: "#151210" },
  sage: { light: "#F3F5F2", dark: "#0F1412" },
  slate: { light: "#F5F6FA", dark: "#101218" },
};

export const useUserPreferences = () => {
  const context = useContext(UserPreferencesContext);
  if (!context) {
    throw new Error(
      "useUserPreferences must be used within UserPreferencesProvider",
    );
  }
  return context;
};

export const UserPreferencesProvider = ({ children }) => {
  const { currentUser, isAuthenticated, getUserData, saveUserData } =
    useSupabaseAuth();

  // App visual style (Classic preserves original Bento design intact)
  const [appStyle, setAppStyleState] = useState(() => {
    const saved = localStorage.getItem("appStyle");
    return VALID_APP_STYLES.includes(saved) ? saved : "classic";
  });

  const setAppStyle = useCallback((nextStyle) => {
    if (VALID_APP_STYLES.includes(nextStyle)) {
      setAppStyleState(nextStyle);
    }
  }, []);

  // Theme State (app-wide)
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem("theme") || "system";
  });

  // Helper to get active theme (light or dark)
  const getActiveTheme = useCallback((baseTheme) => {
    if (baseTheme === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    return baseTheme;
  }, []);

  const [activeTheme, setActiveTheme] = useState(() => getActiveTheme(theme));

  // UI Preferences
  const [hideSalary, setHideSalary] = useState(() => {
    const saved = localStorage.getItem("hideSalary");
    return saved === "true";
  });

  const [use12Hour, setUse12Hour] = useState(() => {
    const saved = localStorage.getItem("use12HourFormat");
    return saved !== "false";
  });

  const [detailedView, setDetailedView] = useState(() => {
    const saved = localStorage.getItem("detailedView");
    return saved === "true";
  });

  // Employee Data
  // Work fields start from the per-user local copy; defaults only apply when
  // nothing is stored locally (the cloud value is merged in on load).
  const [employee, setEmployee] = useState(() => ({
    name: "",
    salary: 0,
    ...DEFAULT_WORK_FIELDS,
    ...resolveWorkFields({
      cloudProfile: null,
      local: currentUser?.id ? loadLocalWorkFields(currentUser.id) : null,
    }).fields,
  }));

  // Leave Settings
  const [leaveSettings, setLeaveSettings] = useState(DEFAULT_LEAVE_SETTINGS);

  // Reminder Settings
  const [reminderSettings, setReminderSettings] = useState({
    enabled: false,
    startTime: "09:00",
    reminderCount: 3,
    intervalMinutes: 15,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });

  const isInitialSyncCompleted = useRef(false);
  const isPullingPreferencesRef = useRef(false);
  const employeeRef = useRef(employee);
  const leaveSettingsRef = useRef(leaveSettings);
  const reminderSettingsRef = useRef(reminderSettings);
  employeeRef.current = employee;
  leaveSettingsRef.current = leaveSettings;
  reminderSettingsRef.current = reminderSettings;

  // Load user preferences
  const loadUserPreferences = useCallback(async () => {
    if (!currentUser || !isAuthenticated) return;

    try {
      // Load from local storage immediately
      const salaryKey = `salary_${currentUser.id}`;
      const leaveSettingsKey = `leaveSettings_${currentUser.id}`;
      const reminderSettingsKey = `reminderSettings_${currentUser.id}`;
      const leaveSettingsCacheKey = `leaveSettings_${currentUser.id}`;

      let localSalary =
        getSimpleEncryptedItem(salaryKey, currentUser.username) ?? 0;

      // Try cacheManager first for instant loading
      let localLeaveSettings = null;
      try {
        const cachedLeaveSettings = await cacheManager.getCachedData(
          leaveSettingsCacheKey,
          null,
        );
        if (cachedLeaveSettings) {
          localLeaveSettings = cachedLeaveSettings;
        }
      } catch (cacheError) {
        console.warn(
          "CacheManager failed for leaveSettings, falling back to localStorage:",
          cacheError,
        );
      }

      // Fallback to encrypted localStorage if cacheManager fails or returns empty
      if (!localLeaveSettings) {
        localLeaveSettings = getSimpleEncryptedItem(
          leaveSettingsKey,
          currentUser.username,
        ) ?? DEFAULT_LEAVE_SETTINGS;
      }

      const initialName =
        [localStorage.getItem("userDisplayName"), currentUser.fullName].find(
          (n) => isRealName(n, currentUser.username),
        ) ?? "";

      setEmployee((prev) => ({
        ...prev,
        ...resolveWorkFields({
          cloudProfile: null,
          local: loadLocalWorkFields(currentUser.id),
        }).fields,
        name: initialName,
        salary: localSalary ?? 0,
      }));
      setLeaveSettings(normalizeLeaveSettings(localLeaveSettings));

      let localReminderSettings = null;
      try {
        const cachedReminderSettings = await cacheManager.getCachedData(
          "reminderSettings",
          null,
        );
        if (cachedReminderSettings)
          localReminderSettings = cachedReminderSettings;
      } catch (e) {
        console.warn("CacheManager failed for reminderSettings", e);
      }
      if (!localReminderSettings) {
        localReminderSettings = getSimpleEncryptedItem(
          reminderSettingsKey,
          currentUser.username,
        ) ?? {
          enabled: false,
          startTime: "09:00",
          reminderCount: 3,
          intervalMinutes: 15,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        };
      }
      setReminderSettings(localReminderSettings);

      // Defer Supabase sync
      setTimeout(async () => {
        if (navigator.onLine && currentUser && !currentUser.isLocalOnly) {
          try {
            // allSettled: a failing/slow leave or reminder fetch must not skip
            // the profile branch (display-name and work-field self-heal).
            const [profileRes, leaveRes, reminderRes] =
              await Promise.allSettled([
                supabaseData.getUserProfile(currentUser.id).catch((err) => {
                  if (
                    err.message?.includes("Unauthorized") ||
                    err.message?.includes("401")
                  ) {
                    console.warn(
                      "Session expired during profile fetch in UserPreferencesContext",
                    );
                    return null;
                  }
                  throw err;
                }),
                supabaseData.getLeaveSettings(currentUser.id).catch((err) => {
                  if (
                    err.message?.includes("Unauthorized") ||
                    err.message?.includes("401")
                  ) {
                    console.warn(
                      "Session expired during leave settings fetch in UserPreferencesContext",
                    );
                    return null;
                  }
                  throw err;
                }),
                supabaseData
                  .getReminderPreferences(currentUser.id)
                  .catch((err) => {
                    if (
                      err.message?.includes("Unauthorized") ||
                      err.message?.includes("401")
                    ) {
                      console.warn(
                        "Session expired during reminder settings fetch in UserPreferencesContext",
                      );
                      return null;
                    }
                    throw err;
                  }),
              ]);

            const profileData =
              profileRes.status === "fulfilled" ? profileRes.value : null;
            if (profileRes.status === "rejected") {
              console.warn(
                "Profile fetch failed; display name and work fields not synced:",
                profileRes.reason?.message || profileRes.reason,
              );
            }

            if (profileData) {
              // Check if user recently changed name locally (within last 5 seconds)
              const lastNameChange = localStorage.getItem(
                "userDisplayNameTimestamp",
              );
              const recentlyChanged =
                lastNameChange && Date.now() - parseInt(lastNameChange) < 5000;

              const localName = localStorage.getItem("userDisplayName");
              const resolved = resolveDisplayName({
                cloudName: profileData.full_name,
                localName,
                username: currentUser.username,
                localPending:
                  localStorage.getItem("displayNameCloudPending") === "true",
              });

              if (resolved.name) {
                localStorage.setItem("userDisplayName", resolved.name);
              }
              if (resolved.pushToCloud) {
                // Self-heal: cloud name is empty/username/stale, local is real.
                supabaseData
                  .saveUserProfile(currentUser.id, {
                    full_name: resolved.name,
                    username: currentUser.username,
                  })
                  .then((saved) => {
                    if (saved) localStorage.removeItem("displayNameCloudPending");
                    else
                      console.warn(
                        "Display name self-heal not confirmed by Supabase (null result); will retry on next load",
                      );
                  })
                  .catch((err) =>
                    console.warn("Display name self-heal failed:", err?.message),
                  );
              } else if (resolved.name) {
                localStorage.removeItem("displayNameCloudPending");
              }

              // Work fields: non-null cloud value wins unless the local copy is
              // pending (changed here, not yet confirmed in the cloud). A null
              // cloud value never overwrites a local value.
              const localWork = loadLocalWorkFields(currentUser.id);
              const workPending = isWorkFieldsPending(currentUser.id);
              const workResolved = resolveWorkFields({
                cloudProfile: profileData,
                local: localWork,
                localPending: workPending,
              });
              // Persist whenever any field came from the cloud or the local
              // copy; only an all-defaults result is not stored as user data.
              if (hasRealWorkFields(workResolved)) {
                saveLocalWorkFields(currentUser.id, workResolved.fields);
              }
              if (workResolved.pushToCloud) {
                // Self-heal: write the local values (pending, or cloud was null).
                supabaseData
                  .saveUserProfile(
                    currentUser.id,
                    toCloudWorkFields(workResolved.fields),
                  )
                  .then((saved) => {
                    if (isProfileSaveConfirmed(saved)) {
                      setWorkFieldsPending(currentUser.id, false);
                    } else {
                      console.warn(
                        "Work fields self-heal not fully confirmed by Supabase; will retry on next load",
                        saved?._droppedColumns,
                      );
                    }
                  })
                  .catch((err) =>
                    console.warn("Work fields self-heal failed:", err?.message),
                  );
              } else {
                setWorkFieldsPending(currentUser.id, false);
              }

              setEmployee((prev) => ({
                ...prev,
                // Don't overwrite local name if user just changed it
                name: recentlyChanged
                  ? prev.name
                  : (resolved.name || (isRealName(prev.name, currentUser.username) ? prev.name : "")),
                ...workResolved.fields,
              }));
            }

            // Failed leave/reminder fetches: keep local data (never treat a
            // failure as "no row", which would initialize the cloud rows).
            const failedFetch = [leaveRes, reminderRes].find(
              (r) => r.status === "rejected",
            );
            if (failedFetch) throw failedFetch.reason;
            const leaveSettingsData = leaveRes.value;
            const reminderData = reminderRes.value;

            if (leaveSettingsData) {
              const normalizedCloudLeaveSettings =
                normalizeLeaveSettings(leaveSettingsData);
              const localUpdatedAt = getTimestampMs(
                localStorage.getItem(getLeaveSettingsUpdatedAtKey(currentUser.id)),
              );
              const cloudUpdatedAt = getTimestampMs(leaveSettingsData.updated_at);
              const localIsNewer =
                localUpdatedAt > 0 && cloudUpdatedAt > 0 && localUpdatedAt > cloudUpdatedAt + 1000;

              if (localIsNewer) {
                const normalizedLocal =
                  normalizeLeaveSettings(localLeaveSettings);

                try {
                  await supabaseData.saveLeaveSettings(currentUser.id, {
                    annual_vacation: normalizedLocal.annualVacation,
                    sick_days: normalizedLocal.sickDays,
                    personal_days: normalizedLocal.personalDays,
                    used_vacation_days: normalizedLocal.usedVacationDays,
                    used_sick_days: normalizedLocal.usedSickDays,
                    used_personal_days: normalizedLocal.usedPersonalDays,
                  });
                } catch (saveError) {
                  console.error(
                    "Failed to push newer local leave settings to Supabase:",
                    saveError,
                  );
                }
              } else {
                setLeaveSettings(normalizedCloudLeaveSettings);
                setSimpleEncryptedItem(
                  leaveSettingsKey,
                  normalizedCloudLeaveSettings,
                  currentUser.username,
                );
                localStorage.setItem(
                  getLeaveSettingsUpdatedAtKey(currentUser.id),
                  String(cloudUpdatedAt || Date.now()),
                );
                cacheManager.setCachedData(
                  leaveSettingsCacheKey,
                  normalizedCloudLeaveSettings,
                );
              }
            } else {
              // If no settings exist on Supabase, initialize the DB record with local/default data
              const leaveSettingsKey = `leaveSettings_${currentUser.id}`;
              const currentLocal = getSimpleEncryptedItem(
                leaveSettingsKey,
                currentUser.username,
              ) ?? DEFAULT_LEAVE_SETTINGS;
              const normalizedLocal = normalizeLeaveSettings(currentLocal);

              try {
                await supabaseData.saveLeaveSettings(currentUser.id, {
                  annual_vacation: normalizedLocal.annualVacation,
                  sick_days: normalizedLocal.sickDays,
                  personal_days: normalizedLocal.personalDays,
                  used_vacation_days: normalizedLocal.usedVacationDays,
                  used_sick_days: normalizedLocal.usedSickDays,
                  used_personal_days: normalizedLocal.usedPersonalDays,
                });
                cacheManager.setCachedData(
                  leaveSettingsCacheKey,
                  normalizedLocal,
                );
              } catch (saveError) {
                console.error(
                  "Failed to initialize leave settings on Supabase:",
                  saveError,
                );
              }
            }

            if (reminderData) {
              setReminderSettings({
                enabled: reminderData.enabled ?? false,
                startTime: normalizeReminderTime(reminderData.start_time),
                reminderCount: reminderData.reminder_count ?? 3,
                intervalMinutes: reminderData.interval_minutes ?? 15,
                timezone:
                  reminderData.timezone ??
                  (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
              });
            } else {
              const rKey = `reminderSettings_${currentUser.id}`;
              const currentLocalR = getSimpleEncryptedItem(
                rKey,
                currentUser.username,
              ) ?? {
                enabled: false,
                startTime: "09:00",
                reminderCount: 3,
                intervalMinutes: 15,
                timezone:
                  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
              };
              try {
                await supabaseData.saveReminderPreferences(currentUser.id, {
                  enabled: currentLocalR.enabled,
                  start_time: normalizeReminderTime(currentLocalR.startTime),
                  reminder_count: currentLocalR.reminderCount,
                  interval_minutes: currentLocalR.intervalMinutes,
                  timezone: currentLocalR.timezone,
                });
              } catch (saveError) {
                console.error(
                  "Failed to initialize reminder settings on Supabase:",
                  saveError,
                );
              }
            }
          } catch (onlineError) {
            console.error(
              "Failed to fetch user preferences from Supabase, staying with local data",
              onlineError,
            );
          } finally {
            isInitialSyncCompleted.current = true;
          }
        } else {
          console.warn(
            "Cloud preference sync skipped (offline or local-only user)",
          );
          isInitialSyncCompleted.current = true;
        }
      }, 300);
    } catch (error) {
      console.error("loadUserPreferences critical error:", error);
      isInitialSyncCompleted.current = true;
    }
  }, [currentUser, isAuthenticated]);

  // Save employee data
  useEffect(() => {
    if (!currentUser || !isInitialSyncCompleted.current || isPullingPreferencesRef.current) return;

    // Local-only: salary is stored encrypted on this device. Profile work
    // fields (incl. break start time) are NEVER written to Supabase from here;
    // that only happens from Settings, the pending self-heal on load, and
    // the explicit "Sync to Cloud" push.
    const salaryKey = `salary_${currentUser.id}`;
    setSimpleEncryptedItem(salaryKey, employee.salary, currentUser.username);
    multiTabSync.notifyDataChange("employee", employee, currentUser.username);
  }, [employee, currentUser]);

  // Save leave settings
  useEffect(() => {
    if (!currentUser || !isInitialSyncCompleted.current || isPullingPreferencesRef.current) return;

    const saveLeaveSettingsData = async () => {
      const normalizedLeaveSettings = normalizeLeaveSettings(leaveSettings);

      // Always save to localStorage immediately to keep local cache sync'd
      const leaveSettingsKey = `leaveSettings_${currentUser.id}`;
      setSimpleEncryptedItem(
        leaveSettingsKey,
        normalizedLeaveSettings,
        currentUser.username,
      );
      localStorage.setItem(
        getLeaveSettingsUpdatedAtKey(currentUser.id),
        String(Date.now()),
      );

      // Also save to cacheManager for offline access
      try {
        cacheManager.setCachedData(
          `leaveSettings_${currentUser.id}`,
          normalizedLeaveSettings,
        );
      } catch (cacheError) {
        console.warn(
          "Failed to save leaveSettings to cacheManager:",
          cacheError,
        );
      }

      try {
        await supabaseData.saveLeaveSettings(currentUser.id, {
          annual_vacation: normalizedLeaveSettings.annualVacation,
          sick_days: normalizedLeaveSettings.sickDays,
          personal_days: normalizedLeaveSettings.personalDays,
          used_vacation_days: normalizedLeaveSettings.usedVacationDays,
          used_sick_days: normalizedLeaveSettings.usedSickDays,
          used_personal_days: normalizedLeaveSettings.usedPersonalDays,
        });
      } catch (error) {
        console.error("Failed to save leave settings:", error);
      }
    };

    saveLeaveSettingsData();
    multiTabSync.notifyDataChange(
      "leaveSettings",
      leaveSettings,
      currentUser.username,
    );
  }, [leaveSettings, currentUser]);

  // Save reminder settings
  useEffect(() => {
    if (!currentUser || !isInitialSyncCompleted.current || isPullingPreferencesRef.current) return;

    const saveReminderSettingsData = async () => {
      const timezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      // Ensure timezone is valid and up to date
      const settingsToSave = {
        ...reminderSettings,
        timezone: reminderSettings.timezone || timezone,
      };

      const remKey = `reminderSettings_${currentUser.id}`;
      setSimpleEncryptedItem(remKey, settingsToSave, currentUser.username);

      try {
        cacheManager.setCachedData("reminderSettings", settingsToSave);
      } catch (cacheError) {
        console.warn(
          "Failed to save reminderSettings to cacheManager:",
          cacheError,
        );
      }

      try {
        await supabaseData.saveReminderPreferences(currentUser.id, {
          enabled: settingsToSave.enabled,
          start_time: normalizeReminderTime(settingsToSave.startTime),
          reminder_count: settingsToSave.reminderCount,
          interval_minutes: settingsToSave.intervalMinutes,
          timezone: settingsToSave.timezone,
        });
      } catch (error) {
        console.error("Failed to save reminder settings:", error);
      }
    };

    saveReminderSettingsData();
    multiTabSync.notifyDataChange(
      "reminderSettings",
      reminderSettings,
      currentUser.username,
    );
  }, [reminderSettings, currentUser]);

  // Update theme-color meta tag for PWA and iOS status bar (replace node so iOS WebKit picks up live changes)
  const updateThemeColorMeta = useCallback((currentActiveTheme, currentStyle = "classic") => {
    const palette = STYLE_THEME_COLORS[currentStyle] || STYLE_THEME_COLORS.classic;
    const color = currentActiveTheme === "dark" ? palette.dark : palette.light;

    const existingMetas = document.querySelectorAll('meta[name="theme-color"]');
    existingMetas.forEach((node) => node.remove());

    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = color;
    document.head.appendChild(meta);

    document.documentElement.style.backgroundColor = color;
    document.documentElement.style.colorScheme = currentActiveTheme;
    if (document.body) {
      document.body.style.backgroundColor = color;
    }
  }, []);

  // Persist UI preferences and handle theme & style changes
  useEffect(() => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("appStyle", appStyle);
    document.documentElement.setAttribute("data-style", appStyle);
    if (appStyle !== "classic") {
      document.documentElement.setAttribute("data-redesign", "on");
    } else {
      document.documentElement.removeAttribute("data-redesign");
    }

    const handleThemeChange = () => {
      const newActiveTheme = getActiveTheme(theme);
      setActiveTheme(newActiveTheme);
      document.documentElement.setAttribute("data-theme", newActiveTheme);
      updateThemeColorMeta(newActiveTheme, appStyle);
    };

    handleThemeChange();

    if (theme === "system") {
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      mediaQuery.addEventListener("change", handleThemeChange);
      return () => mediaQuery.removeEventListener("change", handleThemeChange);
    }
  }, [theme, appStyle, getActiveTheme, updateThemeColorMeta]);

  useEffect(() => {
    localStorage.setItem("hideSalary", hideSalary);
  }, [hideSalary]);

  useEffect(() => {
    localStorage.setItem("use12HourFormat", use12Hour);
  }, [use12Hour]);

  useEffect(() => {
    localStorage.setItem("detailedView", detailedView);
  }, [detailedView]);

  // Load preferences when user changes
  useEffect(() => {
    if (currentUser && isAuthenticated) {
      loadUserPreferences();
    } else {
      // Reset to defaults
      setEmployee({
        name: "",
        salary: 0,
        employeeType: "full-time",
        dailyHours: 9,
        monthlyHours: 187,
        workDaysPerWeek: 5,
        breakStartTime: DEFAULT_WORK_FIELDS.breakStartTime,
      });
      setLeaveSettings(DEFAULT_LEAVE_SETTINGS);
      isInitialSyncCompleted.current = false;
    }
  }, [currentUser, isAuthenticated, loadUserPreferences]);

  const pushPreferencesToCloud = useCallback(async () => {
    if (!currentUser || currentUser.isLocalOnly || !navigator.onLine) {
      return { success: false, reason: "unavailable" };
    }
    const emp = employeeRef.current;
    const leave = normalizeLeaveSettings(leaveSettingsRef.current);
    const rem = reminderSettingsRef.current;

    // Keep the local copy current and pending until Supabase confirms it.
    saveLocalWorkFields(currentUser.id, emp);
    setWorkFieldsPending(currentUser.id, true);

    try {
      const [savedProfile] = await Promise.all([
        supabaseData.saveUserProfile(currentUser.id, {
          full_name: emp.name || undefined,
          ...toCloudWorkFields(emp),
        }),
        supabaseData.saveLeaveSettings(currentUser.id, {
          annual_vacation: leave.annualVacation,
          sick_days: leave.sickDays,
          personal_days: leave.personalDays,
          used_vacation_days: leave.usedVacationDays,
          used_sick_days: leave.usedSickDays,
          used_personal_days: leave.usedPersonalDays,
        }),
        supabaseData.saveReminderPreferences(currentUser.id, {
          enabled: rem.enabled,
          start_time: normalizeReminderTime(rem.startTime),
          reminder_count: rem.reminderCount,
          interval_minutes: rem.intervalMinutes,
          timezone: rem.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        }),
      ]);
      if (!isProfileSaveConfirmed(savedProfile)) {
        // null result or dropped columns: the work fields are not in the
        // cloud yet, so leave the pending flag set for the load self-heal.
        return {
          success: false,
          reason: savedProfile ? "dropped_columns" : "profile_not_confirmed",
          droppedColumns: savedProfile?._droppedColumns || [],
        };
      }
      setWorkFieldsPending(currentUser.id, false);
      return { success: true };
    } catch (error) {
      console.error("Failed to push preferences to cloud:", error);
      return { success: false, error };
    }
  }, [currentUser]);

  const pullPreferencesFromCloud = useCallback(async () => {
    if (!currentUser || currentUser.isLocalOnly || !navigator.onLine) {
      return { success: false, reason: "unavailable" };
    }

    isPullingPreferencesRef.current = true;
    try {
      const [profileData, leaveSettingsData, reminderData] = await Promise.all([
        supabaseData.getUserProfile(currentUser.id),
        supabaseData.getLeaveSettings(currentUser.id),
        supabaseData.getReminderPreferences(currentUser.id),
      ]);

      if (profileData) {
        // Same display-name rules as load: never adopt the login username.
        const resolvedName = resolveDisplayName({
          cloudName: profileData.full_name,
          localName: localStorage.getItem("userDisplayName"),
          username: currentUser.username,
          localPending:
            localStorage.getItem("displayNameCloudPending") === "true",
        });
        if (resolvedName.name) {
          localStorage.setItem("userDisplayName", resolvedName.name);
        }
        // Explicit pull: non-null cloud values win; null never overwrites local.
        const workPulled = resolveWorkFields({
          cloudProfile: profileData,
          local: employeeRef.current,
        }).fields;
        saveLocalWorkFields(currentUser.id, workPulled);
        setWorkFieldsPending(currentUser.id, false);
        setEmployee((prev) => ({
          ...prev,
          name:
            resolvedName.name ||
            (isRealName(prev.name, currentUser.username) ? prev.name : ""),
          ...workPulled,
        }));
      }

      if (leaveSettingsData) {
        const normalizedCloud = normalizeLeaveSettings(leaveSettingsData);
        const leaveKey = `leaveSettings_${currentUser.id}`;
        setLeaveSettings(normalizedCloud);
        setSimpleEncryptedItem(leaveKey, normalizedCloud, currentUser.username);
        localStorage.setItem(
          getLeaveSettingsUpdatedAtKey(currentUser.id),
          String(getTimestampMs(leaveSettingsData.updated_at) || Date.now()),
        );
        try {
          cacheManager.setCachedData(leaveKey, normalizedCloud);
        } catch (_) { /* ignore */ }
      }

      if (reminderData) {
        const pulledReminder = {
          enabled: reminderData.enabled ?? false,
          startTime: normalizeReminderTime(reminderData.start_time),
          reminderCount: reminderData.reminder_count ?? 3,
          intervalMinutes: reminderData.interval_minutes ?? 15,
          timezone: reminderData.timezone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
        };
        setReminderSettings(pulledReminder);
        setSimpleEncryptedItem(`reminderSettings_${currentUser.id}`, pulledReminder, currentUser.username);
        try {
          cacheManager.setCachedData("reminderSettings", pulledReminder);
        } catch (_) { /* ignore */ }
      }

      return { success: true };
    } catch (error) {
      console.error("Failed to pull preferences from cloud:", error);
      return { success: false, error };
    } finally {
      setTimeout(() => {
        isPullingPreferencesRef.current = false;
      }, 0);
    }
  }, [currentUser]);

  const contextValue = {
    // Employee data
    employee,
    setEmployee,

    // Leave settings
    leaveSettings,
    setLeaveSettings,

    // Reminder settings
    reminderSettings,
    setReminderSettings,

    // UI preferences
    appStyle,
    setAppStyle,
    APP_STYLES,
    theme,
    setTheme,
    activeTheme,
    hideSalary,
    setHideSalary,
    use12Hour,
    setUse12Hour,
    detailedView,
    setDetailedView,

    // Data operations
    loadUserPreferences,
    pushPreferencesToCloud,
    pullPreferencesFromCloud,
  };

  return (
    <UserPreferencesContext.Provider value={contextValue}>
      {children}
    </UserPreferencesContext.Provider>
  );
};
