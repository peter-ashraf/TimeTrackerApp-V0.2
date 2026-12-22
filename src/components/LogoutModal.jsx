import React from 'react';
import ModalShell from './ModalShell';
import { useUserPreferences } from '../context/UserPreferencesContext';

const LogoutModal = ({ isOpen, onClose, onConfirm, isSigningOut = false }) => {
  const { appStyle } = useUserPreferences();
  if (!isOpen) return null;

  if (appStyle && appStyle !== 'classic') {
    return (
      <ModalShell
        compact
        title="Sign out?"
        onClose={isSigningOut ? () => {} : onClose}
        closeOnOverlay={false}
        showCloseButton={false}
        overlayClassName="tt-feedback-overlay"
        maxWidth="390px"
      >
        <div className="tt-feedback-dialog">
          <div className="tt-feedback-badge is-danger" aria-hidden="true">
            <i className="fa-solid fa-right-from-bracket" />
          </div>
          <div>
            <h2 className="tt-feedback-title">Sign out?</h2>
            <p className="tt-feedback-msg">Any unsaved changes will be lost.</p>
          </div>
          <div className="tt-feedback-actions is-stack">
            <button
              type="button"
              className="tt-feedback-btn is-danger"
              onClick={onConfirm}
              disabled={isSigningOut}
              aria-busy={isSigningOut}
            >
              {isSigningOut ? (
                <><i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />Signing out…</>
              ) : (
                'Sign Out'
              )}
            </button>
            <button
              type="button"
              className="tt-feedback-btn is-secondary"
              onClick={onClose}
              disabled={isSigningOut}
            >
              Cancel
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell compact onClose={isSigningOut ? () => {} : onClose} closeOnOverlay={false} showCloseButton={false}>
      <div style={{ padding: '28px 24px 24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{
          width: 56, height: 56, borderRadius: '50%',
          background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          alignSelf: 'center', flexShrink: 0,
        }}>
          <i className="fa-solid fa-right-from-bracket" style={{ fontSize: '1.5rem', color: '#ef4444' }} />
        </div>

        <div style={{ textAlign: 'center' }}>
          <h2 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>Sign out?</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.5 }}>
            Any unsaved changes will be lost.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <button
            onClick={onConfirm}
            disabled={isSigningOut}
            aria-busy={isSigningOut}
            style={{
              width: '100%', padding: '14px',
              borderRadius: '16px', border: 'none',
              cursor: isSigningOut ? 'progress' : 'pointer',
              background: '#ef4444', color: '#fff',
              fontWeight: 700, fontSize: '1rem',
              boxShadow: '0 4px 16px rgba(239,68,68,0.3)',
              opacity: isSigningOut ? 0.85 : 1,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            }}
          >
            {isSigningOut ? (
              <>
                <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
                Signing out…
              </>
            ) : (
              'Sign Out'
            )}
          </button>
          <button
            onClick={onClose}
            disabled={isSigningOut}
            style={{
              width: '100%', padding: '14px',
              borderRadius: '16px',
              cursor: isSigningOut ? 'not-allowed' : 'pointer',
              opacity: isSigningOut ? 0.5 : 1,
              background: 'var(--bg-tertiary)', color: 'var(--text-primary)',
              border: '1px solid var(--border-light)',
              fontWeight: 600, fontSize: '1rem',
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export default LogoutModal;
