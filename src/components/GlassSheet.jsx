import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sheet } from 'glisse';
import { SheetCloseContext } from './ModalShell';
import './GlassSheet.css';

// Presentation-only replacement for ModalShell's chrome: a Glisse (Liquid Glass) sheet.
// Same contract as ModalShell for the sheets that use it: `onClose` fires once after the
// close animation, and children can call useSheetClose() for the animated close.
// Content keeps the `modal-content <contentClassName>` wrapper so the existing scoped styles apply.
const CLOSE_DELAY_MS = 350;

function GlassSheet({ onClose, title, children, contentClassName = '', dismissible = true, snapPoints = [0.92] }) {
  const [open, setOpen] = useState(true);
  const closingRef = useRef(false);
  const timerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setOpen(false);
    timerRef.current = setTimeout(() => {
      if (onCloseRef.current) onCloseRef.current();
    }, CLOSE_DELAY_MS);
  }, []);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => { if (!next) handleClose(); }}
      snapPoints={snapPoints}
      dismissible={dismissible}
      title={title}
      closeButton
    >
      <SheetCloseContext.Provider value={handleClose}>
        <div className={['modal-content', 'glass-sheet-content', contentClassName].filter(Boolean).join(' ')}>
          {children}
        </div>
      </SheetCloseContext.Provider>
    </Sheet>
  );
}

export default GlassSheet;
