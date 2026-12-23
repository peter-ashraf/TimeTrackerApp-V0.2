import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useTimeTracker } from '../../context/TimeTrackerContext';
import { usePayPeriod } from '../../context/PayPeriodContext';
import { parseIntervals } from '../../utils/timeEntrySyncPlanner';
import { getLocalDateString, getTodayShiftStatus } from '../../utils/dateUtils';
import { calculateHoursWorkedFromIntervals } from '../../hooks/useCalculations';
import hapticFeedback from '../../utils/hapticFeedback';
import ModalShell from '../ModalShell';
import ManualTimeModal from '../ManualTimeModal';
import AddBreakModal from '../AddBreakModal';
import AddDayModal from '../AddDayModal';
import EditEntryModal from '../EditEntryModal';
import ViewHoursModal from '../ViewHoursModal';
import VacationDetailsModal from '../VacationDetailsModal';
import LeaveCalculator from '../LeaveCalculator';
import OvertimeHistoryModal from '../OvertimeHistoryModal';

const toFiniteNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const timeStrToSeconds = (str) => {
  if (!str) return null;
  const parts = String(str).split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
  return parts[0] * 3600 + parts[1] * 60 + (Number.isFinite(parts[2]) ? parts[2] : 0);
};

const formatClock = (totalSeconds) => {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const formatTimeLabel = (timeStr, use12Hour) => {
  if (!timeStr) return '—';
  const parts = String(timeStr).split(':');
  const h = parseInt(parts[0], 10);
  const m = parts[1] || '00';
  if (Number.isNaN(h)) return '—';
  if (!use12Hour) return `${String(h).padStart(2, '0')}:${m}`;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${m} ${period}`;
};

function Dashboard() {
  const {
    employee,
    leaveSettings,
    entries,
    hideSalary,
    setHideSalary,
    use12Hour,
    appStyle,
    checkIn,
    checkOut,
    getCurrentPeriod,
    calculateOvertimeDetails,
    breakStartTime,
    dailyHours: contextDailyHours,
  } = useTimeTracker();

  const { periods, currentPeriodId } = usePayPeriod();

  const [showManualIn, setShowManualIn] = useState(false);
  const [showManualOut, setShowManualOut] = useState(false);
  const [showAddBreak, setShowAddBreak] = useState(false);
  const [showAddDay, setShowAddDay] = useState(false);
  const [showEditToday, setShowEditToday] = useState(false);
  const [showQuickLog, setShowQuickLog] = useState(false);
  const [showViewHours, setShowViewHours] = useState(false);
  const [showLeaveCalculator, setShowLeaveCalculator] = useState(false);
  const [calculatorDate, setCalculatorDate] = useState(null);
  const [vacationModalType, setVacationModalType] = useState(null);
  const [showOvertimeInHoursMinutes, setShowOvertimeInHoursMinutes] = useState(false);
  const [showOvertimeHistory, setShowOvertimeHistory] = useState(false);
  const [todayStr, setTodayStr] = useState(() => getLocalDateString());
  const [nowSec, setNowSec] = useState(() => {
    const d = new Date();
    return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  });

  const overtimeTimeoutRef = useRef(null);

  const currentPeriod = useMemo(() => getCurrentPeriod?.() || null, [getCurrentPeriod]);

  const dailyHours = toFiniteNumber(contextDailyHours ?? employee?.dailyHours, 9) || 9;
  const targetSecs = dailyHours * 3600;

  const todayEntry = useMemo(
    () => entries.find((e) => e.date === todayStr) || null,
    [entries, todayStr],
  );

  const {
    intervals: todayIntervals,
    isCheckedIn,
    isShiftCompleted: isShiftCompletedToday,
  } = useMemo(() => getTodayShiftStatus(todayEntry), [todayEntry]);

  // Keep todayStr reactive across midnight (including focus / visibilitychange / idle PWA)
  useEffect(() => {
    const syncClock = () => {
      const d = new Date();
      const nextToday = getLocalDateString(d);
      setTodayStr((prev) => (prev === nextToday ? prev : nextToday));
      if (isCheckedIn) {
        setNowSec(d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    syncClock();
    const id = window.setInterval(syncClock, isCheckedIn ? 1000 : 10000);
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', syncClock);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isCheckedIn]);

  // Real elapsed seconds = closed intervals + active open interval
  const elapsedSeconds = useMemo(() => {
    let total = 0;
    for (const interval of todayIntervals) {
      if (!interval?.in) continue;
      const inSec = timeStrToSeconds(interval.in);
      if (inSec === null) continue;
      if (interval.out) {
        const outSec = timeStrToSeconds(interval.out);
        if (outSec !== null && outSec > inSec) {
          total += outSec - inSec;
        }
      } else if (nowSec > inSec) {
        total += nowSec - inSec;
      }
    }
    return total;
  }, [todayIntervals, nowSec]);

  const firstInStr = todayIntervals.find((i) => i?.in)?.in || null;
  const lastOutStr = useMemo(() => {
    for (let idx = todayIntervals.length - 1; idx >= 0; idx -= 1) {
      if (todayIntervals[idx]?.out) return todayIntervals[idx].out;
    }
    return null;
  }, [todayIntervals]);

  const estLeaveStr = useMemo(() => {
    const startSec = timeStrToSeconds(firstInStr);
    if (startSec === null) return '—';
    const leaveSec = (startSec + targetSecs) % 86400;
    const h = Math.floor(leaveSec / 3600);
    const m = Math.floor((leaveSec % 3600) / 60);
    return formatTimeLabel(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, use12Hour);
  }, [firstInStr, targetSecs, use12Hour]);

  const progressPct = isCheckedIn || isShiftCompletedToday || elapsedSeconds > 0
    ? Math.min(100, Math.round((elapsedSeconds / targetSecs) * 100))
    : 0;

  // 7-day shift sparkline for Slate
  const sparkData = useMemo(() => {
    const workedEntries = [...entries]
      .filter((e) => e?.date && (e.type === 'Regular' || !e.type))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-7);

    return workedEntries.map((entry) => {
      const ivs = parseIntervals(entry.intervals);
      let h = Number(entry.hoursWorked) || 0;
      if (ivs.length > 0 && ivs.every((i) => i?.in && i?.out)) {
        h = calculateHoursWorkedFromIntervals(ivs, breakStartTime || '13:00');
      }
      const d = new Date(`${entry.date}T00:00:00`);
      const label = Number.isNaN(d.getTime())
        ? entry.date.slice(5)
        : d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
      return { date: entry.date, label, h: Math.max(0, h) };
    });
  }, [entries, breakStartTime]);

  const leaveStats = useMemo(() => {
    const annualVacation = toFiniteNumber(leaveSettings?.annualVacation, 10);
    const sickDaysLimit = toFiniteNumber(leaveSettings?.sickDays, 7);
    const currentYear = new Date().getFullYear();
    const yearlyEntries = entries.filter((e) => {
      const d = new Date(e.date);
      return !Number.isNaN(d.getTime()) && d.getFullYear() === currentYear;
    });

    const vacationTaken = yearlyEntries
      .filter((e) => e.type === 'Vacation')
      .reduce((sum, e) => sum + (Number(e.duration) || 1), 0);
    const toBeAdded = yearlyEntries
      .filter((e) => e.type === 'To Be Added')
      .reduce((sum, e) => sum + (Number(e.duration) || 1), 0);
    const sickUsed = yearlyEntries
      .filter((e) => e.type === 'Sick Leave')
      .reduce((sum, e) => sum + (Number(e.duration) || 1), 0);

    return {
      annualVacation,
      sickDaysLimit,
      vacationTaken,
      toBeAdded,
      sickUsed,
      vacationBalance: annualVacation - vacationTaken + toBeAdded,
      sickBalance: sickDaysLimit - sickUsed,
    };
  }, [entries, leaveSettings]);

  const overtimeDetails = useMemo(() => {
    if (!calculateOvertimeDetails || !currentPeriod) {
      return { totalHoursWorked: 0, totalExtraHours: 0, totalExtraHoursWithFactor: 0 };
    }
    const periodStart = currentPeriod.start_date || currentPeriod.start;
    const periodEnd = currentPeriod.end_date || currentPeriod.end;
    return calculateOvertimeDetails(entries, periodStart, periodEnd);
  }, [entries, currentPeriod, calculateOvertimeDetails]);

  const overtime = overtimeDetails.totalExtraHoursWithFactor || 0;

  const salaryData = useMemo(() => {
    const baseSalary = toFiniteNumber(employee?.salary, 0);
    const monthlyHours = toFiniteNumber(employee?.monthlyHours, 187) || 187;
    const salaryTwoThird = (baseSalary / 3) * 2;
    const employeeHourCost = salaryTwoThird / monthlyHours;
    const overtimeMoney = overtime * employeeHourCost;
    return { overtimeMoney, totalSalary: baseSalary + overtimeMoney };
  }, [employee?.salary, employee?.monthlyHours, overtime]);

  const formatOvertime = (hoursDecimal) => {
    const sign = hoursDecimal > 0 ? '+' : hoursDecimal < 0 ? '-' : '';
    const abs = Math.abs(hoursDecimal);
    if (!showOvertimeInHoursMinutes) {
      return `${sign}${abs.toFixed(2)}h`;
    }
    const h = Math.floor(abs);
    const m = Math.round((abs - h) * 60);
    return `${sign}${h}h ${m}m`;
  };

  const handleOvertimePointerDown = () => {
    overtimeTimeoutRef.current = setTimeout(() => {
      hapticFeedback.lightTap?.();
      setShowOvertimeHistory(true);
      overtimeTimeoutRef.current = null;
    }, 500);
  };

  const handleOvertimePointerUp = () => {
    if (overtimeTimeoutRef.current) {
      clearTimeout(overtimeTimeoutRef.current);
      overtimeTimeoutRef.current = null;
      hapticFeedback.buttonClick?.();
      setShowOvertimeInHoursMinutes((prev) => !prev);
    }
  };

  const handleOvertimePointerLeave = () => {
    if (overtimeTimeoutRef.current) {
      clearTimeout(overtimeTimeoutRef.current);
      overtimeTimeoutRef.current = null;
    }
  };

  const openCalculator = () => {
    hapticFeedback.buttonClick?.();
    setCalculatorDate(todayStr);
    setShowLeaveCalculator(true);
  };

  const openInsights = () => {
    hapticFeedback.buttonClick?.();
    setShowViewHours(true);
  };

  const handlePrimaryToggle = () => {
    if (isCheckedIn) {
      hapticFeedback.checkOut?.();
      checkOut();
    } else if (!isShiftCompletedToday) {
      hapticFeedback.checkIn?.();
      checkIn();
    }
  };

  const periodLabel = currentPeriod?.label || 'No Active Period';
  const shiftSummary = isShiftCompletedToday && firstInStr && lastOutStr
    ? `In ${formatTimeLabel(firstInStr, use12Hour)} · Out ${formatTimeLabel(lastOutStr, use12Hour)}`
    : firstInStr
      ? `In ${formatTimeLabel(firstInStr, use12Hour)} · Est. out ${estLeaveStr}`
      : `Target ${dailyHours}h · Break ${formatTimeLabel(breakStartTime || '13:00', use12Hour)}`;
  const formattedSalary = hideSalary
    ? '£ •••••'
    : `£${Math.round(salaryData.totalSalary).toLocaleString()}`;

  const renderMetricCards = () => (
    <div className="tt-grid-4" style={{ flexShrink: 0 }}>
      <div
        className="tt-metric-card"
        onPointerDown={handleOvertimePointerDown}
        onPointerUp={handleOvertimePointerUp}
        onPointerLeave={handleOvertimePointerLeave}
        style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setShowOvertimeInHoursMinutes((prev) => !prev);
          }
        }}
      >
        <div className="tt-metric-top">
          <span>OT Balance</span>
          <button
            type="button"
            className="tt-metric-icon-btn"
            aria-label="Open overtime history"
            title="Overtime history"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              hapticFeedback.buttonClick?.();
              setShowOvertimeHistory(true);
            }}
          >
            <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />
          </button>
        </div>
        <div className={`tt-metric-val tt-mono ${overtime >= 0 ? 'tt-pos' : 'tt-neg'}`}>
          {formatOvertime(overtime)}
        </div>
        <div className="tt-metric-sub">{showOvertimeInHoursMinutes ? 'h·m view · tap to toggle' : 'decimal · tap to toggle'}</div>
      </div>

      <div className="tt-metric-card is-static">
        <div className="tt-metric-top">
          <span>Est. Salary</span>
          <button
            type="button"
            className="tt-metric-icon-btn"
            aria-label={hideSalary ? 'Show salary' : 'Hide salary'}
            onClick={() => {
              hapticFeedback.toggleSwitch?.();
              setHideSalary(!hideSalary);
            }}
          >
            <i className={`fa-solid ${hideSalary ? 'fa-eye' : 'fa-eye-slash'}`} aria-hidden="true" />
          </button>
        </div>
        <div className="tt-metric-val tt-mono">{formattedSalary}</div>
        <div className="tt-metric-sub">{overtimeDetails.totalHoursWorked.toFixed(1)}h worked</div>
      </div>

      <button
        type="button"
        className="tt-metric-card"
        onClick={() => {
          hapticFeedback.buttonClick?.();
          setVacationModalType('vacation-taken');
        }}
      >
        <div className="tt-metric-top">
          <span>Vacation</span>
          <i className="fa-solid fa-plane tt-info" aria-hidden="true" />
        </div>
        <div className="tt-metric-val tt-mono tt-info">
          {leaveStats.vacationBalance.toFixed(1)}
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--tt-text-3)', marginLeft: 3 }}>
            / {leaveStats.annualVacation}d
          </span>
        </div>
        <div className="tt-metric-sub">
          {leaveStats.toBeAdded > 0 ? `+${leaveStats.toBeAdded.toFixed(1)}d comp` : `${leaveStats.vacationTaken.toFixed(1)}d used`}
        </div>
      </button>

      <button
        type="button"
        className="tt-metric-card"
        onClick={() => {
          hapticFeedback.buttonClick?.();
          setVacationModalType('sick-used');
        }}
      >
        <div className="tt-metric-top">
          <span>Sick Leave</span>
          <i className="fa-solid fa-briefcase-medical tt-neg" aria-hidden="true" />
        </div>
        <div className="tt-metric-val tt-mono tt-neg">
          {leaveStats.sickBalance.toFixed(1)}
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--tt-text-3)', marginLeft: 3 }}>
            / {leaveStats.sickDaysLimit}d
          </span>
        </div>
        <div className="tt-metric-sub">{leaveStats.sickUsed.toFixed(1)}d used</div>
      </button>
    </div>
  );

  const renderActionRow = () => (
    <div className="tt-action-row">
      <button type="button" className="tt-btn tt-btn--secondary" onClick={() => setShowQuickLog(true)}>
        <i className="fa-solid fa-plus tt-acc" aria-hidden="true" />
        <span>Log</span>
      </button>
      <button type="button" className="tt-btn tt-btn--secondary" onClick={openCalculator}>
        <i className="fa-solid fa-calculator" aria-hidden="true" />
        <span>Calculator</span>
      </button>
      <button type="button" className="tt-btn tt-btn--secondary" onClick={openInsights}>
        <i className="fa-solid fa-chart-pie" aria-hidden="true" />
        <span>Insights</span>
      </button>
    </div>
  );

  const renderHeroControls = () => (
    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
      {isCheckedIn ? (
        <>
          <button type="button" className="tt-btn tt-btn--secondary" style={{ flex: 1 }} onClick={() => setShowAddBreak(true)}>
            <i className="fa-solid fa-mug-hot" aria-hidden="true" />
            <span>Break</span>
          </button>
          <button type="button" className="tt-btn tt-btn--danger" style={{ flex: 1 }} onClick={handlePrimaryToggle}>
            <i className="fa-solid fa-stop" aria-hidden="true" />
            <span>Check Out</span>
          </button>
        </>
      ) : isShiftCompletedToday ? (
        <>
          <button type="button" className="tt-btn tt-btn--completed" style={{ flex: 1 }} disabled aria-disabled="true">
            <i className="fa-solid fa-circle-check" aria-hidden="true" />
            <span>Checked Out</span>
          </button>
          <button type="button" className="tt-btn tt-btn--secondary" style={{ flex: '0 0 auto' }} onClick={() => setShowEditToday(true)}>
            <i className="fa-solid fa-pen-to-square" aria-hidden="true" />
            <span>Edit Today</span>
          </button>
        </>
      ) : (
        <button type="button" className="tt-btn tt-btn--primary" style={{ flex: 1 }} onClick={handlePrimaryToggle}>
          <i className="fa-solid fa-play" aria-hidden="true" />
          <span>Check In</span>
        </button>
      )}
    </div>
  );

  const ringRadius = 35;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - progressPct / 100);

  const renderDaybreak = () => (
    <>
      <div className="tt-dash-meta">
        <span>{periodLabel}</span>
        {isShiftCompletedToday ? (
          <span className="tt-shift-done-badge">
            <i className="fa-solid fa-circle-check" aria-hidden="true" />
            Shift Completed
          </span>
        ) : (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span className={`tt-live-dot ${isCheckedIn ? 'is-live' : 'is-idle'}`} />
            {isCheckedIn ? 'Active Shift' : 'Standby'}
          </span>
        )}
      </div>

      <div className="tt-db-hero" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--tt-text-3)' }}>
              {isCheckedIn ? 'Elapsed Today' : isShiftCompletedToday ? 'Worked Today' : 'Ready to track'}
            </div>
            <div className="tt-db-timer tt-mono">{formatClock(elapsedSeconds)}</div>
            <div style={{ fontSize: 12, color: 'var(--tt-text-2)' }}>{shiftSummary}</div>
          </div>

          <div className="tt-ring-wrap" aria-label={`${progressPct}% of ${dailyHours}h target`}>
            <svg width="100%" height="100%" viewBox="0 0 84 84">
              <circle cx="42" cy="42" r={ringRadius} fill="none" stroke="var(--tt-surface-2)" strokeWidth="7" />
              <circle
                cx="42"
                cy="42"
                r={ringRadius}
                fill="none"
                stroke={isCheckedIn ? 'var(--tt-accent)' : isShiftCompletedToday ? 'var(--tt-ok)' : 'var(--tt-border-strong)'}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                transform="rotate(-90 42 42)"
                style={{ transition: 'stroke-dashoffset 450ms ease' }}
              />
            </svg>
            <div className="tt-ring-center tt-mono">
              <span>{progressPct}%</span>
              <span style={{ fontSize: 9, fontWeight: 600, color: 'var(--tt-text-3)' }}>{dailyHours}h</span>
            </div>
          </div>
        </div>
        {renderHeroControls()}
      </div>

      {renderMetricCards()}
      {renderActionRow()}
    </>
  );

  const renderAtelier = () => {
    const todayDate = (() => {
      const [y, m, d] = todayStr.split('-').map(Number);
      return y && m && d ? new Date(y, m - 1, d) : new Date();
    })();
    const todayFormatted = todayDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    return (
      <>
        <div className="tt-at-brief">
          <div className="tt-dash-meta">
            <span>{todayFormatted}</span>
            <span>{periodLabel}</span>
          </div>
          <h2 className="tt-at-headline">
            {isCheckedIn
              ? `On the clock since ${formatTimeLabel(firstInStr, use12Hour)}.`
              : isShiftCompletedToday
                ? 'Shift completed for today.'
                : 'A fresh ledger awaits your check-in.'}
          </h2>
        </div>

        <div className="tt-at-shift">
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: isShiftCompletedToday ? 'var(--tt-ok)' : 'var(--tt-text-3)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {isShiftCompletedToday && <i className="fa-solid fa-circle-check" aria-hidden="true" />}
                {isShiftCompletedToday ? 'Shift Completed' : "Today's Session"}
              </div>
              <div className="tt-mono" style={{ fontSize: 26, fontWeight: 700, marginTop: 2 }}>
                {formatClock(elapsedSeconds)}
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--tt-text-2)', textAlign: 'right' }}>
              <div>{isShiftCompletedToday ? `In ${formatTimeLabel(firstInStr, use12Hour)}` : 'Est. leave'}</div>
              <strong className="tt-mono">
                {isShiftCompletedToday ? `Out ${formatTimeLabel(lastOutStr, use12Hour)}` : estLeaveStr}
              </strong>
            </div>
          </div>
          {renderHeroControls()}
        </div>

        <div className="tt-at-ledger">
          <button
            type="button"
            className="tt-at-row"
            onClick={() => setShowOvertimeInHoursMinutes((p) => !p)}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Overtime Balance</div>
              <div style={{ fontSize: 11, color: 'var(--tt-text-3)' }}>Tap to switch format</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className={`tt-mono ${overtime >= 0 ? 'tt-pos' : 'tt-neg'}`} style={{ fontSize: 18, fontWeight: 700 }}>
                {formatOvertime(overtime)}
              </span>
              <span
                role="button"
                tabIndex={0}
                className="tt-metric-icon-btn"
                aria-label="Overtime history"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowOvertimeHistory(true);
                }}
              >
                <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />
              </span>
            </div>
          </button>

          <button type="button" className="tt-at-row" onClick={() => setHideSalary(!hideSalary)}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Estimated Pay</div>
              <div style={{ fontSize: 11, color: 'var(--tt-text-3)' }}>{overtimeDetails.totalHoursWorked.toFixed(1)}h this period</div>
            </div>
            <span className="tt-mono" style={{ fontSize: 18, fontWeight: 700 }}>{formattedSalary}</span>
          </button>

          <button type="button" className="tt-at-row" onClick={() => setVacationModalType('vacation-taken')}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Vacation Remaining</span>
            <span className="tt-mono tt-info" style={{ fontSize: 16, fontWeight: 700 }}>
              {leaveStats.vacationBalance.toFixed(1)} / {leaveStats.annualVacation}d
            </span>
          </button>

          <button type="button" className="tt-at-row" onClick={() => setVacationModalType('sick-used')}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Sick Days Remaining</span>
            <span className="tt-mono tt-neg" style={{ fontSize: 16, fontWeight: 700 }}>
              {leaveStats.sickBalance.toFixed(1)} / {leaveStats.sickDaysLimit}d
            </span>
          </button>
        </div>

        {renderActionRow()}
      </>
    );
  };

  const renderSage = () => {
    const breakMarkPct = Math.min(90, Math.max(15, Math.round((4 / dailyHours) * 100)));
    return (
      <>
        <div className="tt-dash-meta">
          <span>{periodLabel}</span>
          <span>{progressPct}% complete</span>
        </div>

        <div className="tt-sg-hero">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--tt-text-3)' }}>
                {isCheckedIn ? 'Active Shift' : isShiftCompletedToday ? 'Worked Today' : 'Shift Timeline'}
              </div>
              <div className="tt-mono" style={{ fontSize: 28, fontWeight: 800, marginTop: 2 }}>
                {formatClock(elapsedSeconds)}
              </div>
            </div>
            {isShiftCompletedToday ? (
              <span className="tt-shift-done-badge">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
                Shift Completed
              </span>
            ) : (
              <span className={`tt-live-dot ${isCheckedIn ? 'is-live' : 'is-idle'}`} />
            )}
          </div>

          <div>
            <div className="tt-sg-track">
              <div
                className="tt-sg-fill"
                style={{
                  width: `${progressPct}%`,
                  background: isShiftCompletedToday ? 'var(--tt-ok)' : undefined,
                }}
              />
              <div className="tt-sg-break-mark" style={{ left: `${breakMarkPct}%` }} title={`Break ${breakStartTime || '13:00'}`} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--tt-text-3)', marginTop: 6 }} className="tt-mono">
              <span>In {formatTimeLabel(firstInStr, use12Hour)}</span>
              <span>Break {formatTimeLabel(breakStartTime || '13:00', use12Hour)}</span>
              <span>{isShiftCompletedToday ? `Out ${formatTimeLabel(lastOutStr, use12Hour)}` : `Est ${estLeaveStr}`}</span>
            </div>
          </div>

          {renderHeroControls()}
        </div>

        {renderMetricCards()}
        {renderActionRow()}
      </>
    );
  };

  const renderSlate = () => {
    const sw = 124;
    const sh = 46;
    const maxH = Math.max(dailyHours + 1.5, ...sparkData.map((x) => x.h), 10);
    const barW = sparkData.length ? Math.max(8, Math.floor((sw - (sparkData.length - 1) * 5) / sparkData.length)) : 12;
    const targetY = sh - Math.round((dailyHours / maxH) * (sh - 6)) - 2;

    return (
      <>
        <div className="tt-dash-meta">
          <span>{periodLabel}</span>
          <span>Studio Overview</span>
        </div>

        <div className="tt-sl-banner">
          <div className="tt-sl-banner-top">
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="tt-sl-status">
                {isShiftCompletedToday ? (
                  <span className="tt-shift-done-badge is-banner">
                    <i className="fa-solid fa-circle-check" aria-hidden="true" />
                    Shift Completed
                  </span>
                ) : (
                  <>
                    <span className={`tt-live-dot ${isCheckedIn ? 'is-live' : 'is-idle'}`} />
                    <span>{isCheckedIn ? `Live · ${progressPct}%` : 'Standby'}</span>
                  </>
                )}
              </div>
              <div className="tt-sl-timer tt-mono">{formatClock(elapsedSeconds)}</div>
              <div className="tt-sl-sub tt-mono">{shiftSummary}</div>
            </div>

            <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--tt-banner-muted)', marginBottom: 4 }}>
                7d Hrs
              </div>
              <svg width={sw} height={sh} viewBox={`0 0 ${sw} ${sh}`} aria-label="Last 7 shifts hours">
                <line x1="0" y1={targetY} x2={sw} y2={targetY} stroke="var(--tt-banner-grid)" strokeDasharray="3 3" strokeWidth="1" />
                {sparkData.map((d, idx) => {
                  const bh = Math.max(4, Math.round((d.h / maxH) * (sh - 6)));
                  const x = idx * (barW + 5);
                  const y = sh - bh - 1;
                  const fill = d.h > dailyHours ? 'var(--tt-ok)' : 'var(--tt-accent)';
                  return (
                    <rect key={d.date} x={x} y={y} width={barW} height={bh} rx="3" fill={fill} opacity="0.92">
                      <title>{`${d.label}: ${d.h.toFixed(2)}h`}</title>
                    </rect>
                  );
                })}
              </svg>
            </div>
          </div>

          <div className="tt-sl-actions">
            {isCheckedIn ? (
              <>
                <button type="button" className="tt-sl-btn-sec" onClick={() => setShowAddBreak(true)}>
                  <i className="fa-solid fa-mug-hot" aria-hidden="true" />
                  <span>Break</span>
                </button>
                <button type="button" className="tt-sl-btn-out" onClick={handlePrimaryToggle}>
                  <i className="fa-solid fa-stop" aria-hidden="true" />
                  <span>Check Out</span>
                </button>
              </>
            ) : isShiftCompletedToday ? (
              <>
                <button type="button" className="tt-sl-btn-done" disabled aria-disabled="true">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <span>Checked Out</span>
                </button>
                <button type="button" className="tt-sl-btn-sec" style={{ flex: '0 0 auto' }} onClick={() => setShowEditToday(true)}>
                  <i className="fa-solid fa-pen-to-square" aria-hidden="true" />
                  <span>Edit Today</span>
                </button>
              </>
            ) : (
              <button type="button" className="tt-btn tt-btn--primary" style={{ flex: 1 }} onClick={handlePrimaryToggle}>
                <i className="fa-solid fa-play" aria-hidden="true" />
                <span>Check In Now</span>
              </button>
            )}
          </div>
        </div>

        {renderMetricCards()}

        <div className="tt-sl-strip">
          <button type="button" className="tt-sl-strip-btn" onClick={() => setShowQuickLog(true)}>
            <i className="fa-solid fa-plus tt-acc" aria-hidden="true" />
            <span>Log</span>
          </button>
          <button type="button" className="tt-sl-strip-btn" onClick={openCalculator}>
            <i className="fa-solid fa-calculator" aria-hidden="true" />
            <span>Calc</span>
          </button>
          <button type="button" className="tt-sl-strip-btn" onClick={openInsights}>
            <i className="fa-solid fa-chart-pie" aria-hidden="true" />
            <span>Stats</span>
          </button>
          <button type="button" className="tt-sl-strip-btn" onClick={() => setShowOvertimeHistory(true)}>
            <i className="fa-solid fa-clock-rotate-left" aria-hidden="true" />
            <span>OT</span>
          </button>
        </div>
      </>
    );
  };

  return (
    <section className="tt-dash" aria-label="Dashboard">
      {appStyle === 'atelier'
        ? renderAtelier()
        : appStyle === 'sage'
          ? renderSage()
          : appStyle === 'slate'
            ? renderSlate()
            : renderDaybreak()}

      {showQuickLog && (
        <ModalShell title="Quick Log" onClose={() => setShowQuickLog(false)} contentClassName="tt-quick-log-modal">
          <div className="modal-header">
            <h2 style={{ margin: 0, fontSize: 16 }}>Quick Log</h2>
          </div>
          <div className="tt-quick-log-list">
            {[
              { label: 'Manual Check-In', desc: 'Log arrival time for any date', icon: 'fa-right-to-bracket', action: () => setShowManualIn(true) },
              { label: 'Manual Check-Out', desc: 'Log departure time for any date', icon: 'fa-right-from-bracket', action: () => setShowManualOut(true) },
              { label: 'Add Break', desc: 'Record a mid-shift break interval', icon: 'fa-mug-hot', action: () => setShowAddBreak(true) },
              { label: 'Add Day Entry', desc: 'Vacation, sick leave, holiday or full day', icon: 'fa-calendar-plus', action: () => setShowAddDay(true) },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                className="tt-quick-log-item"
                onClick={() => {
                  setShowQuickLog(false);
                  hapticFeedback.buttonClick?.();
                  item.action();
                }}
              >
                <span className="tt-quick-log-icon">
                  <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{item.label}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--tt-text-3)' }}>{item.desc}</div>
                </span>
                <i className="fa-solid fa-chevron-right" style={{ fontSize: 11, color: 'var(--tt-text-3)' }} aria-hidden="true" />
              </button>
            ))}
          </div>
        </ModalShell>
      )}

      <OvertimeHistoryModal
        isOpen={showOvertimeHistory}
        onClose={() => setShowOvertimeHistory(false)}
        periods={periods}
        entries={entries}
        calculateOvertimeDetails={calculateOvertimeDetails}
        currentPeriodId={currentPeriodId}
      />

      {showManualIn && <ManualTimeModal mode="checkIn" onClose={() => setShowManualIn(false)} />}
      {showManualOut && <ManualTimeModal mode="checkOut" onClose={() => setShowManualOut(false)} />}
      {showAddBreak && <AddBreakModal onClose={() => setShowAddBreak(false)} />}
      {showAddDay && <AddDayModal onClose={() => setShowAddDay(false)} />}
      {showEditToday && todayEntry && (
        <EditEntryModal entry={todayEntry} onClose={() => setShowEditToday(false)} />
      )}
      {showViewHours && <ViewHoursModal onClose={() => setShowViewHours(false)} />}
      {showLeaveCalculator && (
        <LeaveCalculator
          selectedDate={calculatorDate}
          onClose={() => {
            setShowLeaveCalculator(false);
            setCalculatorDate(null);
          }}
        />
      )}
      {vacationModalType && (
        <VacationDetailsModal
          type={vacationModalType}
          onClose={() => setVacationModalType(null)}
        />
      )}
    </section>
  );
}

export default Dashboard;
