import React, { useState, useEffect, useRef, useCallback } from 'react';
import { SheetCloseContext, useSheetClose } from '../SheetCloseContext';
import { createPortal } from 'react-dom';
import { attachSheetDrag } from '../../utils/sheetDrag';
import '../../styles/bento-modals.css';
import '../../styles/bento-modals-grid.css';

export { SheetCloseContext, useSheetClose };

const CLOSE_DELAY_MS = 240;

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

/**
 * Unified themed modal/sheet shell adapting automatically to html[data-style]:
 * - daybreak: mobile bottom sheet with drag handle / desktop rounded dialog
 * - atelier: centered warm editorial card with subtle scale+fade
 * - sage: detached floating card sheet with inset mobile margins
 * - slate: crisp studio slide-up panel (mobile) / clean dialog (desktop)
 */
function ModalShell({
  onClose,
  children,
  title,
  contentClassName = '',
  overlayClassName = '',
  closeOnOverlay = true,
  showCloseButton = true,
  maxWidth = '640px',
  compact,
}) {
  const [isClosing, setIsClosing] = useState(false);
  const closingRef = useRef(false);
  const timerRef = useRef(null);
  const overlayRef = useRef(null);
  const sheetRef = useRef(null);
  const handleRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      clearTimeout(timerRef.current);
    };
  }, []);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);
    timerRef.current = setTimeout(() => {
      onCloseRef.current?.();
    }, CLOSE_DELAY_MS);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && closeOnOverlay) {
        handleClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closeOnOverlay, handleClose]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return undefined;
    const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
    const style = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-style') : 'daybreak';
    if (!isMobile || style === 'atelier') return undefined;
    return attachSheetDrag({
      sheet,
      handles: [handleRef.current, sheet.querySelector('.modal-header'), sheet.querySelector('.spoke-header')],
      backdrop: overlayRef.current,
      onDismiss: () => onCloseRef.current?.(),
    });
  }, []);

  // iOS Safari / standalone PWA keyboard avoidance: lift bottom sheets above
  // the soft keyboard via visualViewport and keep focused inputs scrolled into view.
  useEffect(() => {
    const overlay = overlayRef.current;
    const sheet = sheetRef.current;
    if (!overlay || !sheet || typeof window === 'undefined') return undefined;

    const vv = window.visualViewport;
    const scrollFocusedIntoView = (target) => {
      if (!target || typeof target.scrollIntoView !== 'function') return;
      try {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      } catch {
        target.scrollIntoView(false);
      }
    };

    const syncViewport = () => {
      if (!vv) return;
      const kbInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      overlay.style.setProperty('--tt-kb-inset', `${kbInset}px`);
      overlay.style.setProperty('--tt-vv-height', `${Math.round(vv.height)}px`);
      if (kbInset > 60) {
        overlay.classList.add('is-keyboard-open');
        const active = document.activeElement;
        if (active && sheet.contains(active) && active.matches('input, textarea, select')) {
          requestAnimationFrame(() => scrollFocusedIntoView(active));
        }
      } else {
        overlay.classList.remove('is-keyboard-open');
      }
    };

    let focusTimer1;
    let focusTimer2;
    const handleFocusIn = (e) => {
      const target = e.target;
      if (!target || !target.matches || !target.matches('input, textarea, select')) return;
      clearTimeout(focusTimer1);
      clearTimeout(focusTimer2);
      focusTimer1 = setTimeout(() => {
        syncViewport();
        scrollFocusedIntoView(target);
      }, 120);
      focusTimer2 = setTimeout(() => {
        syncViewport();
        scrollFocusedIntoView(target);
      }, 340);
    };

    syncViewport();
    if (vv) {
      vv.addEventListener('resize', syncViewport);
      vv.addEventListener('scroll', syncViewport);
    }
    sheet.addEventListener('focusin', handleFocusIn);

    return () => {
      clearTimeout(focusTimer1);
      clearTimeout(focusTimer2);
      if (vv) {
        vv.removeEventListener('resize', syncViewport);
        vv.removeEventListener('scroll', syncViewport);
      }
      sheet.removeEventListener('focusin', handleFocusIn);
      overlay.style.removeProperty('--tt-kb-inset');
      overlay.style.removeProperty('--tt-vv-height');
      overlay.classList.remove('is-keyboard-open');
    };
  }, []);

  const isCompact = isCompactModal(compact, contentClassName);

  const overlayClass = [
    'modal-overlay',
    'bento-modal-overlay',
    'tt-modal-overlay',
    isClosing ? 'closing is-closing' : 'is-open',
    overlayClassName,
  ].filter(Boolean).join(' ');

  const contentClass = [
    'modal-content',
    'tt-modal-sheet',
    isCompact ? 'tt-modal-sheet--compact' : 'tt-modal-sheet--tall',
    isClosing ? 'closing is-closing' : 'is-open',
    contentClassName,
  ].filter(Boolean).join(' ');

  const modalContent = (
    <div
      id="bento-modal-overlay-id"
      ref={overlayRef}
      className={overlayClass}
      onClick={closeOnOverlay ? handleClose : undefined}
      role="presentation"
    >
      <div
        ref={sheetRef}
        className={contentClass}
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title || undefined}
      >
        <div
          ref={handleRef}
          className="sheet-handle-container tt-sheet-handle-wrap"
          onClick={handleClose}
          aria-hidden="true"
        >
          <div className="sheet-handle tt-sheet-handle" />
        </div>
        {showCloseButton && onClose && (
          <button
            type="button"
            className="sheet-close-btn tt-sheet-done-btn"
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

  return createPortal(modalContent, document.body);
}

export default ModalShell;
