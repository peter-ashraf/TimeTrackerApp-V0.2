import React, { useMemo } from 'react';
import ModalShell from './ModalShell';
import { useUserPreferences } from '../context/UserPreferencesContext';

function OvertimeHistoryModal({ isOpen, onClose, periods, entries, calculateOvertimeDetails, currentPeriodId }) {
  const { appStyle } = useUserPreferences();
  const isRedesigned = Boolean(appStyle && appStyle !== 'classic');

  const periodOvertimes = useMemo(() => {
    if (!isOpen || !periods || !entries || !calculateOvertimeDetails) return [];
    
    return periods.map(period => {
      const periodStart = period.start_date || period.start;
      const periodEnd = period.end_date || period.end;
      const details = calculateOvertimeDetails(entries, periodStart, periodEnd);
      
      return {
        id: period.id,
        label: period.label || `${periodStart} to ${periodEnd}`,
        isCurrent: period.id === currentPeriodId || period.is_current,
        factorHours: details.totalExtraHoursWithFactor
      };
    });
  }, [isOpen, periods, entries, calculateOvertimeDetails, currentPeriodId]);

  if (!isOpen) return null;

  return (
    <ModalShell onClose={onClose} contentClassName="overtime-history-modal" showCloseButton={false}>
      <div className="modal-header">
        <h2>Overtime History</h2>
      </div>
      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: isRedesigned ? '16px 18px' : '0 24px 24px 24px', overflowY: 'auto' }}>
        {periodOvertimes.length > 0 ? periodOvertimes.map(period => (
          <div 
            key={period.id}
            className={isRedesigned ? `tt-ot-row${period.isCurrent ? ' is-current' : ''}` : undefined}
            style={isRedesigned ? undefined : {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              background: period.isCurrent ? 'var(--bg-tertiary)' : 'var(--bg-secondary)',
              border: period.isCurrent ? '1px solid var(--accent-cyan)' : '1px solid var(--border-light)'
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span
                className={isRedesigned ? 'tt-ot-label' : undefined}
                style={isRedesigned ? undefined : { fontSize: '0.95rem', fontWeight: 600, color: period.isCurrent ? 'var(--accent-cyan)' : 'var(--text-primary)' }}
              >
                {period.label}
                {period.isCurrent && (
                  <span
                    className={isRedesigned ? 'tt-ot-badge' : undefined}
                    style={isRedesigned ? undefined : { fontSize: '0.7rem', backgroundColor: 'var(--accent-cyan)', color: '#000', padding: '2px 6px', borderRadius: '12px', marginLeft: '8px' }}
                  >
                    CURRENT
                  </span>
                )}
              </span>
            </div>
            <div
              className={isRedesigned ? `tt-ot-val tt-mono ${period.factorHours > 0 ? 'tt-pos' : period.factorHours < 0 ? 'tt-neg' : ''}` : undefined}
              style={isRedesigned ? undefined : { 
                fontSize: '1.2rem', 
                fontWeight: 700, 
                color: period.factorHours > 0 ? 'var(--accent-green)' : period.factorHours < 0 ? 'var(--accent-rose)' : 'var(--text-primary)'
              }}
            >
              {period.factorHours > 0 ? '+' : ''}{period.factorHours.toFixed(2)}h
            </div>
          </div>
        )) : (
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center', margin: '20px 0' }}>No periods available.</p>
        )}
      </div>
    </ModalShell>
  );
}

export default OvertimeHistoryModal;
