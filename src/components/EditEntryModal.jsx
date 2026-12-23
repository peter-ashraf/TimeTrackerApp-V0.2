import React, { useState } from 'react';
import { useTimeTracker } from '../context/TimeTrackerContext';
import { useUserPreferences } from '../context/UserPreferencesContext';
import ModalShell, { useSheetClose } from './ModalShell';
import CustomSelect from './CustomSelect';
import AlertModal from './AlertModal';
import { formatTimeTyping, handleTimeKeyDown, normalizeTimeOnBlur } from '../utils/timeInput';
import '../styles/edit-entry-modal.css';

function EditCancelBtn() {
  const close = useSheetClose();
  return (
    <button type="button" className="btn-secondary bento-modal-btn-outline" onClick={close}>
      Cancel
    </button>
  );
}

function EditEntryModal({ entry, onClose }) {
  const { updateEntry } = useTimeTracker();
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');
  const activeSaveRef = React.useRef(0);
  const SAVE_UI_TIMEOUT_MS = 10000;

  // Track if user made any modifications
  const [hasModifications, setHasModifications] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [alertModal, setAlertModal] = useState({
    isOpen: false,
    title: 'Alert',
    message: '',
    type: 'info',
    closeParentOnClose: false
  });

  // ✅ Convert HH:MM:SS to display format (keep seconds)
  const formatTimeForDisplay = (time) => {
    if (!time) return '';
    // If already HH:MM:SS, return as-is
    if (time.split(':').length === 3) return time;
    // If HH:MM, add :00
    return time + ':00';
  };

  const parseRawIntervals = (raw) => {
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return [];
      }
    }
    return [];
  };

  const [editedEntry, setEditedEntry] = useState({
    ...entry,
    intervals: parseRawIntervals(entry.intervals).map(interval => ({
      in: formatTimeForDisplay(interval.in),
      out: formatTimeForDisplay(interval.out)
    }))
  });

  // Track modifications
  React.useEffect(() => {
    const originalEntry = {
      ...entry,
      intervals: parseRawIntervals(entry.intervals).map(interval => ({
        in: formatTimeForDisplay(interval.in),
        out: formatTimeForDisplay(interval.out)
      }))
    };

    const hasChanges = JSON.stringify(editedEntry) !== JSON.stringify(originalEntry);
    setHasModifications(hasChanges);
  }, [entry, editedEntry]);

  // ✅ Validate time format HH:MM:SS
  const isValidTime = (timeStr) => {
    if (!timeStr) return true; // Empty is valid (optional)

    const timeRegex = /^([0-1][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])$/;
    return timeRegex.test(timeStr);
  };

  // ✅ Handle time picker input (now returns HH:MM(::SS) properly)
  const handleTimePickerChange = (index, field, value) => {
    // value from time picker is already valid HH:MM or HH:MM:SS
    const newIntervals = [...editedEntry.intervals];
    newIntervals[index] = { ...newIntervals[index], [field]: value };
    setEditedEntry({ ...editedEntry, intervals: newIntervals });
  };
  const showValidationError = (title, message, type = 'warning') => {
    setAlertModal({
      isOpen: true,
      title,
      message,
      type,
      closeParentOnClose: false
    });
  };

  // ✅ Show success modal
  const showSuccessModal = () => {
    setAlertModal({
      isOpen: true,
      title: 'Success',
      message: 'Entry updated successfully!',
      type: 'success',
      closeParentOnClose: true
    });
  };

  const showLocalSaveFallbackModal = () => {
    setAlertModal({
      isOpen: true,
      title: 'Saved Locally',
      message: 'Your edit was saved in the app. Cloud sync is taking longer than expected and will continue in the background.',
      type: 'warning',
      closeParentOnClose: true
    });
  };

  const closeAlertModal = () => {
    const shouldCloseParent = alertModal.closeParentOnClose;
    setAlertModal({
      isOpen: false,
      title: 'Alert',
      message: '',
      type: 'info',
      closeParentOnClose: false
    });

    if (shouldCloseParent) {
      onClose();
    }
  };

  // ✅ Handle manual text input (expects HH:MM:SS)
  const handleIntervalChange = (index, field, value) => {
    const newIntervals = [...editedEntry.intervals];
    newIntervals[index] = { ...newIntervals[index], [field]: value };
    setEditedEntry({ ...editedEntry, intervals: newIntervals });
  };

  const addInterval = () => {
    setEditedEntry({
      ...editedEntry,
      intervals: [...editedEntry.intervals, { in: '', out: '' }]
    });
  };

  const removeInterval = (index) => {
    const newIntervals = editedEntry.intervals.filter((_, i) => i !== index);
    setEditedEntry({ ...editedEntry, intervals: newIntervals });
  };

  const handleSave = async () => {
    if (isSaving) return;

    // Check if user made any modifications
    if (!hasModifications) {
      showValidationError(
        isRedesigned ? 'No Changes Made' : 'ℹ️ No Changes Made',
        'No modifications were made to this entry.\n\nMake some changes or click Cancel to close.',
        'warning'
      );
      return;
    }

    // ✅ Validate all time formats
    for (let i = 0; i < editedEntry.intervals.length; i++) {
      const interval = editedEntry.intervals[i];

      if (interval.in && !isValidTime(interval.in)) {
        showValidationError(
          isRedesigned ? 'Invalid Time Format' : '⚠️ Invalid Time Format',
          `Invalid check-in time format in Interval ${i + 1}.\n\nUse HH:MM:SS format (e.g., 08:30:00)`,
          'warning'
        );
        return;
      }

      if (interval.out && !isValidTime(interval.out)) {
        showValidationError(
          isRedesigned ? 'Invalid Time Format' : '⚠️ Invalid Time Format',
          `Invalid check-out time format in Interval ${i + 1}.\n\nUse HH:MM:SS format (e.g., 17:45:30)`,
          'warning'
        );
        return;
      }

      // ✅ Validate check-out after check-in
      if (interval.in && interval.out && interval.in >= interval.out) {
        showValidationError(
          isRedesigned ? 'Invalid Time Logic' : '⚠️ Invalid Time Logic',
          `Check-out time must be after check-in time in Interval ${i + 1}.\n\nPlease correct the time values.`,
          'danger'
        );
        return;
      }
    }

    // ✅ Clean up intervals (remove empty ones and convert empty strings to null)
    const validIntervals = editedEntry.intervals
      .filter(interval => interval.in || interval.out) // Remove completely empty intervals
      .map(interval => ({
        ...interval,
        in: interval.in || null, // Convert empty strings to null
        out: interval.out || null  // Convert empty strings to null
      }));

    if (editedEntry.type === 'Regular' && validIntervals.length === 0) {
      showValidationError(
        isRedesigned ? 'Missing Time Data' : '⚠️ Missing Time Data',
        'Regular day must have at least one time interval.\n\nPlease add check-in and check-out times.',
        'warning'
      );
      return;
    }

    // Update entry with all modified fields
    try {
      const saveAttempt = activeSaveRef.current + 1;
      activeSaveRef.current = saveAttempt;
      setIsSaving(true);
      const saveResult = await Promise.race([
        updateEntry(entry.date, {
          type: editedEntry.type,
          intervals: validIntervals,
          duration: editedEntry.duration,
          notes: editedEntry.notes,
          doubleHours: editedEntry.doubleHours
        }),
        new Promise(resolve => {
          setTimeout(() => {
            resolve({ success: true, savedTo: 'local', timedOut: true });
          }, SAVE_UI_TIMEOUT_MS);
        })
      ]);

      if (activeSaveRef.current !== saveAttempt) return;

      setIsSaving(false);
      if (saveResult?.timedOut) {
        showLocalSaveFallbackModal();
      } else if (saveResult?.success === false && saveResult?.savedTo !== 'local') {
        showValidationError('Save Failed', 'Failed to save changes. Please try again.', 'danger');
      } else {
        showSuccessModal();
      }
    } catch (error) {
      console.error('[Update] Failed to update entry:', error);
      showValidationError('Save Failed', 'Failed to save changes. Please try again.', 'danger');
      setIsSaving(false);
    }
  };

  if (isRedesigned) {
    const showIntervals =
      editedEntry.type === 'Regular' ||
      editedEntry.type === 'To Be Added' ||
      (Number(editedEntry.duration) === 0.5 &&
        (editedEntry.type === 'Vacation' || editedEntry.type === 'Sick Leave'));

    const typeOptions = [
      { label: 'Regular', value: 'Regular' },
      { label: 'Vacation', value: 'Vacation' },
      { label: 'Sick Leave', value: 'Sick Leave' },
      { label: 'Holiday', value: 'Holiday' },
      { label: 'Leave', value: 'Leave' },
      { label: 'To Be Added', value: 'To Be Added' },
    ];

    const durationOptions = [
      { label: 'Half Day', value: 0.5 },
      { label: 'Full Day', value: 1 },
    ];

    const renderIntervalsBlock = () => (
      <div className="tt-eem-intervals">
        {editedEntry.intervals.map((interval, index) => {
          const isFirst = index === 0;
          const hasSubsequent = index < editedEntry.intervals.length - 1;
          const firstLabel = isFirst ? 'Check In' : 'Resume';
          const secondLabel = hasSubsequent ? 'Break Start' : 'Check Out';
          const sessionTitle = editedEntry.intervals.length > 1 ? `Session ${index + 1}` : null;
          const prevInterval = index > 0 ? editedEntry.intervals[index - 1] : null;
          const showBreakIndicator = prevInterval && (prevInterval.out || interval.in);

          return (
            <React.Fragment key={index}>
              {showBreakIndicator && (
                <div className="tt-eem-break-chip tt-mono">
                  <i className="fa-solid fa-mug-hot" aria-hidden="true" />
                  <span>Break {prevInterval.out || '…'} → {interval.in || '…'}</span>
                </div>
              )}
              <div className="tt-eem-session">
                {(sessionTitle || editedEntry.intervals.length > 1) && (
                  <div className="tt-eem-session-head">
                    <span className="tt-eem-session-title">{sessionTitle || 'Working Hours'}</span>
                    {editedEntry.intervals.length > 1 && (
                      <button
                        type="button"
                        className="tt-eem-remove-btn"
                        onClick={() => removeInterval(index)}
                        title="Remove interval"
                        aria-label="Remove interval"
                      >
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
                <div className="tt-eem-pair">
                  <div className="tt-eem-col">
                    <label className="tt-eem-sublabel">{firstLabel}</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9:]*"
                      autoComplete="off"
                      placeholder="HH:MM:SS"
                      className="tt-eem-input tt-mono"
                      value={interval.in || ''}
                      onChange={(e) => handleTimePickerChange(index, 'in', formatTimeTyping(e.target.value))}
                      onKeyDown={(e) => handleTimeKeyDown(e, interval.in || '', (next) => handleTimePickerChange(index, 'in', next))}
                      onBlur={(e) => {
                        const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                        if (res) handleTimePickerChange(index, 'in', res);
                      }}
                    />
                  </div>
                  <div className="tt-eem-col">
                    <label className="tt-eem-sublabel">{secondLabel}</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9:]*"
                      autoComplete="off"
                      placeholder="HH:MM:SS"
                      className="tt-eem-input tt-mono"
                      value={interval.out || ''}
                      onChange={(e) => handleTimePickerChange(index, 'out', formatTimeTyping(e.target.value))}
                      onKeyDown={(e) => handleTimeKeyDown(e, interval.out || '', (next) => handleTimePickerChange(index, 'out', next))}
                      onBlur={(e) => {
                        const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                        if (res) handleTimePickerChange(index, 'out', res);
                      }}
                    />
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <button type="button" className="tt-eem-add-break" onClick={addInterval}>
          <i className="fa-solid fa-plus" aria-hidden="true" />
          <span>Add Break Interval</span>
        </button>
      </div>
    );

    return (
      <>
        <ModalShell
          onClose={onClose}
          closeOnOverlay={false}
          title="Edit Entry"
          contentClassName={`edit-entry-modal tt-eem tt-eem--${appStyle}`}
          showCloseButton={false}
        >
          {/* Header varies structurally per style */}
          {appStyle === 'daybreak' ? (
            <div className="tt-eem-db-nav">
              <button type="button" className="tt-eem-db-nav-btn is-cancel" onClick={onClose}>
                Cancel
              </button>
              <div className="tt-eem-db-nav-center">
                <h2 className="tt-eem-db-title">Edit Entry</h2>
                <div className="tt-eem-db-sub tt-mono">{entry.date}</div>
              </div>
              <button
                type="button"
                className="tt-eem-db-nav-btn is-save"
                onClick={handleSave}
                disabled={isSaving}
              >
                {isSaving ? 'Saving…' : 'Save'}
              </button>
            </div>
          ) : appStyle === 'atelier' ? (
            <div className="tt-eem-at-head">
              <div>
                <div className="tt-eem-at-eyebrow tt-mono">SHIFT RECORD · {entry.date}</div>
                <h2 className="tt-eem-at-title">Edit Entry</h2>
              </div>
              <button type="button" className="tt-eem-close-icon" onClick={onClose} aria-label="Close">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          ) : appStyle === 'sage' ? (
            <div className="tt-eem-sg-head">
              <div>
                <span className="tt-eem-sg-pill tt-mono">{entry.date}</span>
                <h2 className="tt-eem-sg-title">Edit Entry</h2>
              </div>
              <button type="button" className="tt-eem-close-icon" onClick={onClose} aria-label="Close">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="tt-eem-sl-head">
              <div className="tt-eem-sl-head-left">
                <span className="tt-eem-sl-tag tt-mono">EDIT // {entry.date}</span>
                <h2 className="tt-eem-sl-title">Edit Entry</h2>
              </div>
              <button type="button" className="tt-eem-close-icon" onClick={onClose} aria-label="Close">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Body */}
          <div className="tt-eem-body">
            <div className="tt-eem-section">
              <div className="tt-eem-section-label">Entry Type</div>
              <div className="tt-eem-group">
                <CustomSelect
                  id="entry-type-select"
                  name="type"
                  value={editedEntry.type || 'Regular'}
                  onChange={(e) => setEditedEntry({ ...editedEntry, type: e.target.value })}
                  options={typeOptions}
                  className="tt-eem-select"
                />
              </div>
            </div>

            {showIntervals && (
              <div className="tt-eem-section">
                <div className="tt-eem-section-label">Time Intervals</div>
                <div className="tt-eem-group">{renderIntervalsBlock()}</div>
              </div>
            )}

            {editedEntry.type !== 'Regular' && (
              <div className="tt-eem-section">
                <div className="tt-eem-section-label">Duration</div>
                <div className="tt-eem-group">
                  <CustomSelect
                    id="entry-duration-select"
                    name="duration"
                    value={Number(editedEntry.duration) || 1}
                    onChange={(e) => setEditedEntry({ ...editedEntry, duration: parseFloat(e.target.value) })}
                    options={durationOptions}
                    className="tt-eem-select"
                  />
                </div>
              </div>
            )}

            <div className="tt-eem-section">
              <div className="tt-eem-section-label">Notes</div>
              <div className="tt-eem-group">
                <textarea
                  className="tt-eem-textarea"
                  placeholder="Add notes..."
                  rows="3"
                  value={editedEntry.notes || ''}
                  onChange={(e) => setEditedEntry({ ...editedEntry, notes: e.target.value })}
                />
              </div>
            </div>
          </div>

          {/* Footer (Atelier, Sage, Slate; Daybreak uses iOS top nav bar) */}
          {appStyle !== 'daybreak' && (
            <div className="tt-eem-foot">
              <button type="button" className="tt-eem-btn is-cancel" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="tt-eem-btn is-save"
                onClick={handleSave}
                disabled={isSaving}
              >
                {isSaving ? 'Saving…' : appStyle === 'slate' ? 'SAVE' : 'Save Changes'}
              </button>
            </div>
          )}
        </ModalShell>
        <AlertModal
          isOpen={alertModal.isOpen}
          title={alertModal.title}
          message={alertModal.message}
          type={alertModal.type}
          onClose={closeAlertModal}
        />
      </>
    );
  }

  return (
    <>
    <ModalShell
      onClose={onClose}
      closeOnOverlay={false}
      title={undefined}
      contentClassName="edit-entry-modal"
      showCloseButton={false}
    >
      <div className="modal-header">
        <h2>{`Edit Entry: ${entry.date}`}</h2>
      </div>
      <div className="modal-body bento-modal-grid">
        
        {/* Entry Type */}
        <div className="bento-modal-card full-width">
          <div className="bento-modal-card-label">
            {isRedesigned ? (
              <><i className="fa-solid fa-folder-open tt-modal-label-icon" aria-hidden="true" />Entry Type</>
            ) : '📁 Entry Type'}
          </div>
          <CustomSelect
            id="entry-type-select"
            name="type"
            value={editedEntry.type || 'Regular'}
            onChange={(e) => setEditedEntry({ ...editedEntry, type: e.target.value })}
            options={[
              { label: 'Regular', value: 'Regular' },
              { label: 'Vacation', value: 'Vacation' },
              { label: 'Sick Leave', value: 'Sick Leave' },
              { label: 'Holiday', value: 'Holiday' },
              { label: 'Leave', value: 'Leave' },
              { label: 'To Be Added', value: 'To Be Added' }
            ]}
            className="bento-modal-card-input"
          />
        </div>

        {(editedEntry.type === 'Regular' ||
          editedEntry.type === 'To Be Added' ||
          (Number(editedEntry.duration) === 0.5 &&
            (editedEntry.type === 'Vacation' || editedEntry.type === 'Sick Leave'))) && (
          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-clock tt-modal-label-icon" aria-hidden="true" />Time Intervals</>
              ) : '⏱️ Time Intervals'}
            </div>
            <div className="tt-intervals-stack" style={{ display: 'flex', flexDirection: 'column', gap: isRedesigned ? '12px' : '16px' }}>
              {editedEntry.intervals.map((interval, index) => {
                const isFirst = index === 0;
                const hasSubsequent = index < editedEntry.intervals.length - 1;
                const firstLabel = isRedesigned
                  ? (isFirst ? 'Check In' : 'Resume')
                  : (isFirst ? 'Check In' : 'Resume Work (Check In)');
                const secondLabel = isRedesigned
                  ? (hasSubsequent ? 'Break Start' : 'Check Out')
                  : (hasSubsequent ? 'Check Out (Break Start)' : 'Check Out');
                const sessionTitle = editedEntry.intervals.length > 1 ? `Work Session ${index + 1}` : 'Working Hours';

                const prevInterval = index > 0 ? editedEntry.intervals[index - 1] : null;
                const showBreakIndicator = prevInterval && (prevInterval.out || interval.in);

                return (
                  <React.Fragment key={index}>
                    {showBreakIndicator && (
                      <div
                        className={isRedesigned ? 'tt-break-pill tt-mono' : undefined}
                        style={isRedesigned ? undefined : {
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          fontSize: '0.8rem',
                          color: 'var(--accent-cyan)',
                          padding: '4px 12px',
                          background: 'rgba(0, 240, 255, 0.05)',
                          borderRadius: '999px',
                          alignSelf: 'center',
                          fontWeight: 600
                        }}
                      >
                        <i className="fa-solid fa-mug-hot" aria-hidden="true"></i>
                        <span>Break: {prevInterval.out || '…'} &rarr; {interval.in || '…'}</span>
                      </div>
                    )}
                    <div
                      className={isRedesigned ? 'bento-modal-card tt-interval-card' : 'bento-modal-card'}
                      style={{ padding: isRedesigned ? '12px' : '16px', position: 'relative' }}
                    >
                      {editedEntry.intervals.length > 1 && (
                        <div
                          className={isRedesigned ? 'tt-session-title' : undefined}
                          style={isRedesigned ? undefined : { fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '10px' }}
                        >
                          {sessionTitle}
                        </div>
                      )}
                      
                      <div style={{ display: 'flex', gap: '12px', width: '100%' }}>
                        {/* Check In */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            className={isRedesigned ? 'tt-field-sublabel' : undefined}
                            style={isRedesigned ? undefined : { fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '8px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                          >
                            {firstLabel}
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="HH:MM:SS"
                            className={`bento-modal-card-input${isRedesigned ? ' tt-mono' : ''}`}
                            value={interval.in || ''}
                            onChange={(e) => handleTimePickerChange(index, 'in', formatTimeTyping(e.target.value))}
                            onKeyDown={(e) => handleTimeKeyDown(e, interval.in || '', (next) => handleTimePickerChange(index, 'in', next))}
                            onBlur={(e) => {
                              const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                              if (res) handleTimePickerChange(index, 'in', res);
                            }}
                            style={{ margin: 0, width: '100%', boxSizing: 'border-box', textAlign: 'center' }}
                          />
                        </div>

                        {/* Check Out */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            className={isRedesigned ? 'tt-field-sublabel' : undefined}
                            style={isRedesigned ? undefined : { fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '8px', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                          >
                            {secondLabel}
                          </div>
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="HH:MM:SS"
                            className={`bento-modal-card-input${isRedesigned ? ' tt-mono' : ''}`}
                            value={interval.out || ''}
                            onChange={(e) => handleTimePickerChange(index, 'out', formatTimeTyping(e.target.value))}
                            onKeyDown={(e) => handleTimeKeyDown(e, interval.out || '', (next) => handleTimePickerChange(index, 'out', next))}
                            onBlur={(e) => {
                              const res = normalizeTimeOnBlur(e.target.value, { includeSeconds: true });
                              if (res) handleTimePickerChange(index, 'out', res);
                            }}
                            style={{ margin: 0, width: '100%', boxSizing: 'border-box', textAlign: 'center' }}
                          />
                        </div>
                      </div>
                      
                      {editedEntry.intervals.length > 1 && (
                        <button
                          type="button"
                          className={isRedesigned ? 'tt-interval-remove-btn' : undefined}
                          onClick={() => removeInterval(index)}
                          style={isRedesigned ? undefined : { position: 'absolute', top: '12px', right: '12px', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', border: 'none', borderRadius: '50%', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: '12px' }}
                          title="Remove interval"
                          aria-label="Remove interval"
                        >
                          {isRedesigned ? <i className="fa-solid fa-xmark" aria-hidden="true" /> : '✕'}
                        </button>
                      )}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
            
            <button type="button" className="add-break-btn" onClick={addInterval} style={{ marginTop: isRedesigned ? '12px' : '16px' }}>
              {isRedesigned ? (
                <><i className="fa-solid fa-plus" aria-hidden="true" />Add Break Interval</>
              ) : '+ Add Break Interval'}
            </button>
          </div>
        )}

        {editedEntry.type !== 'Regular' && (
          <div className="bento-modal-card full-width">
            <div className="bento-modal-card-label">
              {isRedesigned ? (
                <><i className="fa-solid fa-hourglass-half tt-modal-label-icon" aria-hidden="true" />Duration</>
              ) : '⏳ Duration'}
            </div>
            <CustomSelect
              id="entry-duration-select"
              name="duration"
              value={Number(editedEntry.duration) || 1}
              onChange={(e) => setEditedEntry({ ...editedEntry, duration: parseFloat(e.target.value) })}
              options={[
                { label: 'Half Day', value: 0.5 },
                { label: 'Full Day', value: 1 }
              ]}
              className="bento-modal-card-input"
            />
          </div>
        )}

        {/* Notes */}
        <div className="bento-modal-card full-width">
          <div className="bento-modal-card-label">
            {isRedesigned ? (
              <><i className="fa-solid fa-note-sticky tt-modal-label-icon" aria-hidden="true" />Notes</>
            ) : '📝 Notes'}
          </div>
          <textarea
            className="bento-modal-card-input"
            placeholder="Add notes..."
            rows="3"
            value={editedEntry.notes || ''}
            onChange={(e) => setEditedEntry({ ...editedEntry, notes: e.target.value })}
            style={{ resize: 'none' }}
          />
        </div>
      </div>

      <div className="modal-footer">
        <EditCancelBtn />
        <button type="button" className="btn-primary bento-modal-btn-glow" onClick={handleSave} disabled={isSaving}>
          {isSaving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </ModalShell>
    <AlertModal
      isOpen={alertModal.isOpen}
      title={alertModal.title}
      message={alertModal.message}
      type={alertModal.type}
      onClose={closeAlertModal}
    />
    </>
  );
}

export default EditEntryModal;
