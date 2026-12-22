import React, { useState } from 'react';
import { useTimeTracker } from '../context/TimeTrackerContext';
import { applyBreakToIntervals } from '../hooks/useCalculations';
import ModalShell, { useSheetClose } from './ModalShell';
import AlertModal from './AlertModal';
import { formatTimeTyping, handleTimeKeyDown, normalizeTimeOnBlur } from '../utils/timeInput';
import '../styles/add-break-modal.css';

function BreakCancelBtn() {
  const close = useSheetClose();
  return (
    <button type="button" className="btn-secondary bento-modal-btn-outline" onClick={close}>
      Cancel
    </button>
  );
}

function AddBreakModal({ onClose }) {
  const { entries, formatDate, updateEntry } = useTimeTracker();
  const [selectedDate, setSelectedDate] = useState(formatDate(new Date()));
  const [breakStart, setBreakStart] = useState('');
  const [breakEnd, setBreakEnd] = useState('');
  const [breakNotes, setBreakNotes] = useState('');
  const [alertModal, setAlertModal] = useState({ isOpen: false, message: '', type: 'info' });

  const showAlert = (message, type = 'info') => {
    setAlertModal({ isOpen: true, message, type });
  };

  const handleSave = async () => {
    if (!breakStart || !breakEnd) {
      showAlert('Please enter both break start and end times', 'warning');
      return;
    }

    if (breakStart >= breakEnd) {
      showAlert('Break end time must be after start time', 'warning');
      return;
    }

    const entry = entries.find(e => e.date === selectedDate);
    
    if (!entry) {
      showAlert('No check-in/out found for this date. Please add working hours first.', 'warning');
      return;
    }

    if (!entry.intervals || entry.intervals.length === 0) {
      showAlert('No working hours found for this date. Please add check-in/out times first.', 'warning');
      return;
    }

    // Ensure times have seconds
    const breakStartWithSeconds = breakStart.split(':').length === 2 ? breakStart + ':00' : breakStart;
    const breakEndWithSeconds = breakEnd.split(':').length === 2 ? breakEnd + ':00' : breakEnd;

    // Apply break into work intervals
    const updatedIntervals = applyBreakToIntervals(
      entry.intervals,
      breakStartWithSeconds,
      breakEndWithSeconds
    );

    await updateEntry(selectedDate, {
      intervals: updatedIntervals
    });

    showAlert(`Break added for ${selectedDate}`, 'success');
    setTimeout(() => {
      onClose();
    }, 1500);
  };

  return (
    <>
      <ModalShell onClose={onClose} closeOnOverlay={false} contentClassName="add-break-modal" title="Add Break">
        <div className="modal-header">
          <h2>Add Break</h2>
        </div>
        <div className="modal-body bento-modal-grid">
          
          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">📅 Date</div>
            <input
              type="date"
              className="bento-modal-card-input"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>

          <div className="bento-modal-card">
            <div className="bento-modal-card-label">☕ Break Start</div>
            <input
              type="text"
              inputMode="numeric"
              placeholder="HH:MM:SS"
              className="bento-modal-card-input"
              value={breakStart || ''}
              onChange={(e) => setBreakStart(formatTimeTyping(e.target.value))}
              onKeyDown={(e) => handleTimeKeyDown(e, breakStart || '', setBreakStart)}
              onBlur={(e) => {
                const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                if (res) setBreakStart(res);
              }}
              style={{ textAlign: 'center' }}
            />
          </div>

          <div className="bento-modal-card">
            <div className="bento-modal-card-label">✅ Break End</div>
            <input
              type="text"
              inputMode="numeric"
              placeholder="HH:MM:SS"
              className="bento-modal-card-input"
              value={breakEnd || ''}
              onChange={(e) => setBreakEnd(formatTimeTyping(e.target.value))}
              onKeyDown={(e) => handleTimeKeyDown(e, breakEnd || '', setBreakEnd)}
              onBlur={(e) => {
                const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                if (res) setBreakEnd(res);
              }}
              style={{ textAlign: 'center' }}
            />
          </div>

          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">📝 Notes</div>
            <input
              type="text"
              className="bento-modal-card-input"
              placeholder="e.g. Lunch"
              value={breakNotes}
              onChange={(e) => setBreakNotes(e.target.value)}
            />
          </div>
          
        </div>
        <div className="modal-footer">
          <BreakCancelBtn />
          <button className="btn-primary bento-modal-btn-glow" onClick={handleSave}>
            Save Break
          </button>
        </div>
      </ModalShell>
      {alertModal.isOpen && (
        <AlertModal
          message={alertModal.message}
          type={alertModal.type}
          onClose={() => setAlertModal({ ...alertModal, isOpen: false })}
        />
      )}
    </>
  );
}

export default AddBreakModal;
