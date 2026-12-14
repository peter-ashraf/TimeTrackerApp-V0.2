import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useTimeTracker } from '../context/TimeTrackerContext';
import hapticFeedback from '../utils/hapticFeedback';
import { debounce } from '../utils/performanceUtils';
import ManualTimeModal from './ManualTimeModal';
import AddBreakModal from './AddBreakModal';
import EditEntryModal from './EditEntryModal';
import TimesheetCompareModal from './TimesheetCompareModal';
import VirtualizedTimesheetTable from './VirtualizedTimesheetTable';
import CustomSelect from './CustomSelect';
import CalendarView from './CalendarView';
import LiquidButton from './LiquidButton';
import '../styles/performance-optimizations.css';
import './bento-timesheet.css';
import { isWorkedDay, normalizeDuration, typeTagStyle } from '../utils/entryType';
import { calculateEntryMetrics, extractBreaksFromIntervals } from '../hooks/useCalculations';
import { parseIntervals } from '../utils/timeEntrySyncPlanner';

// Memoized individual row component to prevent unnecessary re-renders
const TimesheetRow = React.memo(({
  entry,
  detailedView,
  formatTime,
  calculateHoursWorked,
  calculateHoursSpentOutside,
  breakStartTime,
  dailyHours,
  onEdit,
  onDelete
}) => {
  const validIntervals = parseIntervals(entry.intervals).filter(i => i?.in || i?.out);
  const isComplete = validIntervals.length > 0 &&
    validIntervals.every(interval => interval.in && interval.out);
  const isCurrentlyTracking = validIntervals.some(i => i.in && !i.out);

  const metrics = calculateEntryMetrics(entry, { breakStartTime, dailyHours });
  const hoursWorked = isWorkedDay(entry) && isComplete
    ? metrics.hoursWorked
    : 0;

  const hoursSpentOutside = calculateHoursSpentOutside
    ? calculateHoursSpentOutside(validIntervals)
    : metrics.hoursSpentOutside;

  const extraHours = isWorkedDay(entry) && isComplete ? metrics.extraHours : 0;
  const extraHoursWithFactor = isWorkedDay(entry) && isComplete ? metrics.extraHoursWithFactor : 0;
  const durationLabel = normalizeDuration(entry.duration) === 0.5 && entry.type !== 'Regular' ? ' (0.5d)' : '';

  const firstIn = validIntervals[0]?.in;
  const lastOut = validIntervals[validIntervals.length - 1]?.out;
  const breakIntervals = extractBreaksFromIntervals(validIntervals);

  // Calculate day of week display
  const dayOfWeekDisplay = new Date(entry.date).toLocaleDateString('en-US', { weekday: 'short' });

  return (
    <div className="stacked-row" key={entry.date}>
      <div className="stacked-top">
        <div className="stacked-date">
          <i className="fa-regular fa-calendar"></i>
          <strong>{dayOfWeekDisplay}, {entry.date}</strong>
        </div>
        <div className="status-badge" style={typeTagStyle(entry.type)}>
          {entry.type}{durationLabel}
        </div>
        <div className="stacked-actions">
          <button className="icon-btn" onClick={() => { hapticFeedback.buttonClick(); onEdit(entry); }}>
            <i className="fa-solid fa-pen"></i>
          </button>
          <button className="icon-btn delete-btn" onClick={() => { hapticFeedback.error(); onDelete(entry.date); }}>
            <i className="fa-regular fa-trash-can"></i>
          </button>
        </div>
      </div>
      
      <div className="stacked-bottom">
        <div className="stacked-timeline" style={{width: '100%', display: 'flex', flexDirection: 'row', justifyContent: 'space-between'}}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            {formatTime(firstIn)} &rarr; {lastOut ? formatTime(lastOut) : (isCurrentlyTracking ? 'Tracking…' : '-')}
          </div>
          <div style={{ fontSize: '1.1rem', fontWeight: '800', color: 'var(--text-primary)', alignSelf: 'flex-end'}}>
              {isWorkedDay(entry) ? (isComplete ? `${hoursWorked.toFixed(2)}h` : (isCurrentlyTracking ? 'Tracking…' : (entry.hoursWorked ? `${parseFloat(entry.hoursWorked).toFixed(2)}h` : '-'))) : '-'}
          </div>
        </div>
        <div className="stacked-metrics">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
            
            <div style={{ visibility: detailedView ? 'visible' : 'hidden', display: detailedView ? 'block' : 'none' }}>
              <span>
                Extra: {extraHours > 0 ? '+' : ''}{extraHours.toFixed(2)}h | Factor: {extraHoursWithFactor > 0 ? '+' : ''}{extraHoursWithFactor.toFixed(2)}h
              </span>
            </div>
            {breakIntervals.length > 0 && (
              <span style={{ fontSize: '0.8rem', opacity: 0.8 }}>
                Breaks: {breakIntervals.map(b => `${formatTime(b.in)} \u2192 ${formatTime(b.out)}`).join(', ')} 
                {hoursSpentOutside > 0 ? ` (${hoursSpentOutside.toFixed(2)}h outside)` : ''}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

function Timesheet({ setCurrentView }) {
  const {
    entries,
    periods,
    currentPeriodId,
    setCurrentPeriodId,
    deleteEntry,
    getCurrentPeriod,
    use12Hour,
    setUse12Hour,
    detailedView,
    setDetailedView,
    calculateHoursWorked,
    calculateHoursSpentOutside,
    calculateOvertimeDetails,
    breakStartTime,
    dailyHours
  } = useTimeTracker();

  const [showManualIn, setShowManualIn] = useState(false);
  const [showManualOut, setShowManualOut] = useState(false);
  const [showAddBreak, setShowAddBreak] = useState(false);
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filteredEntries, setFilteredEntries] = useState([]);
  const [viewMode, setViewMode] = useState('table'); // 'table' or 'calendar'

  // Debounced search function
  const debouncedSearch = useMemo(
    () => debounce((term) => {
      if (!term.trim()) {
        setFilteredEntries([]);
      } else {
        const filtered = entries.filter(entry =>
          entry.date.includes(term) ||
          entry.type.toLowerCase().includes(term.toLowerCase()) ||
          (entry.notes && entry.notes.toLowerCase().includes(term.toLowerCase()))
        );
        setFilteredEntries(filtered);
      }
    }, 300),
    [entries]
  );

  // Handle search input change
  const handleSearchChange = useCallback((e) => {
    const term = e.target.value;
    setSearchTerm(term);
    debouncedSearch(term);
  }, [debouncedSearch]);

  // Get entries to display (filtered or all)
  const displayEntries = useMemo(() => {
    return searchTerm.trim() ? filteredEntries : entries;
  }, [searchTerm, filteredEntries, entries]);

  // Check if there are any periods
  const hasNoPeriods = periods.length === 0;

  // Use local state for viewing period (separate from "current" period)
  // Initialize with empty string instead of null to avoid React warning
  const [viewingPeriodId, setViewingPeriodId] = useState('');

  // Update viewing period when current period changes
  useEffect(() => {
    if (currentPeriodId && viewingPeriodId !== currentPeriodId) {
      setViewingPeriodId(currentPeriodId);
    }
  }, [currentPeriodId]);

  // Initialize on mount
  useEffect(() => {
    if (!viewingPeriodId && currentPeriodId) {
      setViewingPeriodId(currentPeriodId);
    }
  }, [currentPeriodId, viewingPeriodId]);

  const viewingPeriod = useMemo(() => {
    return periods.find(p => String(p.id) === String(viewingPeriodId)) || getCurrentPeriod();
  }, [periods, viewingPeriodId, getCurrentPeriod]);

  // Filter and sort entries for VIEWING period
  const periodEntries = useMemo(() => {
    const entriesToUse = displayEntries;

    if (!viewingPeriod) return [...entriesToUse].sort((a, b) => a.date.localeCompare(b.date));

    const periodStart = viewingPeriod.start_date || viewingPeriod.start;
    const periodEnd = viewingPeriod.end_date || viewingPeriod.end;

    return entriesToUse
      .filter(e => e.date >= periodStart && e.date <= periodEnd)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [displayEntries, viewingPeriod]);

  // Threshold for virtualization - use virtualized table for more than 50 entries
  const VIRTUALIZATION_THRESHOLD = 50;
  const shouldUseVirtualization = periodEntries.length > VIRTUALIZATION_THRESHOLD;

  // Convert 24h to 12h format
  const formatTime = useCallback((time24) => {
    if (!time24) return '-';
    if (!use12Hour) return time24;

    try {
      const parts = time24.split(':');
      const hours = parseInt(parts[0]);
      const minutes = parts[1];
      const seconds = parts[2] || '00';
      const period = hours >= 12 ? 'PM' : 'AM';
      const h12 = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
      return `${h12}:${minutes}:${seconds} ${period}`;
    } catch (e) {
      return time24;
    }
  }, [use12Hour]);

  // Calculate totals for VIEWING period
  const overtimeDetails = useMemo(() => {
    if (!calculateOvertimeDetails || !viewingPeriod) {
      return { totalHoursWorked: 0, totalExtraHours: 0, totalExtraHoursWithFactor: 0 };
    }

    const periodStart = viewingPeriod.start_date || viewingPeriod.start;
    const periodEnd = viewingPeriod.end_date || viewingPeriod.end;

    const result = calculateOvertimeDetails(entries, periodStart, periodEnd);

    return result;
  }, [entries, viewingPeriod, calculateOvertimeDetails]);

  // Helper function to group periods by year and sort chronologically
  const getGroupedPeriods = () => {
    if (!periods || periods.length === 0) return [];

    // Sort all periods by start date (oldest first) with null checks
    const sortedPeriods = [...periods].sort((a, b) => {
      const dateA = a.start_date || a.start || '';
      const dateB = b.start_date || b.start || '';
      return dateA.localeCompare(dateB);
    });

    // Group by year
    const grouped = {};
    sortedPeriods.forEach(period => {
      const dateStr = period.start_date || period.start || '';
      const year = new Date(dateStr).getFullYear();
      if (!grouped[year]) {
        grouped[year] = [];
      }
      grouped[year].push(period);
    });

    // Convert to array and sort years in descending order (newest first)
    return Object.entries(grouped)
      .map(([year, yearPeriods]) => ({
        year: parseInt(year),
        periods: yearPeriods
      }))
      .sort((a, b) => b.year - a.year);
  };

  return (
    <main className="main-content" style={{ minWidth: 0, maxWidth: '100%', padding: '8px 20px 0', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
      {hasNoPeriods ? (
        <div className="timesheet-no-periods-wrap">
          <div className="bento-tile no-hover timesheet-no-periods-card">
            <div className="timesheet-empty-icon-orb" aria-hidden="true">
              <i className="fa-solid fa-calendar-plus" />
            </div>
            <h2 className="timesheet-empty-title">No Pay Periods Found</h2>
            <p className="timesheet-empty-desc">
              Create a pay period to start logging daily shifts, breaks, and overtime in your timesheet.
            </p>
            <div className="timesheet-empty-features">
              <span className="timesheet-empty-pill">
                <i className="fa-regular fa-clock" aria-hidden="true" /> Shift Tracking
              </span>
              <span className="timesheet-empty-pill">
                <i className="fa-solid fa-chart-pie" aria-hidden="true" /> Overtime Math
              </span>
              <span className="timesheet-empty-pill">
                <i className="fa-solid fa-file-export" aria-hidden="true" /> HR &amp; Excel Export
              </span>
            </div>
            <LiquidButton
              variant="primary"
              size="md"
              className="timesheet-create-period-btn"
              onClick={() => {
                hapticFeedback.buttonClick();
                localStorage.setItem('shouldOpenAddPeriod', 'true');
                setCurrentView?.('settings');
                window.dispatchEvent(new Event('open-add-period-settings'));
              }}
            >
              <span className="lg-btn-inner">
                <i className="fa-solid fa-plus" aria-hidden="true" />
                <span>Create Your First Period</span>
              </span>
            </LiquidButton>
          </div>
        </div>
      ) : (
        <>

          {/* Period and Hero Action */}
          <div className="bento-grid" style={{ marginBottom: '24px' }}>
            {/* Period Selector (Hero Tile) */}
            <div className="bento-tile no-hover col-span-6" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'visible', zIndex: 10 }}>
              <label style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '1px', fontWeight: '600' }}>Period</label>
              <CustomSelect
                id="period-select"
                name="period"
                options={(() => {
                  const opts = [];
                  getGroupedPeriods().forEach(({ year, periods: yearPeriods }) => {
                    opts.push({ label: `--- ${year} ---`, value: `year-${year}`, disabled: true });
                    yearPeriods.forEach(period => {
                      opts.push({
                        label: `${period.label} ${String(period.id) === String(currentPeriodId) ? '(Current)' : ''}`,
                        value: period.id
                      });
                    });
                  });
                  return opts;
                })()}
                value={viewingPeriodId}
                onChange={(e) => setViewingPeriodId(e.target.value)}
              />
            </div>
          </div>

          {/* Display Controls above the Table */}
          <div className="bento-grid" style={{ marginBottom: '24px' }}>
            <div className="bento-action-grid">
              {/* Time Format Toggle */}
              <div className="bento-tile tile-action bento-action-btn" onClick={() => { hapticFeedback.buttonClick(); setUse12Hour(!use12Hour); }}>
                <i className="fa-regular fa-clock" style={{ fontSize: '24px' }}></i>
                <span style={{ fontSize: '13px', textAlign: 'center' }}>{use12Hour ? '12h Clock' : '24h Clock'}</span>
              </div>

              {/* Detail Mode Toggle */}
              <div className="bento-tile tile-action bento-action-btn" onClick={() => { hapticFeedback.buttonClick(); setDetailedView(!detailedView); }}>
                <i className={`fa-solid ${detailedView ? 'fa-list-check' : 'fa-list'}`} style={{ fontSize: '24px' }}></i>
                <span style={{ fontSize: '13px', textAlign: 'center' }}>{detailedView ? 'Detailed' : 'Simple'}</span>
              </div>

              {/* View Mode Toggle */}
              <div className="bento-tile tile-action bento-action-btn" onClick={() => { hapticFeedback.buttonClick(); setViewMode(viewMode === 'calendar' ? 'table' : 'calendar'); }}>
                <i className={`fa-solid ${viewMode === 'calendar' ? 'fa-calendar' : 'fa-table'}`} style={{ fontSize: '24px' }}></i>
                <span style={{ fontSize: '13px', textAlign: 'center' }}>{viewMode === 'calendar' ? 'Calendar' : 'Table'}</span>
              </div>
            </div>
          </div>

          {/* Table Container */}

          {/* Table Container */}
          <div className="bento-table-container" style={{ overflow: 'visible', display: 'block', boxSizing: 'border-box' }}>
            {viewMode === 'calendar' ? (
              <CalendarView
                entries={displayEntries}
                onDateClick={(dateStr) => {
                  console.log('Date clicked:', dateStr);
                }}
                onEntryClick={(entry) => {
                  setEditingEntry(entry);
                }}
              />
            ) : (
              <div className="stacked-list-container bento-tile" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="stacked-list stacked-list-scrollable">
                  {periodEntries.length === 0 ? (
                    <div className="timesheet-period-empty">
                      <div className="timesheet-period-empty-orb" aria-hidden="true">
                        <i className="fa-regular fa-folder-open" />
                      </div>
                      <p className="timesheet-period-empty-title">No entries for this period yet</p>
                      <p className="timesheet-period-empty-hint">
                        Use Manual In below or Check In on your Dashboard to log your first shift.
                      </p>
                    </div>
                  ) : (
                    periodEntries.map((entry) => (
                      <TimesheetRow
                        key={entry.date}
                        entry={entry}
                        detailedView={detailedView}
                        formatTime={formatTime}
                        calculateHoursWorked={calculateHoursWorked}
                        calculateHoursSpentOutside={calculateHoursSpentOutside}
                        breakStartTime={breakStartTime}
                        dailyHours={dailyHours}
                        onEdit={setEditingEntry}
                        onDelete={deleteEntry}
                      />
                    ))
                  )}
                </div>
                
                {periodEntries.length > 0 && (
                  <div className="glass-table-footer" style={{ padding: '16px', borderRadius: 'var(--radius-md)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column', gap: '8px' , minHeight: '84px'}}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' , width: '100%' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <i className="fa-solid fa-chart-pie" style={{ color: 'var(--accent-cyan)', fontSize: '20px' }}></i>
                        <span style={{ fontWeight: '600', textTransform: 'uppercase', letterSpacing: '1px', fontSize: '14px' }}>Total</span>
                      </div>
                      <div style={{ fontSize: '1.25rem', fontWeight: '800', whiteSpace: 'nowrap' }}>
                        {overtimeDetails.totalHoursWorked.toFixed(2)}<span style={{ fontSize: '1rem', color: 'var(--text-secondary)', fontWeight: '800', marginLeft: '2px' }}>h</span>
                      </div>
                    </div>
                    
                    {detailedView && (
                      <div style={{ display: 'flex', gap: '8px', color: 'var(--text-secondary)', fontSize: '0.85rem' , width: '100%' }}>
                        <span>Extra: {(overtimeDetails.totalExtraHours > 0 ? '+' : '')}{overtimeDetails.totalExtraHours.toFixed(2)}h</span>
                        <span style={{ color: 'rgba(255, 255, 255, 0.2)' }}>|</span>
                        <span>Factor: {(overtimeDetails.totalExtraHoursWithFactor > 0 ? '+' : '')}{overtimeDetails.totalExtraHoursWithFactor.toFixed(2)}h</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Controls under the Table */}
          <div className="bento-grid" style={{ marginTop: '24px' }}>
            {/* Compare HR Data (Full width Hero Action) */}
            <div className="bento-tile tile-action col-span-6" onClick={() => { hapticFeedback.buttonClick(); setShowCompareModal(true); }}>
              <i className="fa-solid fa-code-compare" style={{ color: 'var(--accent-cyan)' }}></i>
              <span style={{ color: 'var(--text-primary)' }}>Compare HR Data</span>
            </div>

            <div className="bento-action-grid">
              <div className="bento-tile tile-action bento-action-btn" onClick={() => { hapticFeedback.buttonClick(); setShowManualIn(true); }}>
                <i className="fa-solid fa-clock" style={{ fontSize: '24px' }}></i>
                <span style={{ fontSize: '13px', textAlign: 'center' }}>Manual In</span>
              </div>
              
              <div className="bento-tile tile-action bento-action-btn" onClick={() => { hapticFeedback.buttonClick(); setShowManualOut(true); }}>
                <i className="fa-regular fa-clock" style={{ fontSize: '24px' }}></i>
                <span style={{ fontSize: '13px', textAlign: 'center' }}>Manual Out</span>
              </div>
              
              <div className="bento-tile tile-action bento-action-btn" onClick={() => { hapticFeedback.buttonClick(); setShowAddBreak(true); }}>
                <i className="fa-solid fa-mug-hot" style={{ fontSize: '24px' }}></i>
                <span style={{ fontSize: '13px', textAlign: 'center' }}>Add Break</span>
              </div>
            </div>
          </div>

          {/* Modals */}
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
        </>
      )}
    </main>
  );
}

export { TimesheetRow };
export default Timesheet;
