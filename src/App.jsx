import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  Suspense,
} from "react";

import { Routes, Route, Navigate } from "react-router-dom";

import { useTimeTracker } from "./context/TimeTrackerContext";
import { useUserPreferences } from "./context/UserPreferencesContext";
import RedesignApp from "./components/redesign/RedesignApp";

import { useSupabaseAuth } from "./context/SupabaseAuthContext";

import { useTimeEntry } from "./context/TimeEntryContext";

import { backgroundSync } from "./utils/backgroundSync";
import { notificationManager } from "./utils/notificationManager";
import { getLocalDateString } from "./utils/dateUtils";
import Header from "./components/Header";

import AppLoading from "./components/AppLoading";

import RefreshIndicator from "./components/RefreshIndicator";

import ConfirmModal from "./components/ConfirmModal";


import ConflictResolutionModal from "./components/ConflictResolutionModal";

import AppUpdatePrompt from "./components/AppUpdatePrompt";
import BottomNav from "./components/BottomNav";
import { GlassOrb, GlassStage } from "@pavlonekrasov/liquid-glass-web";
import { useGlassPrefs } from "./utils/glassPrefs";
import { LGW_CHROME_PORTAL_ID, LiquidGlassStage } from "./hooks/useLiquidStage";

import "./styles/app-transitions.css";

import "./styles/fixed-header.css";

import "./styles/manual-time-actions.css";

// Lazy load major view components

const Dashboard = React.lazy(() => import("./components/Dashboard"));

import DashboardSkeleton from "./components/DashboardSkeleton";

const Timesheet = React.lazy(() => import("./components/Timesheet"));

const Settings = React.lazy(() => import("./components/Settings"));

const LoginScreen = React.lazy(() => import("./components/LoginScreen"));

const PasswordResetPage = React.lazy(
  () => import("./components/PasswordResetPage"),
);

function ClassicApp() {
  const [currentView, setCurrentView] = useState("dashboard");

  const [isSwiping, setIsSwiping] = useState(false);

  const [swipeOffset, setSwipeOffset] = useState(0);

  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);

  const [swipeDirection, setSwipeDirection] = useState(null);

  const [isTransitioning, setIsTransitioning] = useState(false);

  const [showScrollTop, setShowScrollTop] = useState(false);

  const [isHidingScrollTop, setIsHidingScrollTop] = useState(false);

  const swipeTimeoutRef = useRef(null);

  const {
    lastSaved,
    lastRefreshed,
    entries,
    theme,
    activeTheme,
    setLastRefreshed,
    setRefreshing,
    isSaving,
    saveStatus,
    syncToCloud,
    syncFromCloud,
    showAlert,
  } = useTimeTracker();

  const { enabled: glassEnabled } = useGlassPrefs();
  const isDarkTheme = activeTheme !== "light";

  const {
    currentUser,
    isAuthenticated,
    isAppLoading,
    isLoading: authLoading,
  } = useSupabaseAuth();

  const {
    loadTimeEntriesData,
    pendingConflicts,
    conflictResolver,
    isConflictModalOpen,
    closeConflictModal,
    syncDirection,
  } = useTimeEntry();

  const [refreshing, setRefreshingState] = useState(false);

  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const [pendingAction, setPendingAction] = useState(null);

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

  // Apply fixed header styles directly to document

  useEffect(() => {
    const style = document.createElement("style");

    style.textContent = `

      #header {

        position: fixed !important;

        top: 0 !important;

        left: 0 !important;

        right: 0 !important;

        z-index: 9999 !important;

        background: var(--color-surface) !important;

        border-bottom: 1px solid var(--color-border) !important;

        width: 100% !important;

      }

    `;

    document.head.appendChild(style);

    return () => {
      document.head.removeChild(style);
    };
  }, []);

  // Scroll to top button functionality

  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY;

      if (scrollY > 90) {
        if (!showScrollTop && !isHidingScrollTop) {
          setShowScrollTop(true);

          setIsHidingScrollTop(false);
        }
      } else {
        if (showScrollTop && !isHidingScrollTop) {
          setIsHidingScrollTop(true);

          setTimeout(() => {
            setShowScrollTop(false);

            setIsHidingScrollTop(false);
          }, 300); // Match fade-out duration
        }
      }
    };

    window.addEventListener("scroll", handleScroll);

    return () => window.removeEventListener("scroll", handleScroll);
  }, [showScrollTop, isHidingScrollTop]);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,

      behavior: "smooth",
    });
  };

  const startXRef = useRef(0);

  const startYRef = useRef(0);

  const lastScrollYRef = useRef(0);

  const views = ["dashboard", "timesheet", "settings"];

  const [showTest, setShowTest] = useState(false);

  // ✅ MOVE ALL CALLBACKS HERE - BEFORE ANY CONDITIONAL RETURNS

  const isMobile = useCallback(() => {
    return typeof window !== "undefined" && window.innerWidth <= 768;
  }, []);

  const handleViewChange = useCallback(
    (newView) => {
      if (newView === currentView || isTransitioning) return;

      setIsTransitioning(true);

      setTimeout(() => {
        setCurrentView(newView);

        setTimeout(() => {
          setIsTransitioning(false);
        }, 100);
      }, 50);
    },
    [currentView, isTransitioning],
  );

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

  const getNextView = useCallback(
    (direction) => {
      const currentIndex = views.indexOf(currentView);

      if (direction === "left") {
        return views[(currentIndex + 1) % views.length];
      }

      return views[(currentIndex - 1 + views.length) % views.length];
    },
    [currentView],
  );

  const handleNavClick = useCallback(
    (view, event) => {
      handleViewChange(view);

      if (event && event.currentTarget) {
        event.currentTarget.blur();
      }
    },
    [handleViewChange],
  );

  const handleTouchStart = useCallback(
    (e) => {
      if (!isMobile()) return;

      if (!e.touches || e.touches.length === 0) return;

      // Clear any existing timeout

      if (swipeTimeoutRef.current) {
        clearTimeout(swipeTimeoutRef.current);
      }

      startXRef.current = e.touches[0].clientX;

      startYRef.current = e.touches[0].clientY;

      setSwipeDirection(null);

      setSwipeOffset(0);

      setIsSwiping(false); // Reset swiping state
    },
    [isMobile],
  );

  const handleTouchMove = useCallback(
    (e) => {
      if (!isMobile()) return;

      if (!e.touches || e.touches.length === 0) return;

      const currentX = e.touches[0].clientX;

      const currentY = e.touches[0].clientY;

      const deltaX = currentX - startXRef.current;

      const deltaY = currentY - startYRef.current;

      const absDeltaX = Math.abs(deltaX);

      const absDeltaY = Math.abs(deltaY);

      const swipeThreshold = 15;

      if (swipeDirection === null) {
        if (absDeltaX > swipeThreshold || absDeltaY > swipeThreshold) {
          const target = e.target.closest(
            '.data-table, .table-container, table, [data-no-swipe], .modal-content, input, textarea, select, button, [contenteditable="true"], .form-group, .entry-form',
          );

          if (target && absDeltaX > absDeltaY) {
            setSwipeDirection("blocked");

            return;
          }

          if (absDeltaX > absDeltaY && absDeltaX > swipeThreshold) {
            setSwipeDirection("horizontal");

            setIsSwiping(true);

            // Don't preventDefault - let it scroll but track the swipe
          } else if (absDeltaY > swipeThreshold) {
            setSwipeDirection("vertical");
          }
        }
      }

      if (swipeDirection === "horizontal") {
        // Don't preventDefault - just track the swipe

        const clampedOffset = Math.max(-120, Math.min(120, deltaX));

        setSwipeOffset(clampedOffset);
      }
    },
    [swipeDirection, isMobile],
  );

  const handleTouchEnd = useCallback(() => {
    if (!isMobile()) return;

    if (swipeTimeoutRef.current) {
      clearTimeout(swipeTimeoutRef.current);
      swipeTimeoutRef.current = null;
    }

    if (swipeDirection === "horizontal" && Math.abs(swipeOffset) > 70) {
      const nextView = getNextView(swipeOffset < 0 ? "left" : "right");
      handleViewChange(nextView);
    }

    setIsSwiping(false);
    setSwipeOffset(0);
    setSwipeDirection(null);
  }, [getNextView, handleViewChange, isMobile, swipeDirection, swipeOffset]);

  useEffect(() => {
    const handleResize = () => {
      // IMPORTANT: Don't reset authentication during resize

      // Only reset UI-related state, not authentication state

      setIsSwiping(false);

      setSwipeOffset(0);

      setSwipeDirection(null);

      // Clear any existing timeout

      if (swipeTimeoutRef.current) {
        clearTimeout(swipeTimeoutRef.current);

        swipeTimeoutRef.current = null;
      }
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);

      // Clear timeout on cleanup

      if (swipeTimeoutRef.current) {
        clearTimeout(swipeTimeoutRef.current);
      }
    };
  }, []);

  // Validate time entries data integrity

  const validateTimeEntries = (entries) => {
    if (!Array.isArray(entries)) {
      return [];
    }

    return entries.filter((entry) => {
      // Check if entry has required fields

      if (!entry || typeof entry !== "object") {
        return false;
      }

      if (!entry.date || typeof entry.date !== "string") {
        return false;
      }

      // Validate date format

      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

      if (!dateRegex.test(entry.date)) {
        return false;
      }

      // Check for valid hours (can be null/undefined for unpaid days)

      if (entry.hours !== null && entry.hours !== undefined) {
        if (
          typeof entry.hours !== "number" ||
          entry.hours < 0 ||
          entry.hours > 24
        ) {
          return false;
        }
      }

      // Validate entry type if present - handle both lowercase and capitalized versions

      if (entry.type) {
        const validTypes = [
          "regular",
          "vacation",
          "sick",
          "unpaid",
          "holiday",
          "Regular",
          "Leave",
        ];

        if (!validTypes.includes(entry.type)) {
          return false;
        }
      }

      return true;
    });
  };

  // Merge entries function to prevent data loss during refresh

  const mergeEntries = (currentEntries, loadedEntries) => {
    const currentEntriesMap = new Map();

    currentEntries.forEach((entry) => {
      if (entry && entry.date) {
        currentEntriesMap.set(entry.date, entry);
      }
    });

    const loadedEntriesMap = new Map();

    loadedEntries.forEach((entry) => {
      if (entry && entry.date) {
        loadedEntriesMap.set(entry.date, entry);
      }
    });

    const mergedEntries = [];

    const allDates = new Set([
      ...currentEntriesMap.keys(),
      ...loadedEntriesMap.keys(),
    ]);

    allDates.forEach((date) => {
      const currentEntry = currentEntriesMap.get(date);

      const loadedEntry = loadedEntriesMap.get(date);

      if (currentEntry && loadedEntry) {
        const currentModified = new Date(currentEntry.lastModified || 0);

        const loadedModified = new Date(loadedEntry.lastModified || 0);

        if (currentModified >= loadedModified) {
          mergedEntries.push(currentEntry);
        } else {
          mergedEntries.push(loadedEntry);
        }
      } else if (currentEntry) {
        mergedEntries.push(currentEntry);
      } else if (loadedEntry) {
        mergedEntries.push(loadedEntry);
      }
    });

    mergedEntries.sort((a, b) => new Date(b.date) - new Date(a.date));

    return mergedEntries;
  };

  const refreshData = useCallback(async () => {
    if (!currentUser || !isAuthenticated) return;

    try {
      setRefreshing(true);

      try {
        await backgroundSync.forceSync();
      } catch (syncError) {
        console.warn("Background queue sync failed; continuing with entry sync:", syncError);
      }

      const result = await loadTimeEntriesData({
        forceConflictCheck: true,
        fetchTimeoutMs: 30000,
        waitForCurrentSyncMs: 10000,
      });

      if (result && !result.success) {
        throw new Error(result.message || "Refresh failed");
      }

      setLastRefreshed(new Date().toISOString());
      return {
        success: true,
        entriesCount: result?.mergedCount ?? entries.length,
        syncStatus: backgroundSync.getStatus(),
        isOnline: navigator.onLine,
        requiresResolution: !!result?.requiresResolution,
        message: result?.message || "Refresh completed.",
      };
    } catch (error) {
      console.error("Refresh data failed:", error);

      throw error;
    } finally {
      setRefreshing(false);
    }
  }, [
    currentUser,
    isAuthenticated,
    entries,
    setLastRefreshed,
    setRefreshing,
    loadTimeEntriesData,
  ]);

  // ✅ ALL EFFECTS ARE NOW AT TOP LEVEL

  useEffect(() => {
    // Initialize background sync

    const initTimer = setTimeout(() => {
      backgroundSync.init().catch((error) => {
        console.warn("Background sync initialization failed:", error);
      });
    }, 1000);

    return () => clearTimeout(initTimer);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", activeTheme || (theme === "light" ? "light" : "dark"));
  }, [activeTheme, theme]);

  useEffect(() => {
    const shouldNavigateToExport = localStorage.getItem("navigateToExport");

    if (shouldNavigateToExport === "true") {
      localStorage.removeItem("navigateToExport");

      setCurrentView("settings");

      setTimeout(() => {
        const exportBtn = document.querySelector("[data-export-btn]");

        if (exportBtn) exportBtn.click();
      }, 100);
    }
  }, [setCurrentView]);

  useEffect(() => {
    const shouldNavigateToAddPeriod = localStorage.getItem(
      "navigateToAddPeriod",
    );

    if (shouldNavigateToAddPeriod === "true") {
      localStorage.removeItem("navigateToAddPeriod");

      localStorage.setItem("shouldOpenAddPeriod", "true");

      setCurrentView("settings");
    }
  }, [setCurrentView]);

  useEffect(() => {
    let lastScrollY = window.scrollY;

    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const currentScrollY = window.scrollY;

          if (currentScrollY > lastScrollY && currentScrollY > 10) {
            setIsHeaderCollapsed(true);
          } else if (currentScrollY <= 30) {
            setIsHeaderCollapsed(false);
          }

          lastScrollY = currentScrollY;

          ticking = false;
        });

        ticking = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      const today = getLocalDateString();

      const todayEntry = entries.find((e) => e.date === today);

      if (
        todayEntry &&
        todayEntry.intervals &&
        todayEntry.intervals.length > 0
      ) {
        const lastInterval =
          todayEntry.intervals[todayEntry.intervals.length - 1];

        if (lastInterval.in && !lastInterval.out) {
          e.preventDefault();

          e.returnValue = "";

          return "";
        }
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [entries]);

  // ✅ NOW CONDITIONAL RENDERING IS SAFE - ALL HOOKS ARE ABOVE

  if (authLoading) {
    return <AppLoading />;
  }

  // Public routes that don't require authentication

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
            ) : (() => {
              const appScene = (
                <div
                  className={`app bento-theme ${isSwiping ? "swiping" : ""}`}
                  ref={containerRef}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  style={{
                    minHeight: "100dvh",
                    display: "flex",
                    flexDirection: "column",
                    position: "relative",
                  }}
                >
                  {glassEnabled && (
                    <div className="lg-ambient-bg" aria-hidden="true">
                      <div className="lg-ambient-orb lg-ambient-orb--cyan" />
                      <div className="lg-ambient-orb lg-ambient-orb--purple" />
                    </div>
                  )}

                  {!glassEnabled && (
                    <Header
                      currentView={currentView}
                      setCurrentView={setCurrentView}
                      isHeaderCollapsed={isHeaderCollapsed}
                      onRefresh={handleSyncFromCloud}
                      onSyncToCloud={handleSyncToCloud}
                      onSyncFromCloud={handleSyncFromCloud}
                      style={{
                        position: "fixed",
                        top: 0,
                        left: 0,
                        right: 0,
                        zIndex: 1000,
                        background: "var(--color-surface)",
                        borderBottom: "1px solid var(--color-border)",
                      }}
                    />
                  )}

                  <div
                    className="main-content"
                    data-scrollable
                    data-glisse-backdrop
                    data-lgw-scroll-container={glassEnabled ? "true" : undefined}
                    style={{
                      paddingTop: "64px",
                      paddingBottom: "calc(100px + env(safe-area-inset-bottom, 0px))",
                      flex: 1,
                      minWidth: 0,
                      maxWidth: "100%",
                      overflowY: "auto",
                      WebkitOverflowScrolling: "touch",
                      position: "relative",
                      zIndex: 1,
                    }}
                  >
                    <Suspense fallback={<DashboardSkeleton />}>
                      <div
                        className={`view-container dashboard-container ${currentView === "dashboard" ? "active" : ""}`}
                        data-scrollable
                      >
                        <Dashboard />
                      </div>
                    </Suspense>

                    <Suspense fallback={<div>Loading timesheet...</div>}>
                      <div
                        className={`view-container timesheet-container ${currentView === "timesheet" ? "active" : ""}`}
                        data-scrollable
                        style={{ overflowX: 'visible', overflowY: 'visible' }}
                      >
                        <Timesheet setCurrentView={setCurrentView} />
                      </div>
                    </Suspense>

                    <Suspense fallback={<div>Loading settings...</div>}>
                      <div
                        className={`view-container settings-container ${currentView === "settings" ? "active" : ""}`}
                        data-scrollable
                      >
                        <Settings />
                      </div>
                    </Suspense>
                  </div>

                  {!glassEnabled && (
                    <BottomNav currentView={currentView} setCurrentView={setCurrentView} />
                  )}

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

                  {/* Scroll to Top Button (Solid mode) */}
                  {!glassEnabled && (showScrollTop || isHidingScrollTop) && (
                    <button
                      onClick={() => {
                        window.scrollTo({ top: 0, behavior: "smooth" });
                        setIsHidingScrollTop(true);
                        setTimeout(() => setIsHidingScrollTop(false), 300);
                      }}
                      style={{
                        position: "fixed",
                        bottom: "30px",
                        right: "30px",
                        width: "50px",
                        height: "50px",
                        borderRadius: "50%",
                        border: "none",
                        cursor: "pointer",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "20px",
                        boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)",
                        transition: "all 0.3s ease, opacity 0.3s ease",
                        zIndex: 1000,
                        opacity: isHidingScrollTop ? 0 : 0.5,
                        transform: isHidingScrollTop ? "translateY(20px)" : "translateY(0)",
                        animation: !isHidingScrollTop ? "fadeIn 0.3s ease-in" : "none",
                        pointerEvents: isHidingScrollTop ? "none" : "auto",
                      }}
                      onMouseEnter={(e) => {
                        if (!isHidingScrollTop) {
                          e.target.style.transform = "scale(1.1)";
                          e.target.style.boxShadow = "0 6px 16px rgba(0, 0, 0, 0.4)";
                          e.target.style.opacity = "0.8";
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!isHidingScrollTop) {
                          e.target.style.transform = "scale(1)";
                          e.target.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.3)";
                          e.target.style.opacity = "0.5";
                        }
                      }}
                      aria-label="Scroll to top"
                    >
                      ↑
                    </button>
                  )}
                </div>
              );

              if (!glassEnabled) return appScene;

              return (
                <LiquidGlassStage activeTheme={activeTheme || "dark"} currentView={currentView}>
                  {appScene}
                  <GlassStage.Chrome>
                    <Header
                      currentView={currentView}
                      setCurrentView={setCurrentView}
                      isHeaderCollapsed={isHeaderCollapsed}
                      onRefresh={handleSyncFromCloud}
                      onSyncToCloud={handleSyncToCloud}
                      onSyncFromCloud={handleSyncFromCloud}
                    />
                    <BottomNav currentView={currentView} setCurrentView={setCurrentView} />
                    {(showScrollTop || isHidingScrollTop) && (
                      <div
                        className="lg-scroll-top-wrap"
                        style={{
                          opacity: isHidingScrollTop ? 0 : 1,
                          transform: isHidingScrollTop ? "translateY(16px)" : "translateY(0)",
                          pointerEvents: isHidingScrollTop ? "none" : "auto",
                        }}
                      >
                        <GlassOrb
                          size="sm"
                          onClick={() => {
                            window.scrollTo({ top: 0, behavior: "smooth" });
                            setIsHidingScrollTop(true);
                            setTimeout(() => setIsHidingScrollTop(false), 300);
                          }}
                          aria-label="Scroll to top"
                          optics={{ tintColor: isDarkTheme ? "#00f0ff" : "#0891b2", bodyOpacity: 0.25 }}
                        >
                          <i className="fa-solid fa-arrow-up" aria-hidden="true" />
                        </GlassOrb>
                      </div>
                    )}
                    <div id={LGW_CHROME_PORTAL_ID} style={{ pointerEvents: "none" }} />
                  </GlassStage.Chrome>
                </LiquidGlassStage>
              );
            })()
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

function App() {
  const { appStyle } = useUserPreferences();
  if (appStyle && appStyle !== "classic") {
    return <RedesignApp />;
  }
  return <ClassicApp />;
}

export default App;
