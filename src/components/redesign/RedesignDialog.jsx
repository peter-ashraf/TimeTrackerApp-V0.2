import React from 'react';
import ModalShell, { useSheetClose } from '../ModalShell';
import { useUserPreferences } from '../../context/UserPreferencesContext';

const ICONS = {
  danger: 'fa-triangle-exclamation',
  error: 'fa-circle-xmark',
  warning: 'fa-circle-exclamation',
  success: 'fa-circle-check',
  info: 'fa-circle-info',
  logout: 'fa-right-from-bracket',
};

const EYEBROWS = {
  danger: 'DESTRUCTIVE ACTION',
  error: 'ERROR',
  warning: 'ATTENTION',
  success: 'CONFIRMED',
  info: 'NOTICE',
  logout: 'SESSION',
};

const SLATE_PREFIX = {
  danger: 'ERR // CONFIRM',
  error: 'ERR // ALERT',
  warning: 'WARN // NOTICE',
  success: 'OK // COMPLETE',
  info: 'INFO // NOTICE',
  logout: 'AUTH // SIGN OUT',
};

function CancelActionButton({ label, className, disabled, onCancel }) {
  const closeSheet = useSheetClose();
  const handleClick = () => {
    if (onCancel) {
      onCancel();
    } else {
      closeSheet();
    }
  };
  return (
    <button
      type="button"
      className={className}
      onClick={handleClick}
      disabled={disabled}
    >
      {label}
    </button>
  );
}

/**
 * 4-style structurally distinct feedback/confirm/alert dialog:
 * - daybreak: Native iOS centered Alert Card (flush hairline action bar)
 * - atelier: Editorial Print Stamp Card (serif display title, hairline rules, flat uppercase actions)
 * - sage: Floating Organic Pill Dialog (soft-tinted circle icon, full-pill buttons)
 * - slate: Technical Studio Alert (monospace header strip with status dot, compact sharp buttons)
 */
function RedesignDialog({
  title,
  message,
  type = 'info',
  iconOverride,
  confirmText = 'OK',
  cancelText = 'Cancel',
  showCancel = false,
  stackActions = false,
  onConfirm,
  onCancel,
  isBusy = false,
  busyText = 'Working…',
}) {
  const { appStyle } = useUserPreferences();
  const style = appStyle && appStyle !== 'classic' ? appStyle : 'daybreak';
  const icon = iconOverride || ICONS[type] || ICONS.info;
  const isDanger = type === 'danger' || type === 'error' || type === 'logout';
  const btnTone = isDanger
    ? 'is-danger'
    : type === 'success'
      ? 'is-success'
      : type === 'warning'
        ? 'is-warning'
        : 'is-primary';

  const confirmLabel = isBusy ? (
    <>
      <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
      <span>{busyText}</span>
    </>
  ) : confirmText;

  // 1. DAYBREAK — Native iOS Alert Card with flush hairline button bar
  if (style === 'daybreak') {
    const stacked = stackActions || (showCancel && (String(confirmText).length > 10 || String(cancelText).length > 10));
    return (
      <ModalShell
        compact
        title={title}
        onClose={isBusy ? () => {} : onCancel}
        closeOnOverlay={false}
        showCloseButton={false}
        overlayClassName="tt-feedback-overlay tt-dlg-overlay-db"
        contentClassName="tt-dlg-card-db"
        maxWidth="310px"
      >
        <div className="tt-dlg-db">
          <div className="tt-dlg-db-body">
            <div className={`tt-dlg-db-icon is-${type}`} aria-hidden="true">
              <i className={`fa-solid ${icon}`} />
            </div>
            <h3 className="tt-dlg-db-title">{title}</h3>
            {message && <p className="tt-dlg-db-msg">{message}</p>}
          </div>
          <div className={`tt-dlg-db-btns${stacked ? ' is-stacked' : ''}`}>
            {showCancel && !stacked && (
              <CancelActionButton
                label={cancelText}
                className="tt-dlg-db-btn is-cancel"
                disabled={isBusy}
                onCancel={onCancel}
              />
            )}
            <button
              type="button"
              className={`tt-dlg-db-btn is-confirm ${btnTone}`}
              onClick={onConfirm}
              disabled={isBusy}
              aria-busy={isBusy}
            >
              {confirmLabel}
            </button>
            {showCancel && stacked && (
              <CancelActionButton
                label={cancelText}
                className="tt-dlg-db-btn is-cancel"
                disabled={isBusy}
                onCancel={onCancel}
              />
            )}
          </div>
        </div>
      </ModalShell>
    );
  }

  // 2. ATELIER — Editorial Print Stamp Dialog
  if (style === 'atelier') {
    return (
      <ModalShell
        compact
        title={title}
        onClose={isBusy ? () => {} : onCancel}
        closeOnOverlay={false}
        showCloseButton={false}
        overlayClassName="tt-feedback-overlay tt-dlg-overlay-at"
        contentClassName="tt-dlg-card-at"
        maxWidth="380px"
      >
        <div className="tt-dlg-at">
          <div className="tt-dlg-at-eyebrow">
            <span className={`tt-dlg-at-dot is-${type}`} aria-hidden="true" />
            <span>{EYEBROWS[type] || 'NOTICE'}</span>
          </div>
          <h3 className="tt-dlg-at-title">{title}</h3>
          {message && <p className="tt-dlg-at-msg">{message}</p>}
          <div className="tt-dlg-at-rule" />
          <div className="tt-dlg-at-actions">
            {showCancel && (
              <CancelActionButton
                label={cancelText}
                className="tt-dlg-at-btn is-cancel"
                disabled={isBusy}
                onCancel={onCancel}
              />
            )}
            <button
              type="button"
              className={`tt-dlg-at-btn is-confirm ${btnTone}`}
              onClick={onConfirm}
              disabled={isBusy}
              aria-busy={isBusy}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </ModalShell>
    );
  }

  // 3. SAGE — Floating Organic Pill Dialog
  if (style === 'sage') {
    return (
      <ModalShell
        compact
        title={title}
        onClose={isBusy ? () => {} : onCancel}
        closeOnOverlay={false}
        showCloseButton={false}
        overlayClassName="tt-feedback-overlay tt-dlg-overlay-sg"
        contentClassName="tt-dlg-card-sg"
        maxWidth="360px"
      >
        <div className="tt-dlg-sg">
          <div className={`tt-dlg-sg-badge is-${type}`} aria-hidden="true">
            <i className={`fa-solid ${icon}`} />
          </div>
          <h3 className="tt-dlg-sg-title">{title}</h3>
          {message && <p className="tt-dlg-sg-msg">{message}</p>}
          <div className={`tt-dlg-sg-actions${stackActions ? ' is-stacked' : ''}`}>
            {showCancel && !stackActions && (
              <CancelActionButton
                label={cancelText}
                className="tt-dlg-sg-btn is-cancel"
                disabled={isBusy}
                onCancel={onCancel}
              />
            )}
            <button
              type="button"
              className={`tt-dlg-sg-btn is-confirm ${btnTone}`}
              onClick={onConfirm}
              disabled={isBusy}
              aria-busy={isBusy}
            >
              {confirmLabel}
            </button>
            {showCancel && stackActions && (
              <CancelActionButton
                label={cancelText}
                className="tt-dlg-sg-btn is-cancel"
                disabled={isBusy}
                onCancel={onCancel}
              />
            )}
          </div>
        </div>
      </ModalShell>
    );
  }

  // 4. SLATE — Technical Studio Alert
  return (
    <ModalShell
      compact
      title={title}
      onClose={isBusy ? () => {} : onCancel}
      closeOnOverlay={false}
      showCloseButton={false}
      overlayClassName="tt-feedback-overlay tt-dlg-overlay-sl"
      contentClassName="tt-dlg-card-sl"
      maxWidth="400px"
    >
      <div className="tt-dlg-sl">
        <div className="tt-dlg-sl-bar">
          <span className={`tt-dlg-sl-dot is-${type}`} aria-hidden="true" />
          <span className="tt-dlg-sl-code tt-mono">{SLATE_PREFIX[type] || 'INFO // NOTICE'}</span>
        </div>
        <div className="tt-dlg-sl-body">
          <h3 className="tt-dlg-sl-title">{title}</h3>
          {message && <p className="tt-dlg-sl-msg">{message}</p>}
        </div>
        <div className="tt-dlg-sl-foot">
          {showCancel && (
            <CancelActionButton
              label={cancelText}
              className="tt-dlg-sl-btn is-cancel"
              disabled={isBusy}
              onCancel={onCancel}
            />
          )}
          <button
            type="button"
            className={`tt-dlg-sl-btn is-confirm ${btnTone}`}
            onClick={onConfirm}
            disabled={isBusy}
            aria-busy={isBusy}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export default RedesignDialog;
