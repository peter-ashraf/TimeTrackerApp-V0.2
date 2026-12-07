import React from 'react';
import ModalShell from './ModalShell';
import LiquidButton from './LiquidButton';

function NoPeriodPrompt({ onOpenSettings, onClose }) {
  return (
    <ModalShell compact isOpen={true} onClose={onClose} showCloseButton={false}>
      <div style={{ padding: '28px 24px 24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            background: 'rgba(0, 240, 255, 0.1)',
            border: '1px solid rgba(0, 240, 255, 0.28)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            alignSelf: 'center',
            flexShrink: 0,
          }}
        >
          <i className="fa-solid fa-calendar-plus" style={{ fontSize: '1.5rem', color: 'var(--accent-cyan)' }} />
        </div>

        <div style={{ textAlign: 'center' }}>
          <h2 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
            No Pay Period Found
          </h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.94rem', lineHeight: 1.5 }}>
            Create a pay period to track your shifts, view your timesheet, calculate overtime, and generate reports.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <LiquidButton
            variant="primary"
            size="md"
            className="timesheet-create-period-btn"
            style={{ width: '100%' }}
            onClick={() => {
              onOpenSettings();
              onClose();
            }}
          >
            <span className="lg-btn-inner">
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>Create Period</span>
            </span>
          </LiquidButton>
          <LiquidButton
            variant="secondary"
            size="md"
            style={{ width: '100%' }}
            onClick={onClose}
          >
            Cancel
          </LiquidButton>
        </div>
      </div>
    </ModalShell>
  );
}

export default NoPeriodPrompt;
