import React from 'react';
import '../styles/confirm-modal.css';
import ModalShell, { useSheetClose } from './ModalShell';
import { useUserPreferences } from '../context/UserPreferencesContext';

const REDESIGN_ICONS = {
  danger: 'fa-triangle-exclamation',
  error: 'fa-circle-xmark',
  warning: 'fa-circle-exclamation',
  success: 'fa-circle-check',
  info: 'fa-circle-info',
};

function ConfirmCancelBtn({ cancelText }) {
  const closeSheet = useSheetClose();
  return (
    <button type="button" className="tt-feedback-btn is-secondary" onClick={closeSheet}>
      {cancelText}
    </button>
  );
}

function ConfirmModal({
  isOpen,
  message,
  title = 'Confirm Action',
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  type = 'warning',
  onConfirm,
  onCancel,
  showCancel = true,
}) {
  const { appStyle } = useUserPreferences();
  if (!isOpen) return null;

  if (appStyle && appStyle !== 'classic') {
    const icon = REDESIGN_ICONS[type] || REDESIGN_ICONS.info;
    const cleanTitle = String(title || '').replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u2713\u2714\u2139\s]+/u, '').trim() || title;
    const btnVariant = type === 'danger' || type === 'error'
      ? 'is-danger'
      : type === 'success'
        ? 'is-success'
        : type === 'warning'
          ? 'is-warning'
          : 'is-primary';

    return (
      <ModalShell
        compact
        title={cleanTitle}
        onClose={onCancel}
        closeOnOverlay={false}
        showCloseButton={false}
        overlayClassName="tt-feedback-overlay"
        maxWidth="420px"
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
            {showCancel && <ConfirmCancelBtn cancelText={cancelText} />}
            <button type="button" className={`tt-feedback-btn ${btnVariant}`} onClick={onConfirm}>
              {confirmText}
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  const getIcon = () => {
    switch (type) {
      case 'danger': return '⚠️';
      case 'warning': return '⚡';
      case 'success': return '✅';
      case 'info': return 'ℹ️';
      default: return 'ℹ️';
    }
  };

  return (
    <ModalShell onClose={onCancel} closeOnOverlay={false} overlayClassName="confirm-modal-overlay" contentClassName="confirm-modal">
      <div className="confirm-header">
        <div className={`confirm-icon confirm-icon-${type}`}>
          {getIcon()}
        </div>
        <h3>{title}</h3>
      </div>

      <p className="confirm-message" style={{ whiteSpace: 'pre-line' }}>
        {message}
      </p>

      <div className="modal-actions">
        {showCancel && (
          <button className="btn btn-secondary" onClick={onCancel}>
            {cancelText}
          </button>
        )}
        <button
          className={`btn ${type === 'danger' ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
        >
          {confirmText}
        </button>
      </div>
    </ModalShell>
  );
}

export default ConfirmModal;
