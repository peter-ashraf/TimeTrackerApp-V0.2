import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  Suspense,
} from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useTimeTracker } from "../../context/TimeTrackerContext";
import { useSupabaseAuth } from "../../context/SupabaseAuthContext";
import { useTimeEntry } from "../../context/TimeEntryContext";
import { backgroundSync } from "../../utils/backgroundSync";
import { notificationManager } from "../../utils/notificationManager";
import Header from "./RedesignHeader";
import AppLoading from "../AppLoading";
import RefreshIndicator from "../RefreshIndicator";
import ConflictResolutionModal from "../ConflictResolutionModal";
import AppUpdatePrompt from "../AppUpdatePrompt";
import BottomNav from "./RedesignBottomNav";
import DashboardSkeleton from "../DashboardSkeleton";
import "../../styles/app-transitions.css";
import "../../styles/fixed-header.css";
import "../../styles/manual-time-actions.css";

const Dashboard = React.lazy(() => import("./RedesignDashboard"));
const Timesheet = React.lazy(() => import("./RedesignTimesheet"));
const Settings = React.lazy(() => import("./RedesignSettings"));
const LoginScreen = React.lazy(() => import("../LoginScreen"));
const PasswordResetPage = React.lazy(() => import("../PasswordResetPage"));

const VIEW_ORDER = { dashboard: 0, timesheet: 1, settings: 2 };

function App() {
  const [currentView, setCurrentView] = useState("dashboard");
  const [navDir, setNavDir] = useState("fwd");
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);

  const {
    lastRefreshed,
    entries,
    theme,
    activeTheme,
    appStyle,
    setLastRefreshed,
    syncToCloud,
    syncFromCloud,
    showAlert,
  } = useTimeTracker();

  const {
    currentUser,
    isAuthenticated,
    isAppLoading,
    isLoading: authLoading,
  } = useSupabaseAuth();

  const {
    pendingConflicts,
    conflictResolver,
    isConflictModalOpen,
    closeConflictModal,
    syncDirection,
  } = useTimeEntry();

  const prevViewRef = useRef("dashboard");
  const containerRef = useRef(null);

  // Initialize service worker for notifications
  useEffect(() => {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.ready
        .then((registration) => {
          notificationManager.setRegistration(registration);
        })
        .catch((err) => {
          console.error("Service Worker ready check failed:", err);
        });
    }
  }, []);

  // Initialize background sync
  useEffect(() => {
    const initTimer = setTimeout(() => {
      backgroundSync.init().catch((error) => {
        console.warn("Background sync initialization failed:", error);
      });
    }, 1000);
    return () => clearTimeout(initTimer);
  }, []);

  // Keep html data-theme and data-style synchronized
  useEffect(() => {
    document.documentElement.setAttribute(
      "data-theme",
      activeTheme || (theme === "light" ? "light" : "dark"),
    );
    if (appStyle) {
      document.documentElement.setAttribute("data-style", appStyle);
    }
  }, [activeTheme, theme, appStyle]);

  const handleViewChange = useCallback((newView) => {
    if (!newView || newView === prevViewRef.current) return;
    const prevIdx = VIEW_ORDER[prevViewRef.current] ?? 0;
    const nextIdx = VIEW_ORDER[newView] ?? 0;
    setNavDir(nextIdx >= prevIdx ? "fwd" : "back");
    prevViewRef.current = newView;
    setCurrentView(newView);
    setIsHeaderCollapsed(false);
  }, []);

  const handleSyncFromCloud = useCallback(async () => {
    if (!currentUser || !isAuthenticated) return;
    try {
      const result = await Promise.race([
        syncFromCloud({ waitForCurrentSyncMs: 10000 }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Sync from cloud timed out")), 35000),
        ),
      ]);
      if (result?.requiresResolution) {
        return result;
      }
      if (!result?.success) {
        showAlert?.(result?.message || "Sync from cloud failed.", "error");
        return result;
      }
      setLastRefreshed(new Date().toISOString());
      showAlert?.(result.message || "Synced from cloud.", "success");
      return result;
    } catch (err) {
      console.warn("[Sync from Cloud] Timed out or failed:", err.message);
      showAlert?.(err.message || "Sync from cloud failed.", "error");
      return { success: false, message: err.message };
    }
  }, [currentUser, isAuthenticated, syncFromCloud, setLastRefreshed, showAlert]);

  const handleSyncToCloud = useCallback(async () => {
    if (!currentUser || !isAuthenticated) return;
    try {
      const result = await Promise.race([
        syncToCloud({ waitForCurrentSyncMs: 10000 }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Sync to cloud timed out")), 35000),
        ),
      ]);
      if (result?.requiresResolution) {
        return result;
      }
      if (!result?.success) {
        showAlert?.(result?.message || "Sync to cloud failed.", "error");
        return result;
      }
      showAlert?.(result.message || "Synced to cloud.", "success");
      return result;
    } catch (err) {
      console.warn("[Sync to Cloud] Timed out or failed:", err.message);
      showAlert?.(err.message || "Sync to cloud failed.", "error");
      return { success: false, message: err.message };
    }
  }, [currentUser, isAuthenticated, syncToCloud, showAlert]);

  useEffect(() => {
    const shouldNavigateToExport = localStorage.getItem("navigateToExport");
    if (shouldNavigateToExport === "true") {
      localStorage.removeItem("navigateToExport");
      handleViewChange("settings");
      setTimeout(() => {
        const exportBtn = document.querySelector("[data-export-btn]");
        if (exportBtn) exportBtn.click();
      }, 100);
    }
  }, [handleViewChange]);

  useEffect(() => {
    const shouldNavigateToAddPeriod = localStorage.getItem("navigateToAddPeriod");
    if (shouldNavigateToAddPeriod === "true") {
      localStorage.removeItem("navigateToAddPeriod");
      localStorage.setItem("shouldOpenAddPeriod", "true");
      handleViewChange("settings");
    }
  }, [handleViewChange]);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      const today = new Date().toISOString().split("T")[0];
      const todayEntry = entries.find((entry) => entry.date === today);
      if (todayEntry?.intervals?.length) {
        const lastInterval = todayEntry.intervals[todayEntry.intervals.length - 1];
        if (lastInterval.in && !lastInterval.out) {
          e.preventDefault();
          e.returnValue = "";
          return "";
        }
      }
      return undefined;
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [entries]);

  if (authLoading) {
    return <AppLoading />;
  }

  return (
    <Routes>
      <Route
        path="/reset-password"
        element={
          <Suspense fallback={<div>Loading reset page...</div>}>
            <PasswordResetPage />
          </Suspense>
        }
      />

      <Route
        path="/login"
        element={
          isAuthenticated ? (
            <Navigate to="/" replace />
          ) : (
            <Suspense fallback={<div>Loading login...</div>}>
              <LoginScreen />
            </Suspense>
          )
        }
      />

      <Route
        path="/"
        element={
          isAuthenticated ? (
            isAppLoading ? (
              <AppLoading />
            ) : (
              <div
                id="app-shell-root"
                className="app tt-app-shell"
                ref={containerRef}
              >
                <Header
                  currentView={currentView}
                  setCurrentView={handleViewChange}
                  isHeaderCollapsed={isHeaderCollapsed}
                  onRefresh={handleSyncFromCloud}
                  onSyncToCloud={handleSyncToCloud}
                  onSyncFromCloud={handleSyncFromCloud}
                />

                <main className="tt-app-stage" data-sync-dir={syncDirection || undefined}>
                  <div className="tt-screen-inner">
                    {currentView === "dashboard" && (
                      <div key="dashboard" className={`tt-view-slot ${navDir === "fwd" ? "view-enter-fwd" : "view-enter-back"}`}>
                        <Suspense fallback={<DashboardSkeleton />}>
                          <Dashboard />
                        </Suspense>
                      </div>
                    )}

                    {currentView === "timesheet" && (
                      <div key="timesheet" className={`tt-view-slot ${navDir === "fwd" ? "view-enter-fwd" : "view-enter-back"}`}>
                        <Suspense fallback={<DashboardSkeleton />}>
                          <Timesheet setCurrentView={handleViewChange} />
                        </Suspense>
                      </div>
                    )}

                    {currentView === "settings" && (
                      <div key="settings" className={`tt-view-slot ${navDir === "fwd" ? "view-enter-fwd" : "view-enter-back"}`}>
                        <Suspense fallback={<DashboardSkeleton />}>
                          <Settings />
                        </Suspense>
                      </div>
                    )}
                  </div>
                </main>

                <BottomNav currentView={currentView} setCurrentView={handleViewChange} />

                {isConflictModalOpen && (
                  <ConflictResolutionModal
                    conflicts={pendingConflicts}
                    syncDirection={syncDirection}
                    onResolve={(resolutions) => {
                      if (conflictResolver) {
                        conflictResolver(resolutions);
                      }
                    }}
                    onClose={closeConflictModal}
                  />
                )}

                <RefreshIndicator lastRefreshed={lastRefreshed} />
                <AppUpdatePrompt />
              </div>
            )
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />

      <Route
        path="*"
        element={
          isAuthenticated ? (
            <Navigate to="/" replace />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
    </Routes>
  );
}

export default App;
