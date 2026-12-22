import React from 'react';
import ModalShell, { useSheetClose } from './ModalShell';
import { useUserPreferences } from '../context/UserPreferencesContext';
import '../styles/validation-modal.css';

const REDESIGN_ICONS = {
  error: 'fa-circle-xmark',
  warning: 'fa-triangle-exclamation',
  success: 'fa-circle-check',
  info: 'fa-circle-info',
};

function ValidationOkBtn({ type }) {
  const closeSheet = useSheetClose();
  const variant = type === 'error' ? 'is-danger' : type === 'success' ? 'is-success' : type === 'warning' ? 'is-warning' : 'is-primary';
  return (
    <button type="button" className={`tt-feedback-btn ${variant}`} onClick={closeSheet}>
      OK
    </button>
  );
}

const ValidationModal = ({ isOpen, onClose, title, message, type = 'warning' }) => {
  const { appStyle } = useUserPreferences();
  if (!isOpen) return null;

  if (appStyle && appStyle !== 'classic') {
    const icon = REDESIGN_ICONS[type] || REDESIGN_ICONS.info;
    const cleanTitle = String(title || '').replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u2713\u2714\u2139\s]+/u, '').trim() || title;
    return (
      <ModalShell
        compact
        title={cleanTitle}
        onClose={onClose}
        closeOnOverlay={false}
        showCloseButton={false}
        overlayClassName="tt-feedback-overlay"
        maxWidth="400px"
      >
        <div className="tt-feedback-dialog">
          <div className={`tt-feedback-badge is-${type}`} aria-hidden="true">
            <i className={`fa-solid ${icon}`} />
          </div>
          <div>
            <h3 className="tt-feedback-title">{cleanTitle}</h3>
            <p className="tt-feedback-msg">{message}</p>
          </div>
          <div className="tt-feedback-actions">
            <ValidationOkBtn type={type} />
          </div>
        </div>
      </ModalShell>
    );
  }

  const getModalIcon = () => {
    switch (type) {
      case 'error': return '❌';
      case 'warning': return '⚠️';
      case 'success': return '✅';
      default: return 'ℹ️';
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      closeOnOverlay={false}
      contentClassName={`validation-modal validation-modal-${type}`}
    >
      <div className="validation-modal-content">
        <div className="validation-modal-icon">
          {getModalIcon()}
        </div>
        <h3 className="validation-modal-title">{title}</h3>
        <div className="validation-modal-message">
          {String(message || '').split('\n').map((line, index) => (
            <p key={index} className="validation-modal-line">
              {line}
            </p>
          ))}
        </div>
        <div className="validation-modal-actions">
          <button className="btn btn-primary validation-modal-button" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export default ValidationModal;
