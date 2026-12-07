import React from 'react';
import ModalShell from './ModalShell';

// Presentation-only sheet chrome. Delegates directly to ModalShell, which renders
// a Glisse glass Sheet when Liquid Glass is on and the original solid sheet when off.
function GlassSheet({ onClose, title, children, contentClassName = '', closeOnOverlay = false, showCloseButton = true, maxWidth = '700px', compact = false }) {
  return (
    <ModalShell
      onClose={onClose}
      title={title}
      contentClassName={contentClassName}
      closeOnOverlay={closeOnOverlay}
      showCloseButton={showCloseButton}
      maxWidth={maxWidth}
      compact={compact}
    >
      {children}
    </ModalShell>
  );
}

export default GlassSheet;
