import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GlassContainer, GlassSurface } from '@pavlonekrasov/liquid-glass-web';
import { useGlassPrefs } from '../utils/glassPrefs';
import { useLiquidStage } from '../hooks/useLiquidStage';
import hapticFeedback from '../utils/hapticFeedback';

function rubberbandClamp(x, min, max) {
  if (x < min) {
    const d = min - x;
    return min - d * 0.24;
  }
  if (x > max) {
    const d = x - max;
    return max + d * 0.24;
  }
  return x;
}

/**
 * Liquid Glass segmented control / tab strip with iOS-style hold-and-drag
 * scrubbing, live lifting refracting pill, and release-to-select.
 * Falls back to a plain flex/grid button group when Liquid Glass is off.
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
  const { enabled } = useGlassPrefs();
  const { isDark } = useLiquidStage();

  const gridRef = useRef(null);
  const btnRefs = useRef([]);
  const suppressClickRef = useRef(false);
  const dragRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    moved: false,
    previewIdx: -1,
  });

  const selectedIndex = useMemo(
    () => options.findIndex((opt) => String(opt.value) === String(value)),
    [options, value],
  );

  const [isDragging, setIsDragging] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(-1);
  const [pillRect, setPillRect] = useState({ left: 0, width: 0, visible: false });
  const [dragX, setDragX] = useState(null);

  const activeOptics = useMemo(
    () => ({
      tintColor: isDark ? '#00f0ff' : '#0891b2',
      bodyOpacity: isDark ? 0.28 : 0.22,
    }),
    [isDark],
  );

  const isTablist = role === 'tablist';

  const measureIndex = useCallback(
    (idx) => {
      const grid = gridRef.current;
      const btn = idx >= 0 ? btnRefs.current[idx] : null;
      if (!grid || !btn) {
        setPillRect((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const left = btn.offsetLeft;
      const width = btn.offsetWidth;
      if (width <= 0) return;
      setPillRect((prev) =>
        prev.left === left && prev.width === width && prev.visible
          ? prev
          : { left, width, visible: true },
      );
    },
    [],
  );

  useLayoutEffect(() => {
    if (!enabled) return;
    const targetIdx = isDragging && previewIdx >= 0 ? previewIdx : selectedIndex;
    measureIndex(targetIdx);
  }, [enabled, selectedIndex, previewIdx, isDragging, options.length, measureIndex]);

  useEffect(() => {
    if (!enabled) return undefined;
    const grid = gridRef.current;
    if (!grid) return undefined;

    const raf = requestAnimationFrame(() => {
      const targetIdx = dragRef.current.active && dragRef.current.previewIdx >= 0
        ? dragRef.current.previewIdx
        : selectedIndex;
      measureIndex(targetIdx);
    });

    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf);
    }

    const observer = new ResizeObserver(() => {
      const targetIdx = dragRef.current.active && dragRef.current.previewIdx >= 0
        ? dragRef.current.previewIdx
        : selectedIndex;
      measureIndex(targetIdx);
    });
    observer.observe(grid);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [enabled, selectedIndex, measureIndex]);

  const hitTestIndex = useCallback(
    (clientX) => {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < options.length; i += 1) {
        if (options[i]?.disabled) continue;
        const btn = btnRefs.current[i];
        if (!btn) continue;
        const r = btn.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right) {
          return i;
        }
        const center = r.left + r.width / 2;
        const dist = Math.abs(clientX - center);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    [options],
  );

  const handlePointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const grid = gridRef.current;
    if (!grid || options.length === 0) return;

    const hitIdx = hitTestIndex(e.clientX);
    if (hitIdx < 0 || options[hitIdx]?.disabled) return;

    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      moved: false,
      previewIdx: hitIdx,
    };

    try {
      grid.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }

    const hitBtn = btnRefs.current[hitIdx];
    if (hitBtn && hitBtn.offsetWidth > 0) {
      setPillRect({ left: hitBtn.offsetLeft, width: hitBtn.offsetWidth, visible: true });
    }
    setPreviewIdx(hitIdx);
    setDragX(null);
    setIsDragging(true);
  };

  const handlePointerMove = (e) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    const grid = gridRef.current;
    if (!grid) return;

    if (!d.moved && Math.abs(e.clientX - d.startX) > 4) {
      d.moved = true;
    }

    const gridRect = grid.getBoundingClientRect();
    const hitIdx = hitTestIndex(e.clientX);
    if (hitIdx >= 0 && hitIdx !== d.previewIdx && !options[hitIdx]?.disabled) {
      d.previewIdx = hitIdx;
      setPreviewIdx(hitIdx);
      hapticFeedback.lightTap?.();
    }

    const refIdx = hitIdx >= 0 ? hitIdx : selectedIndex;
    const refBtn = refIdx >= 0 ? btnRefs.current[refIdx] : null;
    const width = refBtn?.offsetWidth || pillRect.width || (gridRect.width / Math.max(1, options.length));
    const maxLeft = Math.max(0, gridRect.width - width);
    const rawX = e.clientX - gridRect.left - width / 2;
    setDragX(rubberbandClamp(rawX, 0, maxLeft));
    if (width > 0) {
      setPillRect((prev) => (prev.width === width && prev.visible ? prev : { ...prev, width, visible: true }));
    }
  };

  const finishDrag = (e, cancelled) => {
    const d = dragRef.current;
    if (!d.active || d.pointerId !== e.pointerId) return;
    d.active = false;
    const chosenIdx = d.previewIdx;
    d.previewIdx = -1;

    try {
      gridRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    suppressClickRef.current = true;
    setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    setIsDragging(false);
    setDragX(null);
    setPreviewIdx(-1);

    if (!cancelled && chosenIdx >= 0 && options[chosenIdx] && !options[chosenIdx].disabled) {
      measureIndex(chosenIdx);
      if (String(options[chosenIdx].value) !== String(value)) {
        onChange?.(options[chosenIdx].value);
      }
    } else {
      measureIndex(selectedIndex);
    }
  };

  if (!enabled) {
    return (
      <div
        role={role}
        aria-label={ariaLabel}
        className={['lg-seg-fallback', compact ? 'is-compact' : '', className].filter(Boolean).join(' ')}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = String(opt.value) === String(value);
          return (
            <button
              key={opt.value}
              type="button"
              role={isTablist ? 'tab' : undefined}
              aria-selected={isTablist ? active : undefined}
              aria-pressed={!isTablist ? active : undefined}
              disabled={opt.disabled}
              className={`lg-seg-fallback-btn ${active ? 'active' : ''}`}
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

  const effectiveIdx = isDragging && previewIdx >= 0 ? previewIdx : selectedIndex;
  const pillTranslateX = dragX !== null ? dragX : pillRect.left;

  return (
    <GlassContainer
      mergeRadius={0}
      className={['lg-segmented', compact ? 'lg-segmented--compact' : '', className].filter(Boolean).join(' ')}
    >
      <div
        ref={gridRef}
        role={role}
        aria-label={ariaLabel}
        className="lg-segmented__grid"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
      >
        {pillRect.visible && (
          <div
            aria-hidden="true"
            className={`lg-segmented__pill-wrap ${isDragging ? 'is-dragging' : ''}`}
            style={{
              width: `${pillRect.width}px`,
              transform: `translate3d(${pillTranslateX}px, 0, 0)${isDragging ? ' scale(1.045, 1.08)' : ''}`,
            }}
          >
            <GlassSurface
              radius={999}
              applyScrim
              interactive={false}
              optics={activeOptics}
              className="lg-segmented__pill"
            />
          </div>
        )}

        {options.map((opt, idx) => {
          const active = idx === effectiveIdx;
          return (
            <button
              key={opt.value}
              ref={(el) => { btnRefs.current[idx] = el; }}
              type="button"
              role={isTablist ? 'tab' : undefined}
              aria-selected={isTablist ? idx === selectedIndex : undefined}
              aria-pressed={!isTablist ? idx === selectedIndex : undefined}
              disabled={opt.disabled}
              className={`lg-segmented__btn ${active ? 'is-active' : ''}`}
              onClick={() => {
                if (suppressClickRef.current || opt.disabled) return;
                onChange?.(opt.value);
              }}
            >
              <span className="lg-segmented__content">
                {opt.icon}
                <span>{opt.label}</span>
              </span>
            </button>
          );
        })}
      </div>
    </GlassContainer>
  );
}

export default LiquidSegmented;
