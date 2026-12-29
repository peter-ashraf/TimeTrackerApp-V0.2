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
import { getLocalDateString } from "../../utils/dateUtils";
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
  const [manualRefreshedAt, setManualRefreshedAt] = useState(null);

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

  // Hard viewport lock + iOS PWA rubber-band guard:
  // Header, BottomNav, Dashboard, and any contained screen NEVER scroll or nudge.
  // Only inner containers whose content actually overflows (e.g. Timesheet entries,
  // long Settings panels, modal bodies) scroll internally, stopped cleanly at their edges.
  useEffect(() => {
    const shouldLock = Boolean(isAuthenticated && !isAppLoading && !authLoading);
    const rootEl = document.documentElement;
    if (!shouldLock) {
      rootEl.classList.remove("tt-shell-locked");
      return undefined;
    }

    rootEl.classList.add("tt-shell-locked");
    window.scrollTo(0, 0);

    let lastX = 0;
    let lastY = 0;

    const resetDocScroll = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (document.documentElement.scrollTop !== 0) {
        document.documentElement.scrollTop = 0;
      }
      if (document.body.scrollTop !== 0) {
        document.body.scrollTop = 0;
      }
    };

    const findScrollable = (target, axis) => {
      let node = target instanceof Element ? target : target?.parentElement;
      while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node);
        if (axis === "y") {
          const ovY = style.overflowY;
          if (
            (ovY === "auto" || ovY === "scroll") &&
            node.scrollHeight > node.clientHeight + 1
          ) {
            return node;
          }
        } else {
          const ovX = style.overflowX;
          if (
            (ovX === "auto" || ovX === "scroll") &&
            node.scrollWidth > node.clientWidth + 1
          ) {
            return node;
          }
        }
        node = node.parentElement;
      }
      return null;
    };

    const onTouchStart = (e) => {
      if (e.touches.length !== 1) return;
      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;
    };

    const onTouchMove = (e) => {
      if (e.touches.length !== 1) return;
      const target = e.target;
      const curX = e.touches[0].clientX;
      const curY = e.touches[0].clientY;
      const dx = curX - lastX;
      const dy = curY - lastY;
      lastX = curX;
      lastY = curY;

      if (target instanceof Element && target.closest('input[type="range"]')) {
        return;
      }

      const isHorizontal = Math.abs(dx) > Math.abs(dy);

      if (isHorizontal) {
        const scrollerX = findScrollable(target, "x");
        if (!scrollerX) {
          e.preventDefault();
          return;
        }
        const atLeft = scrollerX.scrollLeft <= 0;
        const atRight =
          scrollerX.scrollLeft + scrollerX.clientWidth >= scrollerX.scrollWidth - 1;
        if ((dx > 0 && atLeft) || (dx < 0 && atRight)) {
          e.preventDefault();
        }
        return;
      }

      const scrollerY = findScrollable(target, "y");
      if (!scrollerY) {
        e.preventDefault();
        return;
      }

      const atTop = scrollerY.scrollTop <= 0;
      const atBottom =
        scrollerY.scrollTop + scrollerY.clientHeight >= scrollerY.scrollHeight - 1;
      if ((dy > 0 && atTop) || (dy < 0 && atBottom)) {
        e.preventDefault();
      }
    };

    const onFocusOut = () => {
      setTimeout(resetDocScroll, 60);
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("scroll", resetDocScroll, { passive: true });
    window.addEventListener("focusout", onFocusOut, { passive: true });
    window.visualViewport?.addEventListener("resize", resetDocScroll);

    return () => {
      rootEl.classList.remove("tt-shell-locked");
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("scroll", resetDocScroll);
      window.removeEventListener("focusout", onFocusOut);
      window.visualViewport?.removeEventListener("resize", resetDocScroll);
    };
  }, [isAuthenticated, isAppLoading, authLoading]);

  // Dynamic feathered scroll-edge flags on inner .tt-scroll-area containers:
  // Keeps top item 100% crisp at rest (scrollTop <= 2) and softly feathers top/bottom
  // edges only when content actually extends past that edge.
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const shell = containerRef.current;
    if (!shell) return undefined;

    const updateEl = (el) => {
      if (!el) return;
      const hasOverflow = el.scrollHeight > el.clientHeight + 2;
      const fadeTop = hasOverflow && el.scrollTop > 2;
      const fadeBottom = hasOverflow && el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      if (fadeTop) el.setAttribute("data-fade-top", "on");
      else el.removeAttribute("data-fade-top");
      if (fadeBottom) el.setAttribute("data-fade-bottom", "on");
      else el.removeAttribute("data-fade-bottom");
    };

    const syncAll = () => {
      shell.querySelectorAll(".tt-scroll-area").forEach(updateEl);
    };

    const onScrollCapture = (e) => {
      const target = e.target;
      if (target instanceof Element && target.classList.contains("tt-scroll-area")) {
        updateEl(target);
      }
    };

    let rafId = requestAnimationFrame(syncAll);
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(syncAll);
    });
    mo.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });

    shell.addEventListener("scroll", onScrollCapture, { capture: true, passive: true });
    window.addEventListener("resize", syncAll, { passive: true });

    return () => {
      cancelAnimationFrame(rafId);
      mo.disconnect();
      shell.removeEventListener("scroll", onScrollCapture, { capture: true });
      window.removeEventListener("resize", syncAll);
    };
  }, [currentView, appStyle, isAuthenticated, isAppLoading]);

  const handleViewChange = useCallback((newView) => {
    if (!newView || newView === prevViewRef.current) return;
    const prevIdx = VIEW_ORDER[prevViewRef.current] ?? 0;
    const nextIdx = VIEW_ORDER[newView] ?? 0;
    setNavDir(nextIdx >= prevIdx ? "fwd" : "back");
    prevViewRef.current = newView;
    setCurrentView(newView);
    setIsHeaderCollapsed(false);
    window.scrollTo(0, 0);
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
      const refreshedIso = new Date().toISOString();
      setLastRefreshed(refreshedIso);
      setManualRefreshedAt(refreshedIso);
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
      const today = getLocalDateString();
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

                <RefreshIndicator lastRefreshed={manualRefreshedAt} />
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
