import React, { useMemo, useState } from 'react';
import Calendar from 'react-calendar';
import 'react-calendar/dist/Calendar.css';
import { useTimeTracker } from '../context/TimeTrackerContext';
import { useTimeEntry } from '../context/TimeEntryContext';
import { useUserPreferences } from '../context/UserPreferencesContext';
import GlassSheet from './GlassSheet';
import { useSheetClose } from './ModalShell';
import AlertModal from './AlertModal';
import CustomSelect from './CustomSelect';
import '../styles/add-day-modal.css';
import { hasWorkedTimes } from '../utils/entryType';

const SAVE_UI_TIMEOUT_MS = 4000;

function SheetCancelBtn({ disabled }) {
  const close = useSheetClose();
  return (
    <button type="button" className="btn btn-secondary" onClick={close} disabled={disabled}>
      Cancel
    </button>
  );
}

function AddDayModal({ onClose }) {
  const { entries, showAlert, updateEntry } = useTimeTracker();
  const timeEntryContext = useTimeEntry();
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');
  const [dayType, setDayType] = useState('Vacation Full Day');
  const [selectedDates, setSelectedDates] = useState([]);
  const [dayNotes, setDayNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [alertModal, setAlertModal] = useState({ isOpen: false, message: '', type: 'info' });

  // A day is locked only if it has check-in/out times or is already a special day.
  // Empty placeholder entries (e.g. a past Regular day with no times) stay open.
  const isLockingEntry = (entry) => {
    if (!entry?.date) return false;
    if (entry.type && entry.type !== 'Regular') return true;
    return Array.isArray(entry.intervals) && entry.intervals.some(i => i?.in || i?.out);
  };

  // "To Be Added" marks a holiday that was worked anyway, and half-day leave
  // ("Vacation Half Day" / "Sick Leave Half Day") can be added on top of a
  // worked regular day; existing check-in/out times are preserved.
  const isToBeAdded = dayType.startsWith('To Be Added');
  const isHalfDaySelection = dayType.includes('Half');
  const canOverlayOnWorkedDay = (entry) =>
    (isToBeAdded || isHalfDaySelection) &&
    (entry.type || 'Regular') === 'Regular' &&
    hasWorkedTimes(entry);

  const existingDates = useMemo(() => {
    return new Set(entries.filter(e => isLockingEntry(e) && !canOverlayOnWorkedDay(e)).map(entry => entry.date));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, isToBeAdded, isHalfDaySelection]);

  const isWeekendDate = (date) => date.getDay() === 0 || date.getDay() === 6;

  const parseSpecialDayLabel = (label) => {
    if (label.includes('Half')) {
      const type = label.replace(' Half Day', '');
      return { type, duration: 0.5 };
    } else {
      const type = label.replace(' Full Day', '');
      return { type, duration: 1 };
    }
  };

  const formatLocalDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const sortDates = (dates) => {
    return [...dates].sort((a, b) => a.localeCompare(b));
  };

  const handleDateToggle = (date) => {
    const dateString = formatLocalDate(date);

    if (existingDates.has(dateString)) {
      showAlert(`An entry already exists for ${dateString}`, 'warning');
      return;
    }

    if (isWeekendDate(date)) return;

    setSelectedDates((currentDates) => {
      if (currentDates.includes(dateString)) {
        return currentDates.filter((selectedDate) => selectedDate !== dateString);
      }

      return sortDates([...currentDates, dateString]);
    });
  };

  const tileClassName = ({ date, view }) => {
    if (view !== 'month') return null;

    const dateString = formatLocalDate(date);
    const classes = [];

    if (selectedDates.includes(dateString)) {
      classes.push('add-day-calendar-selected');
    }

    if (existingDates.has(dateString) || isWeekendDate(date)) {
      classes.push('add-day-calendar-existing');
    }

    return classes.length > 0 ? classes.join(' ') : null;
  };

  const tileDisabled = ({ date, view }) => {
    if (view !== 'month') return false;
    return existingDates.has(formatLocalDate(date)) || isWeekendDate(date);
  };

  const handleSave = async () => {
    if (isSaving) return;

    if (!dayType || selectedDates.length === 0) {
      showAlert('Please select day type and at least one date', 'warning');
      return;
    }

    const targetDates = sortDates(selectedDates);

    const { type, duration } = parseSpecialDayLabel(dayType);

    // Check for duplicates again in case entries changed while the modal was open.
    const duplicateDates = targetDates.filter(date =>
      entries.some(e => e.date === date && isLockingEntry(e) && !canOverlayOnWorkedDay(e))
    );

    if (duplicateDates.length > 0) {
      showAlert(`Entries already exist for: ${duplicateDates.join(', ')}`, 'warning');
      return;
    }

    // Worked days keep their times and gain the "To Be Added" or half-day leave tag.
    const workedDates = targetDates.filter(date => entries.some(e => e.date === date && canOverlayOnWorkedDay(e)));
    const blankDates = targetDates.filter(date => !workedDates.includes(date));

    const timestamp = new Date().toISOString();
    const newEntries = blankDates.map(date => ({
      date,
      type: type,
      duration: duration,
      intervals: [],
      notes: dayNotes,
      lastModified: timestamp,
      hoursWorked: 0,
      extraHours: 0,
      extraHoursWithFactor: 0,
      hoursSpentOutside: 0
    }));

    // Save using unified save mechanism. Entries are written to this device first; the cloud
    // sync can keep retrying in the background, so the modal stops waiting after a few seconds
    // (as Edit Entry does) instead of sitting on "Adding...".
    // All saves start together so every day is written to the device right away, before any
    // cloud request is awaited; only then is it safe to stop waiting on the uploads.
    const saveAll = () => Promise.all([
      ...newEntries.map(entry => timeEntryContext.saveTimeEntriesData(entry, showAlert)),
      ...workedDates.map(date => {
        const existing = entries.find(e => e.date === date);
        return updateEntry(date, {
          type,
          duration,
          intervals: existing.intervals,
          notes: dayNotes || existing.notes,
        });
      }),
    ]);
    try {
      setIsSaving(true);
      await Promise.race([saveAll(), new Promise(resolve => setTimeout(resolve, SAVE_UI_TIMEOUT_MS))]);
    } catch (saveError) {
      console.error('[Save] Failed to save special day:', saveError);
      showAlert('Some special days may have been saved locally only. Please refresh when online.', 'warning');
      setIsSaving(false);
      return;
    }

    const dayLabel = targetDates.length === 1 ? targetDates[0] : targetDates.join(', ');
    showAlert(`${dayType} added for ${targetDates.length} day${targetDates.length > 1 ? 's' : ''}: ${dayLabel}`, 'success');
    setTimeout(() => {
      onClose();
    }, 1500);
  };

  return (
    <>
      <GlassSheet onClose={onClose} title="Request Time Off / Add Day" contentClassName="add-day-modal" showCloseButton={!isRedesigned}>
        <div className="modal-header">
          <h2>{isRedesigned ? 'Add Day / Time Off' : 'Request Time Off / Add Day'}</h2>
        </div>
        <div className="modal-body bento-modal-grid" style={{ display: 'grid' }}>
          
          {/* Day Type Selection */}
          <div className="bento-modal-card full-width" style={{ gridColumn: 'span 2' }}>
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-umbrella-beach tt-modal-label-icon" aria-hidden="true" />Day Type</>
              ) : '🏖️ Day Type'}
            </div>
            <CustomSelect
              id="add-day-type-select"
              name="dayType"
              value={dayType}
              onChange={(e) => {
                const nextDayType = e.target.value;
                setDayType(nextDayType);
                const nextAllowsWorked = nextDayType.startsWith('To Be Added') || nextDayType.includes('Half');
                setSelectedDates((currentDates) =>
                  currentDates.filter((dateStr) => {
                    const entry = entries.find((item) => item.date === dateStr);
                    if (!entry || !isLockingEntry(entry)) return true;
                    return nextAllowsWorked && (entry.type || 'Regular') === 'Regular' && hasWorkedTimes(entry);
                  })
                );
              }}
              options={[
                { label: 'Vacation Full Day', value: 'Vacation Full Day' },
                { label: 'Vacation Half Day', value: 'Vacation Half Day' },
                { label: 'Sick Leave Full Day', value: 'Sick Leave Full Day' },
                { label: 'Sick Leave Half Day', value: 'Sick Leave Half Day' },
                { label: 'Holiday Full Day', value: 'Holiday Full Day' },
                { label: 'Leave Full Day', value: 'Leave Full Day' },
                { label: 'To Be Added Full Day', value: 'To Be Added Full Day' }
              ]}
              className="bento-modal-card-input"
            />
          </div>

          {/* Calendar Selection (Full width for legibility) */}
          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-calendar-days tt-modal-label-icon" aria-hidden="true" />Select Dates</>
              ) : '📅 Select Dates'}
            </div>
            <div
              className={isRedesigned ? 'tt-calendar-wrap' : undefined}
              style={isRedesigned ? undefined : { background: 'rgba(0,0,0,0.2)', padding: '16px', borderRadius: '16px', marginBottom: '16px' }}
            >
              <Calendar
                className="add-day-calendar bento-calendar"
                onClickDay={handleDateToggle}
                tileClassName={tileClassName}
                tileDisabled={tileDisabled}
              />
            </div>
            
            <div className="bento-modal-card-label" style={isRedesigned ? { marginTop: '14px' } : undefined}>
              {isRedesigned ? (
                <><i className="fa-solid fa-check-double tt-modal-label-icon" aria-hidden="true" />Selected Dates ({selectedDates.length})</>
              ) : `🎯 Selected Dates (${selectedDates.length})`}
            </div>
            <div className="selected-dates-summary" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {selectedDates.length > 0 ? (
                selectedDates.map((date) => (
                  <button
                    type="button"
                    key={date}
                    className={`selected-date-chip${isRedesigned ? ' tt-date-chip tt-mono' : ''}`}
                    onClick={() => setSelectedDates((currentDates) => currentDates.filter((selectedDate) => selectedDate !== date))}
                    title={`Remove ${date}`}
                    style={isRedesigned ? undefined : { background: 'rgba(16, 185, 129, 0.2)', color: 'var(--color-success)', border: '1px solid rgba(16, 185, 129, 0.4)', borderRadius: '16px', padding: '6px 12px', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {isRedesigned ? (
                      <>{date} <i className="fa-solid fa-xmark" aria-hidden="true" /></>
                    ) : `${date} ✕`}
                  </button>
                ))
              ) : (
                <span className="selected-dates-empty" style={{ fontSize: '0.9rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>No dates selected</span>
              )}
            </div>
          </div>

          {/* Notes (Moved to the bottom) */}
          <div className="bento-modal-card full-width" style={{ gridColumn: 'span 2' }}>
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-note-sticky tt-modal-label-icon" aria-hidden="true" />Notes (optional)</>
              ) : '📝 Notes (optional)'}
            </div>
            <textarea
              className="bento-modal-card-input"
              placeholder="Add notes..."
              rows="2"
              value={dayNotes}
              onChange={(e) => setDayNotes(e.target.value)}
              style={{ resize: 'none' }}
            />
          </div>

        </div>

        <div className="modal-footer">
          <SheetCancelBtn disabled={isSaving} />
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Adding...' : `Add ${selectedDates.length === 1 ? 'Day' : 'Days'}`}
          </button>
        </div>
      </GlassSheet>

      <AlertModal
        isOpen={alertModal.isOpen}
        message={alertModal.message}
        type={alertModal.type}
        onClose={() => setAlertModal({ isOpen: false, message: '', type: 'info' })}
      />
    </>
  );
}

export default AddDayModal;
