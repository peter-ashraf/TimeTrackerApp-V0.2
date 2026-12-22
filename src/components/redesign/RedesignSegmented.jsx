import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Pure, lightweight FLIP sliding-pill segmented control (zero external glass library).
 * Preserves the exact prop interface of the previous LiquidSegmented component.
 */
function LiquidSegmented({
  options = [],
  value,
  onChange,
  ariaLabel,
  role = 'group',
  className = '',
  compact = false,
}) {
  const barRef = useRef(null);
  const pillRef = useRef(null);
  const btnRefs = useRef([]);
  const prevRectRef = useRef(null);
  const isTablist = role === 'tablist';

  const positionPill = useCallback((animate = true) => {
    const pill = pillRef.current;
    const bar = barRef.current;
    if (!pill || !bar) return;

    const activeIdx = options.findIndex((opt) => String(opt.value) === String(value));
    const activeBtn = activeIdx >= 0 ? btnRefs.current[activeIdx] : null;
    if (!activeBtn) {
      pill.style.opacity = '0';
      return;
    }

    const left = activeBtn.offsetLeft;
    const width = activeBtn.offsetWidth;
    if (width <= 0) return;

    const prev = prevRectRef.current;
    pill.style.opacity = '1';

    if (animate && prev && (prev.left !== left || prev.width !== width)) {
      pill.style.transition = 'none';
      pill.style.width = `${prev.width}px`;
      pill.style.transform = `translate3d(${prev.left}px, 0, 0)`;
      // Force reflow so the pill smoothly slides from the previous button rect.
      void pill.offsetWidth;
      pill.style.transition = '';
      pill.style.width = `${width}px`;
      pill.style.transform = `translate3d(${left}px, 0, 0)`;
    } else {
      pill.style.transition = 'none';
      pill.style.width = `${width}px`;
      pill.style.transform = `translate3d(${left}px, 0, 0)`;
      void pill.offsetWidth;
      pill.style.transition = '';
    }

    prevRectRef.current = { left, width };
  }, [options, value]);

  useLayoutEffect(() => {
    positionPill(true);
  }, [positionPill]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    const onResize = () => positionPill(false);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onResize);
      ro.observe(bar);
    }
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [positionPill]);

  return (
    <div
      ref={barRef}
      role={role}
      aria-label={ariaLabel}
      className={['tt-seg-bar', compact ? 'is-compact' : '', className].filter(Boolean).join(' ')}
    >
      <span ref={pillRef} className="tt-seg-pill" aria-hidden="true" />
      {options.map((opt, idx) => {
        const active = String(opt.value) === String(value);
        return (
          <button
            key={String(opt.value)}
            ref={(el) => { btnRefs.current[idx] = el; }}
            type="button"
            role={isTablist ? 'tab' : undefined}
            aria-selected={isTablist ? active : undefined}
            aria-pressed={!isTablist ? active : undefined}
            disabled={opt.disabled}
            className={`tt-seg-btn ${active ? 'active' : ''}`}
            onClick={() => !opt.disabled && onChange?.(opt.value)}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default LiquidSegmented;
