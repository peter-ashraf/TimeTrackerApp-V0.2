import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sheet } from 'glisse';
import ModalShell, { SheetCloseContext } from './ModalShell';
import { useGlassPrefs } from '../utils/glassPrefs';
import './GlassSheet.css';

// Presentation-only sheet chrome. With Liquid Glass on it is a Glisse (glass) sheet; with it
// off it is the app's original ModalShell. Same contract either way: `onClose` fires once after
// the close animation, and children can call useSheetClose() for the animated close.
const CLOSE_DELAY_MS = 350;

function GlassSheetGlass({ onClose, title, children, contentClassName = '' }) {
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
      snapPoints={[0.92]}
      title={title}
      action={<button type="button" className="glass-sheet-done" onClick={handleClose}>Done</button>}
      className="glass-sheet"
    >
      <SheetCloseContext.Provider value={handleClose}>
        {/* The old modal CSS (button sizes, footer grid, spacing) is scoped to .bento-modal-overlay;
            this inert wrapper keeps those rules applying so content looks as it did. */}
        <div className="bento-modal-overlay glass-sheet-legacy">
          <div className={['modal-content', 'glass-sheet-content', contentClassName].filter(Boolean).join(' ')}>
            {children}
          </div>
        </div>
      </SheetCloseContext.Provider>
    </Sheet>
  );
}

function GlassSheet(props) {
  const { enabled } = useGlassPrefs();
  if (!enabled) {
    return (
      <ModalShell onClose={props.onClose} closeOnOverlay={false} contentClassName={props.contentClassName}>
        {props.children}
      </ModalShell>
    );
  }
  return <GlassSheetGlass {...props} />;
}

export default GlassSheet;
