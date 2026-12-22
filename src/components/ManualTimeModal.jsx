import React, { useState } from 'react';
import { useTimeTracker } from '../context/TimeTrackerContext';
import { useTimeEntry } from '../context/TimeEntryContext';
import { useUserPreferences } from '../context/UserPreferencesContext';
import ModalShell, { useSheetClose } from './ModalShell';
import ConfirmModal from './ConfirmModal';
import CustomSelect from './CustomSelect';
import { formatTimeTyping, handleTimeKeyDown, normalizeTimeOnBlur } from '../utils/timeInput';
import '../styles/manual-time-modal.css';

function ManualCancelBtn() {
  const close = useSheetClose();
  return (
    <button type="button" className="btn-secondary bento-modal-btn-outline" onClick={close}>
      Cancel
    </button>
  );
}

function ManualTimeModal({ mode, onClose }) {
  const { setEntries, entries, formatDate, getCurrentPeriod, updateEntry, setConfirmModal, confirmModal, showAlert } = useTimeTracker();
  const { saveTimeEntriesData } = useTimeEntry();
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');
  const [applyMode, setApplyMode] = useState('today');
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date()));
  const [timeValue, setTimeValue] = useState('');

  const handleSave = async () => {
    const dateToUse = applyMode === 'today' ? formatDate(new Date()) : selectedDate;

    if (!timeValue) {
      setConfirmModal({
        isOpen: true,
        title: 'Missing Time',
        message: 'Please enter a time',
        type: 'warning',
        confirmText: 'OK',
        showCancel: false,
        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false }))
      });
      return;
    }

    // Ensure time has seconds
    const timeWithSeconds = timeValue.split(':').length === 2 ? timeValue + ':00' : timeValue;

    // Check if date is in current period
    const currentPeriod = getCurrentPeriod();
    if (currentPeriod) {
      const periodStart = currentPeriod.start_date || currentPeriod.start;
      const periodEnd = currentPeriod.end_date || currentPeriod.end;

      if (dateToUse < periodStart || dateToUse > periodEnd) {
        const proceed = window.confirm(`Warning: ${dateToUse} is outside the current period (${currentPeriod.label}). Do you want to continue?`);
        if (!proceed) return;
      }
    }

    const existingEntry = entries.find(e => e.date === dateToUse);

    if (mode === 'checkIn') {
      if (existingEntry) {
        const lastInterval = existingEntry.intervals?.[existingEntry.intervals.length - 1];
        if (lastInterval && !lastInterval.out) {
          setConfirmModal({
            isOpen: true,
            title: 'Already Checked In',
            message: 'You are already checked in. Please check out first.',
            type: 'info',
            confirmText: 'OK',
            showCancel: false,
            onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false }))
          });
          return;
        }

        // Add new check-in interval
        await updateEntry(dateToUse, {
          intervals: [...existingEntry.intervals, { in: timeWithSeconds, out: null }]
        });
      } else {
        // Create new entry with proper structure
        const newEntry = {
          date: dateToUse,
          type: 'Regular',
          intervals: [{ in: timeWithSeconds, out: null }],
          lastModified: new Date().toISOString(),
          hoursWorked: 0,
          extraHours: 0,
          extraHoursWithFactor: 0,
          hoursSpentOutside: 0
        };

        // Update entries locally first
        const updatedEntries = [newEntry, ...entries.filter(e => e.date !== dateToUse)];
        setEntries(updatedEntries);

        // Save to Supabase with retry logic
        await saveTimeEntriesData(newEntry, showAlert);
      }
      setConfirmModal({
        isOpen: true,
        title: isRedesigned ? 'Manually Checked In' : '✓ Manually Checked In Successfully',
        message: `Manually checked in at ${timeWithSeconds} on ${dateToUse}`,
        type: 'success',
        confirmText: 'OK',
        showCancel: false,
        onConfirm: () => {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          onClose();
        }
      });
      return;
    } else {
      // Check out
      if (!existingEntry || !existingEntry.intervals?.length) {
        setConfirmModal({
          isOpen: true,
          title: 'No Active Check-In Found',
          message: 'No active check-in found for this date.',
          type: 'warning',
          confirmText: 'OK',
          showCancel: false,
          onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false }))
        });
        return;
      }
      const lastInterval = existingEntry.intervals[existingEntry.intervals.length - 1];
      if (lastInterval.out) {
        setConfirmModal({
          isOpen: true,
          title: 'Already Checked Out',
          message: 'You are already checked out. Check in again to start a new session.',
          type: 'info',
          confirmText: 'OK',
          showCancel: false,
          onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false }))
        });
        return;
      }

      // Update last interval with check-out time
      const updatedIntervals = existingEntry.intervals.map((interval, idx) =>
        idx === existingEntry.intervals.length - 1
          ? { ...interval, out: timeWithSeconds }
          : interval
      );

      await updateEntry(dateToUse, {
        intervals: updatedIntervals
      });

      setConfirmModal({
        isOpen: true,
        title: isRedesigned ? 'Manually Checked Out' : '✓ Manually Checked Out Successfully',
        message: `Manually checked out at ${timeWithSeconds} on ${dateToUse}`,
        type: 'success',
        confirmText: 'OK',
        showCancel: false,
        onConfirm: () => {
          setConfirmModal(prev => ({ ...prev, isOpen: false }));
          onClose();
        }
      });
      return;
    }
  };

  return (
    <>
      <ModalShell onClose={onClose} closeOnOverlay={false} contentClassName="manual-time-modal">
        <div className="modal-header">
          <h2>{mode === 'checkIn' ? 'Manual Check In' : 'Manual Check Out'}</h2>
        </div>
        <div className="modal-body bento-modal-grid">
          
          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-calendar-day tt-modal-label-icon" aria-hidden="true" />Apply For</>
              ) : '📅 Apply For'}
            </div>
            <CustomSelect
              id="apply-mode-select"
              name="applyMode"
              value={applyMode}
              onChange={(e) => setApplyMode(e.target.value)}
              options={[
                { label: `Today (${formatDate(new Date())})`, value: 'today' },
                { label: 'Specific date', value: 'date' }
              ]}
              className="bento-modal-card-input"
            />
          </div>

          {applyMode === 'date' && (
            <div className="bento-modal-card full-width">
              <div className="bento-modal-card-label">
                {isRedesigned ? (
                  <><i className="fa-solid fa-calendar-days tt-modal-label-icon" aria-hidden="true" />Select Date</>
                ) : '🗓️ Select Date'}
              </div>
              <input
                type="date"
                className="bento-modal-card-input"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            </div>
          )}

          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-clock tt-modal-label-icon" aria-hidden="true" />Time (HH:MM:SS)</>
              ) : '⏱️ Time (HH:MM:SS)'}
            </div>
            <input
              type="text"
              inputMode="numeric"
              placeholder="HH:MM:SS"
              className={`bento-modal-card-input${isRedesigned ? ' tt-mono' : ''}`}
              value={timeValue || ''}
              onChange={(e) => setTimeValue(formatTimeTyping(e.target.value))}
              onKeyDown={(e) => handleTimeKeyDown(e, timeValue || '', setTimeValue)}
              onBlur={(e) => {
                const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                if (res) setTimeValue(res);
              }}
              style={{ fontSize: '1.25rem', padding: isRedesigned ? '14px 16px' : '20px', width: '100%', boxSizing: 'border-box', textAlign: 'center' }}
            />
          </div>

        </div>

        <div className="modal-footer">
          <ManualCancelBtn />
          <button type="button" className="btn-primary bento-modal-btn-glow" onClick={handleSave}>Save Time</button>
        </div>
      </ModalShell>
    </>
  );
}

export default ManualTimeModal;
