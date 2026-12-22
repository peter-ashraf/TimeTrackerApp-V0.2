import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassSurface, notifyBackdropMirrorsDirty } from '@pavlonekrasov/liquid-glass-web';
import { getPortalTarget, useLiquidStage } from '../hooks/useLiquidStage';
import { resolveGlassStageProps, useGlassPrefs } from '../utils/glassPrefs';
import { useUserPreferences } from '../context/UserPreferencesContext';
import RedesignMenu from './redesign/RedesignMenu';

// Ref-counted scroll lock across all open LiquidMenus so underlying content
// never scrolls while a menu is open.
const openMenuSet = new Set();
let savedBodyOverflow = null;
let savedScrollHostOverflowY = null;

function acquireMenuScrollLock(menuId) {
  if (typeof document === 'undefined') return;
  const wasEmpty = openMenuSet.size === 0;
  openMenuSet.add(menuId);
  if (wasEmpty) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const scrollHost = document.querySelector('[data-lgw-scroll-container="true"]');
    if (scrollHost) {
      savedScrollHostOverflowY = scrollHost.style.overflowY;
      scrollHost.style.overflowY = 'hidden';
    }
  }
}

function releaseMenuScrollLock(menuId) {
  if (typeof document === 'undefined') return;
  openMenuSet.delete(menuId);
  if (openMenuSet.size === 0) {
    if (savedBodyOverflow !== null) {
      document.body.style.overflow = savedBodyOverflow;
      savedBodyOverflow = null;
    }
    const scrollHost = document.querySelector('[data-lgw-scroll-container="true"]');
    if (scrollHost && savedScrollHostOverflowY !== null) {
      scrollHost.style.overflowY = savedScrollHostOverflowY;
      savedScrollHostOverflowY = null;
    }
  }
}

function findNextEnabledIdx(list, start, delta) {
  if (!list.length) return null;
  let idx = start;
  for (let step = 0; step < list.length; step += 1) {
    idx = (idx + delta + list.length) % list.length;
    if (!list[idx]?.disabled) return idx;
  }
  return null;
}

/**
 * Pre-baked Liquid Glass dropdown menu with scroll-lock and iOS hold-and-drag scrubbing.
 * Portals into the topmost open <dialog> when inside a Glisse Sheet, or into
 * #lgw-chrome-portal when on the main page.
 */
function ClassicLiquidMenu({
  open,
  onOpenChange,
  disabled = false,
  align = 'start',
  matchTriggerWidth = false,
  minWidth = 208,
  maxHeight = 260,
  ariaLabel,
  items = [],
  renderTrigger,
  className = '',
}) {
  const menuId = useId();
  const { tier, isDark, bumpLayoutVersion } = useLiquidStage();
  const triggerWrapRef = useRef(null);
  const panelRef = useRef(null);
  const listRef = useRef(null);
  const pillRef = useRef(null);
  const backdropRef = useRef(null);
  const itemRefs = useRef([]);
  const suppressNextClickRef = useRef(false);
  const activeIdxRef = useRef(null);
  const scrubCleanupRef = useRef(null);
  const autoScrollRafRef = useRef(0);
  const autoScrollDirRef = useRef(0);
  const itemsRef = useRef(items);
  const onOpenChangeRef = useRef(onOpenChange);

  const [anchorPos, setAnchorPos] = useState({ top: 0, left: 0, width: null });
  const [highlightedIdx, setHighlightedIdx] = useState(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  const effectiveOpen = Boolean(open) && !disabled && items.length > 0;

  const paintPill = useCallback((idx, instant = false) => {
    const pill = pillRef.current;
    const list = listRef.current;
    if (!pill || !list) return;

    if (idx === null || idx === undefined || !itemRefs.current[idx] || itemsRef.current[idx]?.disabled) {
      pill.style.opacity = '0';
      return;
    }

    const itemEl = itemRefs.current[idx];
    const top = itemEl.offsetTop;
    const height = itemEl.offsetHeight;

    pill.style.transition = instant
      ? 'opacity 110ms ease'
      : 'transform 130ms cubic-bezier(0.22, 1, 0.36, 1), height 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 110ms ease';
    pill.style.transform = `translate3d(0, ${top}px, 0)`;
    pill.style.height = `${height}px`;
    pill.style.opacity = '1';
  }, []);

  const setActiveHighlight = useCallback(
    (idx, instant = false) => {
      activeIdxRef.current = idx;
      setHighlightedIdx(idx);
      paintPill(idx, instant);
    },
    [paintPill],
  );

  const measureAnchor = useCallback(() => {
    const triggerEl = triggerWrapRef.current;
    if (!triggerEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const panelEl = panelRef.current;
    const measuredWidth = matchTriggerWidth
      ? Math.max(rect.width, 160)
      : Math.max(panelEl?.offsetWidth || minWidth, minWidth);
    const measuredHeight = Math.min(
      panelEl?.offsetHeight || itemsRef.current.length * 42 + 16,
      maxHeight + 16,
    );

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;

    let top = rect.bottom + 8;
    if (top + measuredHeight > vh - margin && rect.top - measuredHeight - 8 >= margin) {
      top = rect.top - measuredHeight - 8;
    } else if (top + measuredHeight > vh - margin) {
      top = Math.max(margin, vh - measuredHeight - margin);
    }

    let left = align === 'end' ? rect.right - measuredWidth : rect.left;
    left = Math.max(margin, Math.min(vw - measuredWidth - margin, left));

    setAnchorPos({
      top: Math.round(top),
      left: Math.round(left),
      width: matchTriggerWidth ? Math.round(rect.width) : Math.round(measuredWidth),
    });
  }, [align, matchTriggerWidth, minWidth, maxHeight]);

  const stopAutoScroll = useCallback(() => {
    autoScrollDirRef.current = 0;
    if (autoScrollRafRef.current) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = 0;
    }
  }, []);

  const hitTestItem = useCallback((clientX, clientY, allowHorizontalSlop = 28) => {
    const listEl = listRef.current;
    const panelEl = panelRef.current;
    if (!listEl || !panelEl) return { inside: false, idx: null };

    const panelRect = panelEl.getBoundingClientRect();
    const withinX =
      clientX >= panelRect.left - allowHorizontalSlop &&
      clientX <= panelRect.right + allowHorizontalSlop;
    const withinY =
      clientY >= panelRect.top - 12 && clientY <= panelRect.bottom + 12;

    if (!withinX || !withinY) {
      return { inside: false, idx: null };
    }

    const listRect = listEl.getBoundingClientRect();
    const isScrollable = listEl.scrollHeight > listEl.clientHeight + 2;
    if (isScrollable) {
      const edgeZone = 24;
      if (clientY < listRect.top + edgeZone) {
        autoScrollDirRef.current = -1;
      } else if (clientY > listRect.bottom - edgeZone) {
        autoScrollDirRef.current = 1;
      } else {
        autoScrollDirRef.current = 0;
      }
      if (autoScrollDirRef.current !== 0 && !autoScrollRafRef.current) {
        const tick = () => {
          if (!autoScrollDirRef.current || !listRef.current) {
            autoScrollRafRef.current = 0;
            return;
          }
          listRef.current.scrollTop += autoScrollDirRef.current * 6;
          autoScrollRafRef.current = requestAnimationFrame(tick);
        };
        autoScrollRafRef.current = requestAnimationFrame(tick);
      }
    }

    for (let i = 0; i < itemsRef.current.length; i += 1) {
      if (itemsRef.current[i]?.disabled) continue;
      const el = itemRefs.current[i];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) {
        return { inside: true, idx: i };
      }
    }

    return { inside: true, idx: null };
  }, []);

  useEffect(() => {
    if (!effectiveOpen) return undefined;

    acquireMenuScrollLock(menuId);
    notifyBackdropMirrorsDirty();
    bumpLayoutVersion();
    const raf = requestAnimationFrame(() => {
      notifyBackdropMirrorsDirty();
      const selectedIdx = itemsRef.current.findIndex((it) => it.selected && !it.disabled);
      if (activeIdxRef.current === null && selectedIdx >= 0) {
        paintPill(selectedIdx, true);
      } else if (activeIdxRef.current !== null) {
        paintPill(activeIdxRef.current, true);
      }
    });

    const backdrop = backdropRef.current;
    const preventScroll = (ev) => ev.preventDefault();
    if (backdrop) {
      backdrop.addEventListener('wheel', preventScroll, { passive: false });
      backdrop.addEventListener('touchmove', preventScroll, { passive: false });
    }

    const handleResize = () => measureAnchor();
    const handleKeyDown = (ev) => {
      const list = itemsRef.current;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onOpenChangeRef.current?.(false);
        const focusable = triggerWrapRef.current?.querySelector('button, [tabindex]');
        focusable?.focus?.({ preventScroll: true });
        return;
      }
      if (list.length === 0) return;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        const next = findNextEnabledIdx(list, activeIdxRef.current ?? -1, 1);
        if (next !== null) setActiveHighlight(next);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        const next = findNextEnabledIdx(list, activeIdxRef.current ?? 0, -1);
        if (next !== null) setActiveHighlight(next);
      } else if (ev.key === 'Enter' || ev.key === ' ') {
        if (
          activeIdxRef.current !== null &&
          list[activeIdxRef.current] &&
          !list[activeIdxRef.current].disabled
        ) {
          ev.preventDefault();
          list[activeIdxRef.current].onSelect?.();
          onOpenChangeRef.current?.(false);
        }
      }
    };

    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelAnimationFrame(raf);
      stopAutoScroll();
      if (backdrop) {
        backdrop.removeEventListener('wheel', preventScroll);
        backdrop.removeEventListener('touchmove', preventScroll);
      }
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('keydown', handleKeyDown);
      releaseMenuScrollLock(menuId);
      bumpLayoutVersion();
    };
  }, [effectiveOpen, menuId, bumpLayoutVersion, measureAnchor, paintPill, setActiveHighlight, stopAutoScroll]);

  useEffect(
    () => () => {
      scrubCleanupRef.current?.();
      scrubCleanupRef.current = null;
      stopAutoScroll();
    },
    [stopAutoScroll],
  );

  // Flow A: Press trigger -> hold & drag straight into menu -> release to select
  const handleTriggerPointerDown = (e) => {
    if (disabled || items.length === 0) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const wasOpen = Boolean(open);
    const downTime = e.timeStamp;
    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    let enteredMenu = false;

    measureAnchor();
    if (!wasOpen) {
      const selectedIdx = items.findIndex((it) => it.selected && !it.disabled);
      activeIdxRef.current = selectedIdx >= 0 ? selectedIdx : null;
      setHighlightedIdx(activeIdxRef.current);
      onOpenChange?.(true);
    }

    scrubCleanupRef.current?.();

    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const hit = hitTestItem(ev.clientX, ev.clientY, 28);
      if (hit.inside && hit.idx !== null) {
        enteredMenu = true;
        if (activeIdxRef.current !== hit.idx) {
          setActiveHighlight(hit.idx);
        }
      } else if (enteredMenu) {
        stopAutoScroll();
        if (activeIdxRef.current !== null) {
          setActiveHighlight(null);
        }
      }
    };

    const finish = (ev, cancelled = false) => {
      if (ev.pointerId !== pointerId) return;
      scrubCleanupRef.current?.();
      scrubCleanupRef.current = null;
      stopAutoScroll();

      suppressNextClickRef.current = Date.now() + 400;

      if (cancelled) {
        if (!wasOpen) onOpenChangeRef.current?.(false);
        return;
      }

      if (enteredMenu) {
        const chosen = activeIdxRef.current;
        if (chosen !== null && itemsRef.current[chosen] && !itemsRef.current[chosen].disabled) {
          itemsRef.current[chosen].onSelect?.();
        }
        setActiveHighlight(null, true);
        onOpenChangeRef.current?.(false);
        return;
      }

      const elapsed = ev.timeStamp - downTime;
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (wasOpen) {
        onOpenChangeRef.current?.(false);
      } else if (elapsed > 450 && dist > 12) {
        onOpenChangeRef.current?.(false);
      }
    };

    const onUp = (ev) => finish(ev, false);
    const onCancel = (ev) => finish(ev, true);

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);

    scrubCleanupRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  };

  const handleTriggerClick = (e) => {
    if (typeof suppressNextClickRef.current === 'number' && Date.now() < suppressNextClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (disabled || items.length === 0) return;
    if (!open) {
      measureAnchor();
      const selectedIdx = items.findIndex((it) => it.selected && !it.disabled);
      activeIdxRef.current = selectedIdx >= 0 ? selectedIdx : null;
      setHighlightedIdx(activeIdxRef.current);
      onOpenChange?.(true);
    } else {
      onOpenChange?.(false);
    }
  };

  const handleTriggerKeyDown = (e) => {
    if (disabled || items.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      if (!open) {
        e.preventDefault();
        measureAnchor();
        const selectedIdx = items.findIndex((it) => it.selected && !it.disabled);
        const firstEnabled = selectedIdx >= 0 ? selectedIdx : findNextEnabledIdx(items, -1, 1);
        setActiveHighlight(firstEnabled, true);
        onOpenChange?.(true);
      }
    }
  };

  // Flow B: Hold & drag (or tap) inside an already-open menu
  const listScrubRef = useRef({ active: false, pointerId: -1 });

  const handleListPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    listScrubRef.current = { active: true, pointerId: e.pointerId };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
    const hit = hitTestItem(e.clientX, e.clientY, 32);
    setActiveHighlight(hit.idx, true);
  };

  const handleListPointerMove = (e) => {
    const s = listScrubRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    const hit = hitTestItem(e.clientX, e.clientY, 32);
    if (hit.inside && hit.idx !== null) {
      if (activeIdxRef.current !== hit.idx) {
        setActiveHighlight(hit.idx);
      }
    } else {
      stopAutoScroll();
      if (activeIdxRef.current !== null) {
        setActiveHighlight(null);
      }
    }
  };

  const handleListPointerUp = (e) => {
    const s = listScrubRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    s.active = false;
    stopAutoScroll();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    const chosen = activeIdxRef.current;
    if (chosen !== null && itemsRef.current[chosen] && !itemsRef.current[chosen].disabled) {
      itemsRef.current[chosen].onSelect?.();
    }
    setActiveHighlight(null, true);
    onOpenChangeRef.current?.(false);
  };

  const handleListPointerCancel = (e) => {
    const s = listScrubRef.current;
    if (!s.active || s.pointerId !== e.pointerId) return;
    s.active = false;
    stopAutoScroll();
    setActiveHighlight(null, true);
  };

  const { intensity } = useGlassPrefs();
  const stageProps = useMemo(
    () => resolveGlassStageProps(intensity, isDark),
    [intensity, isDark],
  );

  const surfaceOptics = useMemo(
    () =>
      isDark
        ? { tintColor: '#0c111d', bodyOpacity: 0.56, foreground: 'light' }
        : { tintColor: '#f8fafc', bodyOpacity: 0.62, foreground: 'dark' },
    [isDark],
  );

  const pillOptics = useMemo(
    () => ({
      tintColor: isDark ? '#00f0ff' : '#0891b2',
      bodyOpacity: isDark ? 0.14 : 0.12,
      foreground: isDark ? 'light' : 'dark',
    }),
    [isDark],
  );

  const portalTarget = getPortalTarget();
  const isTier0 = tier === 'html-in-canvas';
  const shouldMountPanel =
    Boolean(portalTarget) &&
    !disabled &&
    items.length > 0 &&
    (isTier0 ? effectiveOpen : true);

  const triggerProps = {
    'aria-haspopup': 'menu',
    'aria-expanded': effectiveOpen,
    disabled,
  };

  return (
    <>
      <div
        ref={triggerWrapRef}
        onPointerDown={handleTriggerPointerDown}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
        className={['lg-menu-trigger-wrap', className].filter(Boolean).join(' ')}
      >
        {renderTrigger({ open: effectiveOpen, triggerProps })}
      </div>

      {shouldMountPanel &&
        createPortal(
          <>
            {effectiveOpen && (
              <div
                ref={backdropRef}
                className="lg-menu-backdrop"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onOpenChange?.(false);
                }}
                aria-hidden="true"
              />
            )}

            <div
              ref={panelRef}
              role="menu"
              aria-label={ariaLabel}
              aria-hidden={effectiveOpen ? undefined : true}
              className="lg-menu-panel-wrap"
              style={{
                top: effectiveOpen ? `${anchorPos.top}px` : '0px',
                left: effectiveOpen ? `${anchorPos.left}px` : '0px',
                width: effectiveOpen && anchorPos.width ? `${anchorPos.width}px` : `${minWidth}px`,
                zIndex: effectiveOpen ? 2147480000 : -1,
                visibility: effectiveOpen ? 'visible' : 'hidden',
                opacity: effectiveOpen ? 1 : 0,
                pointerEvents: effectiveOpen ? 'auto' : 'none',
              }}
            >
              <GlassSurface
                radius={20}
                variant={stageProps.variant}
                refraction={Math.max(1.0, stageProps.refraction)}
                dispersion={Math.max(0.75, stageProps.dispersion)}
                frost={Math.min(stageProps.frost, 2.2)}
                engine={stageProps.engine}
                applyScrim
                interactive={false}
                optics={surfaceOptics}
                className="lg-menu-surface"
              >
                <div
                  ref={listRef}
                  onPointerDown={handleListPointerDown}
                  onPointerMove={handleListPointerMove}
                  onPointerUp={handleListPointerUp}
                  onPointerCancel={handleListPointerCancel}
                  className="lg-menu-list"
                  style={{ maxHeight: `${maxHeight}px` }}
                >
                  <div ref={pillRef} aria-hidden="true" className="lg-menu-pill-wrap" style={{ opacity: 0 }}>
                    <GlassSurface
                      radius={13}
                      variant="clear"
                      refraction={Math.max(1.2, stageProps.refraction)}
                      dispersion={Math.max(0.9, stageProps.dispersion)}
                      frost={0.6}
                      engine={stageProps.engine}
                      interactive={false}
                      applyScrim={false}
                      optics={pillOptics}
                      className="lg-menu-pill-glass"
                    />
                  </div>

                  {items.map((item, idx) => {
                    if (item.disabled) {
                      return (
                        <div
                          key={item.id ?? idx}
                          ref={(el) => { itemRefs.current[idx] = el; }}
                          className="lg-menu-section-header"
                          role="presentation"
                        >
                          {item.label}
                        </div>
                      );
                    }

                    const isHighlighted = highlightedIdx === idx;
                    const isSelected = Boolean(item.selected);
                    const showCheck = item.showCheck !== undefined ? item.showCheck : isSelected;

                    return (
                      <button
                        key={item.id ?? idx}
                        ref={(el) => { itemRefs.current[idx] = el; }}
                        type="button"
                        role="menuitem"
                        onPointerEnter={() => {
                          if (!listScrubRef.current.active) {
                            setActiveHighlight(idx);
                          }
                        }}
                        className={[
                          'lg-menu-item',
                          isHighlighted ? 'is-highlighted' : '',
                          isSelected ? 'is-selected' : '',
                        ].filter(Boolean).join(' ')}
                      >
                        <span className="lg-menu-item-label">
                          {item.icon}
                          <span>{item.label}</span>
                        </span>
                        {showCheck && <i className="fa-solid fa-check lg-menu-check" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </GlassSurface>
            </div>
          </>,
          portalTarget,
        )}
    </>
  );
}

function LiquidMenu(props) {
  const { appStyle } = useUserPreferences();
  if (appStyle && appStyle !== "classic") return <RedesignMenu {...props} />;
  return <ClassicLiquidMenu {...props} />;
}

export default LiquidMenu;
