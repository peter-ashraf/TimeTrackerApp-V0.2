import React from 'react';
import '../styles/confirm-modal.css';
import ModalShell from './ModalShell';
import RedesignDialog from './redesign/RedesignDialog';
import { useUserPreferences } from '../context/UserPreferencesContext';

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
    const cleanTitle = String(title || '').replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u2713\u2714\u2139\s]+/u, '').trim() || title;
    return (
      <RedesignDialog
        title={cleanTitle}
        message={message}
        type={type}
        confirmText={confirmText}
        cancelText={cancelText}
        showCancel={showCancel}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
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
