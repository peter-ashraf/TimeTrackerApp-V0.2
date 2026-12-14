import React, { useState, useMemo } from 'react';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import './bento-calendar.css';
import { isHalfDayLeave, isWorkedDay, normalizeDuration, typeColor } from '../utils/entryType';
import { parseIntervals } from '../utils/timeEntrySyncPlanner';
import { calculateHoursWorkedFromIntervals } from '../hooks/useCalculations';
import { useTimeTracker } from '../context/TimeTrackerContext';

function CalendarView({ entries, onDateClick, onEntryClick }) {
  const [value, onChange] = useState(new Date());
  // Same break window as the rest of the app (Settings > Daily Break Start).
  const { breakStartTime } = useTimeTracker();

  // Create a map of dates to entries for quick lookup
  const entriesByDate = useMemo(() => {
    const map = {};
    entries.forEach(entry => {
      if (entry.date) {
        map[entry.date] = entry;
      }
    });
    return map;
  }, [entries]);

  // Function to get the color based on entry type
  const getEntryColor = (entry) => {
    if (!entry) return null;
    switch (entry.type) {
      case 'Regular':
      case 'Vacation':
      case 'Sick Leave':
      case 'Holiday':
      case 'Leave':
      case 'To Be Added':
        return typeColor(entry.type).color;
      default:
        return 'var(--text-primary)';
    }
  };

  // Function to get the entry summary for a date
  const getEntrySummary = (date) => {
    // Fix timezone issue by using local date components
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;
    
    const entry = entriesByDate[dateStr];
    if (!entry) return null;

    const intervals = parseIntervals(entry.intervals).filter(i => i?.in || i?.out);
    const halfDaySuffix = normalizeDuration(entry.duration) === 0.5 && entry.type !== 'Regular' ? ' (0.5d)' : '';
    if (isWorkedDay(entry) && intervals.length > 0) {
      if (intervals.some(i => i.in && !i.out)) {
        return isHalfDayLeave(entry) ? `Tracking… (0.5d)` : 'Tracking…';
      }
      if (intervals.every(i => i.in && i.out)) {
        const hours = calculateHoursWorkedFromIntervals(intervals, breakStartTime || '13:00');
        return `${hours.toFixed(2)}h${halfDaySuffix}`;
      }
      return entry.hoursWorked ? `${parseFloat(entry.hoursWorked).toFixed(2)}h${halfDaySuffix}` : `0.00h${halfDaySuffix}`;
    }

    return `${entry.type}${halfDaySuffix}`;
  };

  // Custom tile content to show entry indicators
  const tileContent = ({ date, view }) => {
    if (view === 'month') {
      // Fix timezone issue by using local date components
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;
      
      const entry = entriesByDate[dateStr];
      
      if (entry) {
        const color = getEntryColor(entry);
        const summary = getEntrySummary(date);
        
        return (
          <div className="calendar-entry-indicator" style={{ borderColor: color }}>
            <span className="calendar-entry-summary" style={{ color }}>
              {summary}
            </span>
          </div>
        );
      }
    }
    return null;
  };

  // Custom tile class for styling
  const tileClassName = ({ date, view }) => {
    if (view === 'month') {
      // Fix timezone issue by using local date components
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;
      
      const entry = entriesByDate[dateStr];
      
      if (entry) {
        return `calendar-tile-with-entry calendar-tile-${entry.type.toLowerCase().replace(' ', '-')}`;
      }
    }
    return null;
  };

  const handleDateClick = (date) => {
    // Fix timezone issue by using local date components
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateStr = `${year}-${month}-${day}`;
    
    const entry = entriesByDate[dateStr];
    
    if (entry && onEntryClick) {
      onEntryClick(entry);
    } else if (onDateClick) {
      onDateClick(dateStr);
    }
  };

  return (
    <div className="calendar-view-container">
      <div className="bento-calendar-header">
        <div className="calendar-legend">
          <div className="legend-item">
            <span className="legend-color" style={{ backgroundColor: typeColor('Regular').color }}></span>
            <span className="legend-label">Regular</span>
          </div>
          <div className="legend-item">
            <span className="legend-color" style={{ backgroundColor: typeColor('Vacation').color }}></span>
            <span className="legend-label">Vacation</span>
          </div>
          <div className="legend-item">
            <span className="legend-color" style={{ backgroundColor: typeColor('Sick Leave').color }}></span>
            <span className="legend-label">Sick Leave</span>
          </div>
          <div className="legend-item">
            <span className="legend-color" style={{ backgroundColor: typeColor('Holiday').color }}></span>
            <span className="legend-label">Holiday</span>
          </div>
          <div className="legend-item">
            <span className="legend-color" style={{ backgroundColor: typeColor('Leave').color }}></span>
            <span className="legend-label">Leave</span>
          </div>
          <div className="legend-item">
            <span className="legend-color" style={{ backgroundColor: typeColor('To Be Added').color }}></span>
            <span className="legend-label">To Be Added</span>
          </div>
        </div>
      </div>
      
      <div className="calendar-wrapper">
        <Calendar
          onChange={onChange}
          value={value}
          showFixedNumberOfWeeks={true}
          tileContent={tileContent}
          tileClassName={tileClassName}
          onClickDay={handleDateClick}
        />
      </div>
      
      <div className="calendar-info">
        <p className="calendar-help-text">
          💡 Click on a date to view or edit its time entry
        </p>
      </div>
    </div>
  );
}

export default CalendarView;
