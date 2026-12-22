import React, { useEffect, useRef } from 'react';

/**
 * Lightweight accessible popover menu (no external glass runtime).
 */
function LiquidMenu({
  open,
  onOpenChange,
  disabled = false,
  align = 'start',
  matchTriggerWidth = false,
  minWidth = 190,
  maxHeight = 240,
  ariaLabel,
  items = [],
  renderTrigger,
  className = '',
}) {
  const wrapRef = useRef(null);
  const effectiveOpen = Boolean(open) && !disabled && items.length > 0;

  useEffect(() => {
    if (!effectiveOpen) return undefined;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        onOpenChange?.(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onOpenChange?.(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [effectiveOpen, onOpenChange]);

  const triggerProps = {
    'aria-haspopup': 'menu',
    'aria-expanded': effectiveOpen,
    disabled,
    onClick: () => !disabled && onOpenChange?.(!open),
  };

  return (
    <div ref={wrapRef} className={['tt-menu-wrap', className].filter(Boolean).join(' ')}>
      {renderTrigger({ open: effectiveOpen, triggerProps })}
      {effectiveOpen && (
        <div
          role="menu"
          aria-label={ariaLabel}
          className={`tt-menu-panel ${align === 'end' ? 'align-end' : 'align-start'}`}
          style={{
            minWidth: matchTriggerWidth ? '100%' : `${minWidth}px`,
            width: matchTriggerWidth ? '100%' : undefined,
            maxHeight: `${maxHeight}px`,
          }}
        >
          {items.map((item, idx) => {
            if (item.disabled) {
              return (
                <div key={item.id ?? idx} className="tt-menu-header" role="presentation">
                  {item.label}
                </div>
              );
            }
            const isSelected = Boolean(item.selected);
            const showCheck = item.showCheck !== undefined ? item.showCheck : isSelected;
            return (
              <button
                key={item.id ?? idx}
                type="button"
                role="menuitem"
                className={`tt-menu-item ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  item.onSelect?.();
                  onOpenChange?.(false);
                }}
              >
                <span className="tt-menu-item-label">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {showCheck && <i className="fa-solid fa-check tt-menu-check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default LiquidMenu;
