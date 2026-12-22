import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useTimeTracker } from '../../context/TimeTrackerContext';
import hapticFeedback from '../../utils/hapticFeedback';
import ManualTimeModal from '../ManualTimeModal';
import AddBreakModal from '../AddBreakModal';
import EditEntryModal from '../EditEntryModal';
import TimesheetCompareModal from '../TimesheetCompareModal';
import CustomSelect from '../CustomSelect';
import CalendarView from '../CalendarView';
import LiquidButton from '../LiquidButton';
import { isWorkedDay, normalizeDuration, typeColor, typeTagStyle } from '../../utils/entryType';
import { calculateEntryMetrics, extractBreaksFromIntervals } from '../../hooks/useCalculations';
import { parseIntervals } from '../../utils/timeEntrySyncPlanner';

function Timesheet({ setCurrentView }) {
  const {
    entries,
    periods,
    currentPeriodId,
    deleteEntry,
    getCurrentPeriod,
    use12Hour,
    setUse12Hour,
    detailedView,
    setDetailedView,
    appStyle,
    calculateHoursSpentOutside,
    calculateOvertimeDetails,
    breakStartTime,
    dailyHours,
  } = useTimeTracker();

  const [showManualIn, setShowManualIn] = useState(false);
  const [showManualOut, setShowManualOut] = useState(false);
  const [showAddBreak, setShowAddBreak] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [viewMode, setViewMode] = useState('table');
  const [viewingPeriodId, setViewingPeriodId] = useState('');

  useEffect(() => {
    if (currentPeriodId && !viewingPeriodId) {
      setViewingPeriodId(currentPeriodId);
    }
  }, [currentPeriodId, viewingPeriodId]);

  const sortedPeriods = useMemo(() => {
    return [...(periods || [])].sort((a, b) => {
      const da = a.start_date || a.start || '';
      const db = b.start_date || b.start || '';
      return da.localeCompare(db);
    });
  }, [periods]);

  const viewingPeriod = useMemo(
    () => sortedPeriods.find((p) => String(p.id) === String(viewingPeriodId)) || getCurrentPeriod?.() || null,
    [sortedPeriods, viewingPeriodId, getCurrentPeriod],
  );

  const viewingIdx = useMemo(
    () => sortedPeriods.findIndex((p) => String(p.id) === String(viewingPeriod?.id)),
    [sortedPeriods, viewingPeriod],
  );

  const shiftPeriod = (delta) => {
    if (viewingIdx < 0) return;
    const next = sortedPeriods[viewingIdx + delta];
    if (next) {
      hapticFeedback.buttonClick?.();
      setViewingPeriodId(next.id);
    }
  };

  const periodOptions = useMemo(() => {
    const grouped = {};
    sortedPeriods.forEach((period) => {
      const dateStr = period.start_date || period.start || '';
      const year = new Date(`${dateStr}T00:00:00`).getFullYear();
      const key = Number.isNaN(year) ? 'Other' : year;
      if (!grouped[key]) grouped[key] = [];
      grouped[key].push(period);
    });

    const opts = [];
    Object.entries(grouped)
      .sort(([a], [b]) => String(b).localeCompare(String(a)))
      .forEach(([year, yearPeriods]) => {
        opts.push({ label: `${year}`, value: `year-${year}`, disabled: true });
        yearPeriods.forEach((p) => {
          opts.push({
            label: `${p.label}${String(p.id) === String(currentPeriodId) ? ' (Current)' : ''}`,
            value: p.id,
          });
        });
      });
    return opts;
  }, [sortedPeriods, currentPeriodId]);

  const displayEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((entry) =>
      String(entry.date || '').includes(q)
      || String(entry.type || '').toLowerCase().includes(q)
      || String(entry.notes || '').toLowerCase().includes(q),
    );
  }, [entries, searchTerm]);

  const periodEntries = useMemo(() => {
    if (!viewingPeriod) {
      return [...displayEntries].sort((a, b) => a.date.localeCompare(b.date));
    }
    const start = viewingPeriod.start_date || viewingPeriod.start;
    const end = viewingPeriod.end_date || viewingPeriod.end;
    return displayEntries
      .filter((e) => e.date >= start && e.date <= end)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [displayEntries, viewingPeriod]);

  const formatTime = useCallback((time24) => {
    if (!time24) return '—';
    const parts = String(time24).split(':');
    const h = parseInt(parts[0], 10);
    const m = parts[1] || '00';
    const s = parts[2] || '00';
    if (Number.isNaN(h)) return time24;
    if (!use12Hour) return detailedView ? `${String(h).padStart(2, '0')}:${m}:${s}` : `${String(h).padStart(2, '0')}:${m}`;
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return detailedView ? `${h12}:${m}:${s} ${period}` : `${h12}:${m} ${period}`;
  }, [use12Hour, detailedView]);

  const overtimeDetails = useMemo(() => {
    if (!calculateOvertimeDetails || !viewingPeriod) {
      return { totalHoursWorked: 0, totalExtraHours: 0, totalExtraHoursWithFactor: 0 };
    }
    const start = viewingPeriod.start_date || viewingPeriod.start;
    const end = viewingPeriod.end_date || viewingPeriod.end;
    return calculateOvertimeDetails(entries, start, end);
  }, [entries, viewingPeriod, calculateOvertimeDetails]);

  const computeRowData = useCallback((entry) => {
    const validIntervals = parseIntervals(entry.intervals).filter((i) => i?.in || i?.out);
    const isComplete = validIntervals.length > 0 && validIntervals.every((i) => i.in && i.out);
    const isTracking = validIntervals.some((i) => i.in && !i.out);
    const metrics = calculateEntryMetrics(entry, { breakStartTime, dailyHours });
    const worked = isWorkedDay(entry) && isComplete ? metrics.hoursWorked : 0;
    const outside = calculateHoursSpentOutside ? calculateHoursSpentOutside(validIntervals) : metrics.hoursSpentOutside;
    const extra = isWorkedDay(entry) && isComplete ? metrics.extraHours : 0;
    const factor = isWorkedDay(entry) && isComplete ? metrics.extraHoursWithFactor : 0;
    const breaks = extractBreaksFromIntervals(validIntervals);
    const firstIn = validIntervals[0]?.in || null;
    const lastOut = validIntervals[validIntervals.length - 1]?.out || null;
    const durSuffix = normalizeDuration(entry.duration) === 0.5 && entry.type !== 'Regular' ? ' (0.5d)' : '';
    const dateObj = new Date(`${entry.date}T00:00:00`);
    const dow = Number.isNaN(dateObj.getTime()) ? '' : dateObj.toLocaleDateString('en-US', { weekday: 'short' });
    const dayNum = Number.isNaN(dateObj.getTime()) ? entry.date.slice(8, 10) : String(dateObj.getDate());
    return { validIntervals, isComplete, isTracking, worked, outside, extra, factor, breaks, firstIn, lastOut, durSuffix, dow, dayNum };
  }, [breakStartTime, dailyHours, calculateHoursSpentOutside]);

  const otPillClass = (val) => (val > 0.01 ? 'pos' : val < -0.01 ? 'neg' : 'flat');
  const fmtSigned = (val) => `${val > 0 ? '+' : ''}${val.toFixed(2)}h`;

  const renderEmptyPeriod = () => (
    <div style={{ textAlign: 'center', padding: '40px 18px', color: 'var(--tt-text-3)' }}>
      <i className="fa-regular fa-folder-open" style={{ fontSize: 28, marginBottom: 10, opacity: 0.7 }} aria-hidden="true" />
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--tt-text)' }}>
        {searchTerm.trim() ? 'No matching entries' : 'No entries in this period'}
      </div>
      <div style={{ fontSize: 12, marginTop: 4 }}>
        {searchTerm.trim() ? 'Try clearing your search filter.' : 'Log a shift from Today or use the buttons below.'}
      </div>
      {!searchTerm.trim() && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
          <button type="button" className="tt-btn tt-btn--secondary tt-btn--sm" onClick={() => setShowManualIn(true)}>Manual In</button>
          <button type="button" className="tt-btn tt-btn--secondary tt-btn--sm" onClick={() => setShowAddBreak(true)}>Add Break</button>
        </div>
      )}
    </div>
  );

  const renderEntries = () => {
    if (periodEntries.length === 0) return renderEmptyPeriod();

    // 1. DAYBREAK — Soft inset cards with left type-color accent bar
    if (appStyle === 'daybreak') {
      return (
        <div className="tt-ts-db-list">
          {periodEntries.map((entry) => {
            const r = computeRowData(entry);
            const c = typeColor(entry.type)?.color || 'var(--tt-accent)';
            return (
              <div key={entry.date} className="tt-ts-db-card">
                <div className="tt-ts-bar" style={{ background: c }} />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <strong style={{ fontSize: 13 }}>{r.dow}, {entry.date.slice(5)}</strong>
                      <span className="status-badge" style={{ ...typeTagStyle(entry.type), fontSize: 10, padding: '2px 7px', borderRadius: 9999 }}>
                        {entry.type}{r.durSuffix}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                      <button type="button" className="tt-entry-act" aria-label={`Edit ${entry.date}`} onClick={() => setEditingEntry(entry)}>
                        <i className="fa-solid fa-pen" aria-hidden="true" />
                      </button>
                      <button type="button" className="tt-entry-act del" aria-label={`Delete ${entry.date}`} onClick={() => deleteEntry(entry.date)}>
                        <i className="fa-regular fa-trash-can" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="tt-mono" style={{ fontSize: 12, color: 'var(--tt-text-2)' }}>
                      {r.firstIn ? `${formatTime(r.firstIn)} → ${r.lastOut ? formatTime(r.lastOut) : (r.isTracking ? 'Live…' : '—')}` : (entry.notes || 'No shift times')}
                    </span>
                    <strong className="tt-mono" style={{ fontSize: 14 }}>
                      {isWorkedDay(entry) ? (r.isComplete ? `${r.worked.toFixed(2)}h` : r.isTracking ? 'Live…' : '—') : '—'}
                    </strong>
                  </div>
                  {detailedView && isWorkedDay(entry) && r.isComplete && (
                    <div className="tt-mono" style={{ fontSize: 11, color: 'var(--tt-text-3)', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <span>Extra {fmtSigned(r.extra)}</span>
                      <span>Factor {fmtSigned(r.factor)}</span>
                      {r.breaks.length > 0 && <span>Out {r.outside.toFixed(2)}h</span>}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    // 2. ATELIER — Flush hairline ledger with serif date column
    if (appStyle === 'atelier') {
      return (
        <div className="tt-ts-at-wrap">
          {periodEntries.map((entry) => {
            const r = computeRowData(entry);
            return (
              <div key={entry.date} className="tt-ts-at-row">
                <div className="tt-ts-at-date">
                  <div className="tt-ts-at-day">{r.dayNum}</div>
                  <div className="tt-ts-at-dow">{r.dow}</div>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 13 }}>{entry.type}{r.durSuffix}</strong>
                    {detailedView && isWorkedDay(entry) && r.isComplete && (
                      <span className={`tt-ot-pill tt-mono ${otPillClass(r.factor)}`}>{fmtSigned(r.factor)}</span>
                    )}
                  </div>
                  <div className="tt-mono" style={{ fontSize: 11.5, color: 'var(--tt-text-2)', marginTop: 2 }}>
                    {r.firstIn ? `${formatTime(r.firstIn)} → ${r.lastOut ? formatTime(r.lastOut) : (r.isTracking ? 'Live…' : '—')}` : (entry.notes || entry.date)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <strong className="tt-mono" style={{ fontSize: 14, marginRight: 2 }}>
                    {isWorkedDay(entry) ? (r.isComplete ? `${r.worked.toFixed(2)}h` : r.isTracking ? 'Live' : '—') : '—'}
                  </strong>
                  <button type="button" className="tt-entry-act" aria-label={`Edit ${entry.date}`} onClick={() => setEditingEntry(entry)}>
                    <i className="fa-solid fa-pen" aria-hidden="true" />
                  </button>
                  <button type="button" className="tt-entry-act del" aria-label={`Delete ${entry.date}`} onClick={() => deleteEntry(entry.date)}>
                    <i className="fa-regular fa-trash-can" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    // 3. SAGE — Week-grouped entries with proportional duration bar
    if (appStyle === 'sage') {
      const groups = new Map();
      periodEntries.forEach((entry) => {
        const d = new Date(`${entry.date}T00:00:00`);
        const weekStart = new Date(d);
        weekStart.setDate(d.getDate() - d.getDay());
        const key = Number.isNaN(weekStart.getTime())
          ? 'Entries'
          : `Week of ${weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(entry);
      });

      return Array.from(groups.entries()).map(([label, list]) => (
        <div key={label} className="tt-ts-sg-group">
          <div className="tt-ts-sg-head">{label}</div>
          <div className="tt-ts-sg-card">
            {list.map((entry) => {
              const r = computeRowData(entry);
              const barPct = Math.min(100, Math.round((r.worked / Math.max(dailyHours || 9, 1)) * 100));
              const c = typeColor(entry.type)?.color || 'var(--tt-accent)';
              return (
                <div key={entry.date} className="tt-ts-sg-row">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13 }}>{r.dow}, {entry.date.slice(5)}</strong>
                      <span style={{ marginLeft: 8, fontSize: 11, color: c, fontWeight: 700 }}>{entry.type}{r.durSuffix}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <strong className="tt-mono" style={{ fontSize: 13 }}>
                        {isWorkedDay(entry) ? (r.isComplete ? `${r.worked.toFixed(2)}h` : '—') : '—'}
                      </strong>
                      <button type="button" className="tt-entry-act" aria-label={`Edit ${entry.date}`} onClick={() => setEditingEntry(entry)}>
                        <i className="fa-solid fa-pen" aria-hidden="true" />
                      </button>
                      <button type="button" className="tt-entry-act del" aria-label={`Delete ${entry.date}`} onClick={() => deleteEntry(entry.date)}>
                        <i className="fa-regular fa-trash-can" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {isWorkedDay(entry) && r.isComplete && (
                    <div className="tt-ts-sg-dur-track">
                      <div className="tt-ts-sg-dur-fill" style={{ width: `${barPct}%`, background: r.factor > 0.01 ? 'var(--tt-ok)' : 'var(--tt-accent)' }} />
                    </div>
                  )}
                  <div className="tt-mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--tt-text-3)' }}>
                    <span>{r.firstIn ? `${formatTime(r.firstIn)} → ${r.lastOut ? formatTime(r.lastOut) : 'Live'}` : '—'}</span>
                    {detailedView && isWorkedDay(entry) && r.isComplete && (
                      <span className={r.factor >= 0 ? 'tt-pos' : 'tt-neg'}>{fmtSigned(r.factor)}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ));
    }

    // 4. SLATE — Sticky-header columnar data table
    return (
      <div className="tt-ts-sl-wrap">
        <table className="tt-ts-sl-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Shift</th>
              <th>Hrs</th>
              <th>OT</th>
              <th style={{ textAlign: 'right' }}>Act</th>
            </tr>
          </thead>
          <tbody>
            {periodEntries.map((entry) => {
              const r = computeRowData(entry);
              return (
                <tr key={entry.date}>
                  <td className="tt-mono" style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{r.dow} {entry.date.slice(5)}</td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 11, fontWeight: 700, color: typeColor(entry.type)?.color || 'var(--tt-text-2)' }}>
                    {entry.type === 'Sick Leave' ? 'Sick' : entry.type === 'To Be Added' ? 'TBA' : entry.type}
                  </td>
                  <td className="tt-mono" style={{ whiteSpace: 'nowrap', fontSize: 11, color: 'var(--tt-text-2)' }}>
                    {r.firstIn ? `${formatTime(r.firstIn)}-${r.lastOut ? formatTime(r.lastOut) : '…'}` : '—'}
                  </td>
                  <td className="tt-mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {isWorkedDay(entry) && r.isComplete ? `${r.worked.toFixed(1)}h` : '—'}
                  </td>
                  <td>
                    {isWorkedDay(entry) && r.isComplete ? (
                      <span className={`tt-ot-pill tt-mono ${otPillClass(r.factor)}`}>{fmtSigned(r.factor)}</span>
                    ) : '—'}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button type="button" className="tt-entry-act" aria-label={`Edit ${entry.date}`} onClick={() => setEditingEntry(entry)}>
                      <i className="fa-solid fa-pen" aria-hidden="true" />
                    </button>
                    <button type="button" className="tt-entry-act del" aria-label={`Delete ${entry.date}`} onClick={() => deleteEntry(entry.date)}>
                      <i className="fa-regular fa-trash-can" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  if (periods.length === 0) {
    return (
      <section className="tt-ts" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
        <div className="tt-card" style={{ padding: '28px 24px', maxWidth: 420 }}>
          <i className="fa-solid fa-calendar-plus tt-acc" style={{ fontSize: 32, marginBottom: 12 }} aria-hidden="true" />
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>No Pay Periods Yet</h2>
          <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--tt-text-2)' }}>
            Create a pay period in Settings to start tracking shifts, breaks, and overtime.
          </p>
          <LiquidButton
            variant="primary"
            size="md"
            onClick={() => {
              localStorage.setItem('shouldOpenAddPeriod', 'true');
              setCurrentView?.('settings');
              window.dispatchEvent(new Event('open-add-period-settings'));
            }}
          >
            <i className="fa-solid fa-plus" aria-hidden="true" />
            <span>Create Pay Period</span>
          </LiquidButton>
        </div>
      </section>
    );
  }

  return (
    <section className="tt-ts" aria-label="Timesheet">
      <div className="tt-ts-toolbar">
        <div className="tt-period-bar">
          <button
            type="button"
            className="tt-icon-btn"
            aria-label="Previous period"
            disabled={viewingIdx <= 0}
            onClick={() => shiftPeriod(-1)}
          >
            <i className="fa-solid fa-chevron-left" aria-hidden="true" />
          </button>
          <CustomSelect
            id="period-select"
            name="period"
            options={periodOptions}
            value={viewingPeriod?.id || viewingPeriodId}
            onChange={(e) => setViewingPeriodId(e.target.value)}
          />
          <button
            type="button"
            className="tt-icon-btn"
            aria-label="Next period"
            disabled={viewingIdx < 0 || viewingIdx >= sortedPeriods.length - 1}
            onClick={() => shiftPeriod(1)}
          >
            <i className="fa-solid fa-chevron-right" aria-hidden="true" />
          </button>
        </div>

        <div className="tt-ts-controls">
          <button
            type="button"
            className={`tt-chip-btn ${use12Hour ? 'active' : ''}`}
            onClick={() => { hapticFeedback.buttonClick?.(); setUse12Hour(!use12Hour); }}
          >
            <i className="fa-regular fa-clock" aria-hidden="true" />
            <span>{use12Hour ? '12h' : '24h'}</span>
          </button>
          <button
            type="button"
            className={`tt-chip-btn ${detailedView ? 'active' : ''}`}
            onClick={() => { hapticFeedback.buttonClick?.(); setDetailedView(!detailedView); }}
          >
            <i className={`fa-solid ${detailedView ? 'fa-list-check' : 'fa-list'}`} aria-hidden="true" />
            <span>{detailedView ? 'Detailed' : 'Simple'}</span>
          </button>
          <button
            type="button"
            className={`tt-chip-btn ${viewMode === 'calendar' ? 'active' : ''}`}
            onClick={() => { hapticFeedback.buttonClick?.(); setViewMode(viewMode === 'calendar' ? 'table' : 'calendar'); }}
          >
            <i className={`fa-solid ${viewMode === 'calendar' ? 'fa-calendar' : 'fa-table'}`} aria-hidden="true" />
            <span>{viewMode === 'calendar' ? 'Calendar' : 'List'}</span>
          </button>
          <button
            type="button"
            className="tt-chip-btn"
            onClick={() => { hapticFeedback.buttonClick?.(); setShowCompareModal(true); }}
          >
            <i className="fa-solid fa-code-compare" aria-hidden="true" />
            <span>HR</span>
          </button>
          <button
            type="button"
            className={`tt-chip-btn ${showSearch ? 'active' : ''}`}
            aria-label="Toggle search"
            onClick={() => setShowSearch((prev) => !prev)}
          >
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="tt-chip-btn"
            aria-label="Add break"
            onClick={() => setShowAddBreak(true)}
          >
            <i className="fa-solid fa-mug-hot" aria-hidden="true" />
          </button>
        </div>

        {showSearch && (
          <div className="tt-ts-search-row">
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <input
              type="search"
              className="tt-field tt-ts-search-input"
              placeholder="Search date, type, or notes…"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="tt-ts-search-clear"
                aria-label="Clear search"
                onClick={() => setSearchTerm('')}
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      <div id="ts-scroll" className="tt-scroll-area">
        {viewMode === 'calendar' ? (
          <CalendarView
            entries={displayEntries}
            onDateClick={() => {}}
            onEntryClick={(entry) => setEditingEntry(entry)}
          />
        ) : (
          renderEntries()
        )}
      </div>

      <div className="tt-ts-footer">
        <div>
          <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--tt-text-3)' }}>
            Period Total · {periodEntries.length} {periodEntries.length === 1 ? 'entry' : 'entries'}
          </div>
          {detailedView && (
            <div className="tt-mono" style={{ fontSize: 11.5, color: 'var(--tt-text-2)', marginTop: 2 }}>
              Extra {fmtSigned(overtimeDetails.totalExtraHours)} · Factor{' '}
              <span className={overtimeDetails.totalExtraHoursWithFactor >= 0 ? 'tt-pos' : 'tt-neg'}>
                {fmtSigned(overtimeDetails.totalExtraHoursWithFactor)}
              </span>
            </div>
          )}
        </div>
        <div className="tt-mono" style={{ fontSize: 20, fontWeight: 800, color: 'var(--tt-text)', whiteSpace: 'nowrap' }}>
          {overtimeDetails.totalHoursWorked.toFixed(2)}
          <span style={{ fontSize: 12, color: 'var(--tt-text-3)', marginLeft: 2 }}>h</span>
        </div>
      </div>

      {showManualIn && <ManualTimeModal mode="checkIn" onClose={() => setShowManualIn(false)} />}
      {showManualOut && <ManualTimeModal mode="checkOut" onClose={() => setShowManualOut(false)} />}
      {showAddBreak && <AddBreakModal onClose={() => setShowAddBreak(false)} />}
      {showCompareModal && (
        <TimesheetCompareModal
          onClose={() => setShowCompareModal(false)}
          onEditEntry={setEditingEntry}
        />
      )}
      {editingEntry && <EditEntryModal entry={editingEntry} onClose={() => setEditingEntry(null)} />}
    </section>
  );
}

export default Timesheet;
