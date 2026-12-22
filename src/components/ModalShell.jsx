import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { useUserPreferences } from '../context/UserPreferencesContext';
import RedesignModalShell from './redesign/RedesignModalShell';
import { SheetCloseContext, useSheetClose } from './SheetCloseContext';
import { createPortal } from 'react-dom';
import { Sheet } from 'glisse';
import { useGlassPrefs } from '../utils/glassPrefs';
import '../styles/bento-modals.css'; // Injecting Bento modal overrides globally
import '../styles/bento-modals-grid.css'; // Grid architecture
import './GlassSheet.css';
import { attachSheetDrag } from '../utils/sheetDrag';

export { SheetCloseContext, useSheetClose };

const CLOSE_DELAY_MS = 350;

const COMPACT_CONTENT_CLASSES = [
  'confirm-modal',
  'validation-modal',
  'backup-reminder-modal',
  'compact-sheet',
];

function isCompactModal(compact, contentClassName) {
  if (typeof compact === 'boolean') return compact;
  if (!contentClassName) return false;
  return COMPACT_CONTENT_CLASSES.some((cls) => contentClassName.includes(cls));
}

const SHEET_HEADER_SELECTORS = '.modal-header, .spoke-header, .conflict-header, .confirm-header, .glass-sheet-done--floating';

function ModalShellGlass({
  onClose,
  children,
  title,
  contentClassName = '',
  overlayClassName = '',
  closeOnOverlay = true,
  showCloseButton = true,
  maxWidth,
  compact,
}) {
  const [open, setOpen] = useState(true);
  const closingRef = useRef(false);
  const timerRef = useRef(null);
  const contentRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const hasTitle = Boolean(title);

  // Restrict Glisse's drag-to-close gesture strictly to the top bar
  // (drag pill + Glisse title bar, or modal/spoke header). Everything below
  // gets data-lg-no-drag so inner sliders, switches, segmented controls, and
  // body content never accidentally drag the sheet.
  useLayoutEffect(() => {
    if (hasTitle || !contentRef.current) return;
    const markNonHeaders = (container) => {
      for (const child of container.children) {
        if (child.matches(SHEET_HEADER_SELECTORS)) {
          child.removeAttribute('data-lg-no-drag');
        } else if (child.classList.contains('conflict-modal-content')) {
          child.removeAttribute('data-lg-no-drag');
          markNonHeaders(child);
        } else {
          child.setAttribute('data-lg-no-drag', '');
        }
      }
    };
    markNonHeaders(contentRef.current);
  }, [hasTitle, children]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setOpen(false);
    timerRef.current = setTimeout(() => {
      if (onCloseRef.current) onCloseRef.current();
    }, CLOSE_DELAY_MS);
  }, []);

  const isCompact = isCompactModal(compact, contentClassName);
  const showHeaderAction = hasTitle && showCloseButton && Boolean(onClose);
  const showFloatingDone = !hasTitle && showCloseButton && Boolean(onClose);

  const sheetClassName = [
    'glass-sheet',
    isCompact ? 'glass-sheet--compact' : 'glass-sheet--tall',
    hasTitle ? 'glass-sheet--titled' : 'glass-sheet--untitled',
  ].join(' ');

  const sheetContent = (
    <Sheet
      open={open}
      onOpenChange={(next) => { if (!next) handleClose(); }}
      dismissible={closeOnOverlay !== false}
      title={hasTitle ? title : undefined}
      action={
        showHeaderAction ? (
          <button type="button" className="glass-sheet-done" onClick={handleClose}>
            Done
          </button>
        ) : undefined
      }
      className={sheetClassName}
      style={maxWidth ? { '--lg-sheet-width': maxWidth } : undefined}
    >
      <SheetCloseContext.Provider value={handleClose}>
        <div
          id="bento-modal-overlay-id"
          className={['bento-modal-overlay', 'glass-sheet-legacy', overlayClassName].filter(Boolean).join(' ')}
          data-lg-no-drag={hasTitle ? '' : undefined}
        >
          <div ref={contentRef} className={['modal-content', 'glass-sheet-content', contentClassName].filter(Boolean).join(' ')}>
            {showFloatingDone && (
              <button
                type="button"
                className="glass-sheet-done glass-sheet-done--floating"
                onClick={handleClose}
                aria-label="Close modal"
              >
                Done
              </button>
            )}
            {children}
          </div>
        </div>
      </SheetCloseContext.Provider>
    </Sheet>
  );

  if (typeof document === 'undefined') {
    return sheetContent;
  }

  return createPortal(sheetContent, document.body);
}

function ModalShellSolid({
  onClose,
  children,
  contentClassName = '',
  closeOnOverlay = true,
  overlayClassName = '',
  showCloseButton = true,
  maxWidth = '700px',
}) {
  const [isClosing, setIsClosing] = useState(false);
  const overlayRef = useRef(null);
  const sheetRef = useRef(null);
  const handleRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  const handleClose = () => {
    if (isClosing) return;
    setIsClosing(true);
    setTimeout(() => {
      if (onClose) onClose();
    }, CLOSE_DELAY_MS);
  };

  const handleOverlayClick = closeOnOverlay ? handleClose : undefined;

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return undefined;
    return attachSheetDrag({
      sheet,
      handles: [handleRef.current, sheet.querySelector('.modal-header')],
      backdrop: overlayRef.current,
      onDismiss: () => { if (onCloseRef.current) onCloseRef.current(); },
    });
  }, []);

  const contentClass = ['modal-content', contentClassName, isClosing ? 'closing' : ''].filter(Boolean).join(' ');
  const overlayClass = ['modal-overlay', 'bento-modal-overlay', overlayClassName, isClosing ? 'closing' : ''].filter(Boolean).join(' ');

  const modalContent = (
    <div
      id="bento-modal-overlay-id"
      ref={overlayRef}
      className={overlayClass}
      style={{ zIndex: 9999999, position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
      onClick={handleOverlayClick}
    >
      <div
        ref={sheetRef}
        className={contentClass}
        style={{ backgroundColor: '#0f172a', display: 'flex', flexDirection: 'column', width: '100%', maxWidth: maxWidth, maxHeight: '90vh', overflow: 'hidden', overscrollBehavior: 'contain', borderTopLeftRadius: '32px', borderTopRightRadius: '32px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={handleRef}
          className="sheet-handle-container"
          onClick={handleClose}
        >
          <div className="sheet-handle"></div>
        </div>
        {showCloseButton && onClose && (
          <button
            className="sheet-close-btn"
            onClick={handleClose}
            aria-label="Close modal"
          >
            Done
          </button>
        )}
        <SheetCloseContext.Provider value={handleClose}>
          {children}
        </SheetCloseContext.Provider>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  const portalTarget = document.querySelector('dialog[open]') || document.body;
  return createPortal(modalContent, portalTarget);
}

function ModalShell(props) {
  const { appStyle } = useUserPreferences();
  const { enabled } = useGlassPrefs();
  if (appStyle && appStyle !== 'classic') {
    return <RedesignModalShell {...props} />;
  }
  if (enabled) {
    return <ModalShellGlass {...props} />;
  }
  return <ModalShellSolid {...props} />;
}

export default ModalShell;
