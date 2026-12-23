import React from 'react';
import ModalShell from './ModalShell';
import RedesignDialog from './redesign/RedesignDialog';
import { useUserPreferences } from '../context/UserPreferencesContext';
import '../styles/validation-modal.css';

const ValidationModal = ({ isOpen, onClose, title, message, type = 'warning' }) => {
  const { appStyle } = useUserPreferences();
  if (!isOpen) return null;

  if (appStyle && appStyle !== 'classic') {
    const cleanTitle = String(title || '').replace(/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\uFE0F\u2713\u2714\u2139\s]+/u, '').trim() || title;
    return (
      <RedesignDialog
        title={cleanTitle}
        message={message}
        type={type}
        confirmText="OK"
        showCancel={false}
        onConfirm={onClose}
        onCancel={onClose}
      />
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
