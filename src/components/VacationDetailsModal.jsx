import React from 'react';
import { useTimeTracker } from '../context/TimeTrackerContext';
import { useUserPreferences } from '../context/UserPreferencesContext';
import ModalShell, { useSheetClose } from './ModalShell';
import '../styles/vacation-details-modal.css';
import { typeTagStyle } from '../utils/entryType';

function VacationCloseBtn() {
  const close = useSheetClose();
  return (
    <button type="button" className="btn-primary bento-modal-btn-glow" style={{ width: '100%' }} onClick={close}>
      Close
    </button>
  );
}

function VacationDetailsModal({ type, onClose }) {
  const { entries, getCurrentPeriod, leaveSettings } = useTimeTracker();
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');
  const currentPeriod = getCurrentPeriod();

  // Filter entries based on type
  const getFilteredEntries = () => {
    const currentYear = new Date().getFullYear().toString();
    const yearlyEntries = entries.filter(e => {
      return e.date.startsWith(currentYear);
    });

    switch (type) {
      case 'vacation-taken':
        return yearlyEntries.filter(e => e.type === 'Vacation');
      case 'vacation-to-be-added':
        return yearlyEntries.filter(e => e.type === 'To Be Added');
      case 'sick-used':
        return yearlyEntries.filter(e => e.type === 'Sick Leave');
      default:
        return [];
    }
  };

  const filteredEntries = getFilteredEntries();

  // Calculate total days
  const totalDays = filteredEntries.reduce((sum, entry) => {
    return sum + (entry.duration || 1);
  }, 0);

  // Get title and description
  const getTitle = () => {
    switch (type) {
      case 'vacation-taken':
        return 'Vacation Days Taken';
      case 'vacation-to-be-added':
        return 'Days To Be Added';
      case 'sick-used':
        return 'Sick Days Used';
      default:
        return 'Details';
    }
  };

  const getDescription = () => {
    switch (type) {
      case 'vacation-taken':
        return `You have taken ${totalDays} vacation day(s) this year.`;
      case 'vacation-to-be-added':
        return `You have ${totalDays} day(s) marked as "To Be Added" - these will be added to your vacation balance.`;
      case 'sick-used':
        return `You have used ${totalDays} sick day(s) this year.`;
      default:
        return '';
    }
  };

  return (
    <ModalShell onClose={onClose} closeOnOverlay={false} contentClassName="vacation-details-modal" showCloseButton={!isRedesigned}>
      <div className="modal-header">
        <h2>{getTitle()}</h2>
      </div>
      <div className="modal-description">
        <p>{getDescription()}</p>
      </div>
      <div className="modal-body" style={{ padding: isRedesigned ? '12px 16px' : '0', background: 'transparent' }}>
        {filteredEntries.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 20px', color: isRedesigned ? 'var(--tt-text-3)' : 'var(--text-secondary)' }}>
            <i className="fa-regular fa-folder-open" style={{ fontSize: '32px', opacity: 0.5, marginBottom: '12px', display: 'block' }}></i>
            <p>No entries found for this period.</p>
          </div>
        ) : (
          <div className="stacked-list-container" style={{ padding: 0 }}>
            <div className="stacked-list">
              {filteredEntries.map(entry => (
                <div className="stacked-row" key={entry.date}>
                  <div className="stacked-top">
                    <div className={`stacked-date${isRedesigned ? ' tt-mono' : ''}`}>
                      <i className="fa-regular fa-calendar"></i>
                      <strong>{entry.date}</strong>
                    </div>
                    <div className="status-badge" style={typeTagStyle(entry.type)}>
                      {entry.type}
                    </div>
                    <div className="stacked-actions">
                      <span className="stacked-total">{entry.duration === 0.5 ? 'Half Day' : 'Full Day'}</span>
                    </div>
                  </div>
                  {entry.notes && (
                    <div className="stacked-bottom">
                      <div className="stacked-detail">
                        <span className="detail-label">Notes:</span>
                        <span className="detail-value">{entry.notes}</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="modal-footer" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div
          className={isRedesigned ? 'glass-table-footer tt-vac-footer' : 'glass-table-footer'}
          style={isRedesigned ? undefined : { minHeight: '76px', padding: '16px 24px', borderRadius: 'var(--radius-md)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-secondary)', width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
            <i className="fa-solid fa-chart-pie" style={{ color: isRedesigned ? 'var(--tt-accent)' : 'var(--accent-cyan)', fontSize: '18px' }}></i>
            <span style={{ fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: '12px' }}>Total</span>
          </div>
          <div className={isRedesigned ? 'tt-mono' : undefined} style={{ fontSize: '1.2rem', fontWeight: '800', whiteSpace: 'nowrap' }}>
            {totalDays} <span style={{ fontSize: '0.85rem', color: isRedesigned ? 'var(--tt-text-3)' : 'var(--text-secondary)', fontWeight: '500' }}>days</span>
          </div>
        </div>
        <div className="modal-actions" style={{ width: '100%' }}>
          <VacationCloseBtn />
        </div>
      </div>
    </ModalShell>
  );
}

export default VacationDetailsModal;
