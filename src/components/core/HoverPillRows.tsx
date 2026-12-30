/**
 * Row hover = one free Button StateLayer background that moves
 * smoothly between rows (Shifat 2026-12-22: "Use Button state layer
 * for every hover" + "Hover pill free bg layer moves smooth, not
 * per-row retrigger" + "Same state layer grows shrinks").
 * Exactly one layer per container: it never remounts per row, so
 * moving row to row moves the same layer instead of fading a new
 * one in. Enter grows it (ease-out), leave shrinks it (ease-in),
 * row-to-row move eases out — same layer, shared motion.ts
 * transition, Shade-DS Time["3x"] = exactly 300ms every way.
 * No fast spring: that read as too fast (Shifat 2026-12-24).
 * Look/motion = exact Button StateLayer (Shifat 2026-12-23): a
 * circle grows from the pointer to hypot(w,h)*2 and shrinks back
 * to the pointer, Content 1 at constant Opacity.Hover. No fade,
 * no blur — grow/shrink by scale ONLY (Shifat 2026-12-27), zero
 * opacity animation, like the Button.
 * Touch scrub: drag over rows moves the same layer, lift/leave/
 * scroll-cancel shrinks it, tap opens, drag never navigates,
 * vertical scroll never blocked (passive, no preventDefault).
 * Scroll coupling (Shifat 2026-12-30): mouse/pen hover stays glued
 * 1:1 while scrolling — the layer re-targets the row under the
 * stationary pointer every scroll frame with zero move transition
 * (no lag, no vanish); pointer row-to-row glide keeps its 300ms.
 * Layout morph (2026-12-29): containers carry native `layout`, so a
 * list/group morphs size+position when rows are added, removed,
 * reordered, filtered or expanded, and ancestors morph with it.
 * The hover pill itself is untouched (shared StateLayer glide).
 * Layout-shift coupling (2026-12-30): growth above the focused
 * card pushes it without resizing it; the layer re-measures from
 * container/sibling resizes and snaps glued to the moved card,
 * focus anchor carried with it (hover re-hit-tests by itself).
 * Focus leaving the container shrinks the layer too (blur to a
 * non-focusable area / tab out): focus-in alone never fired on
 * the way out, so the surface stayed stuck on the last card.
 * Resting-mouse guard (2026-12-30): Tab focus-scroll moves rows
 * under a stationary mouse; scroll coupling / re-hit-test
 * pointerover then stole or shrank the keyboard-focus surface.
 * While focus anchors the layer, only a real pointer move hands
 * it to hover — scroll and stationary re-hit-tests never do.
 * A real move also revives hover after the layer shrank for a
 * non-row focus/pointer target (Back): moving inside one row
 * fires no pointerover, so hover stayed dead under a moving mouse.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { useTheme } from './sub-components/theme-shim';
import { shadeTokens } from '../../theme';
import { stateLayerGrowTransition, stateLayerMoveTransition, stateLayerShrinkTransition } from '../../motion';
import { beginScrub, moveScrub, endScrubSuppressesClick, suppressNextClick, type ScrubState } from '../../touch-scrub';

interface HoverPillRowsProps {
  as?: 'div' | 'ul' | 'nav';
  /** Page/section enter morph (scale + offset, zero fade). */
  initial?: unknown;
  animate?: unknown;
  exit?: unknown;
  className?: string;
  role?: string;
  'aria-label'?: string;
  pillRadius?: string | number;
  /** Visual pill inset from row top/bottom (sidebar tight rows); hit row unchanged. */
  pillInsetY?: number;
  /** Sidebar/selectors: scroll blocked while scrubbing (touch-action none). */
  scrubBlocksScroll?: boolean;
  children: React.ReactNode;
}

interface Rect { top: number; left: number; width: number; height: number; radius: string }


interface HoverLayer {
  handlers: Record<string, (e: never) => void>;
  layer: React.ReactNode;
}

// One shared layer for grouped lists (Settings): nested HoverPillRows
// delegate to the group, so the same StateLayer springs group to group
// instead of dying and retriggering at every group boundary.
const HoverLayerContext = createContext<HoverLayer | null>(null);

function useHoverLayer(pillRadius?: string | number, pillInsetY = 0): HoverLayer & { containerRef: React.RefObject<HTMLElement | null> } {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLElement | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [visible, setVisible] = useState(false);
  // Fresh layer per touch: grow always starts new at the new drag point.
  const [generation, setGeneration] = useState(0);
  const rowRef = useRef<HTMLElement | null>(null);
  // Active hover target as state so the ResizeObserver below can
  // follow expandable cards: when a disclosure morphs open/closed
  // under the pointer, the ONE shared StateLayer re-measures the
  // full card (header + body) every frame and morphs with it —
  // clipped to the card radius, never stuck at the button-row size.
  const [activeEl, setActiveEl] = useState<HTMLElement | null>(null);
  const scrubRef = useRef<ScrubState | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number; type: string } | null>(null);
  // Mouse/pen physically inside the container right now, so a focus
  // blur can tell a real resting hover from a stale last position.
  const pointerInsideRef = useRef(false);
  const [scrollCoupled, setScrollCoupled] = useState(false);
  const scrollEndRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Layout-coupled: while the active card is being pushed by growth
  // above it, the layer snaps glued to it (zero move transition,
  // same coupling as scroll) instead of trailing 300ms behind.
  const [layoutCoupled, setLayoutCoupled] = useState(false);
  const layoutEndRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Focus anchors the circle at the card centre; pointer anchors it
  // at the real pointer. Only a card-centre anchor moves with the
  // card when layout pushes it, or the circle leaves the surface.
  const anchorOnCardRef = useRef(false);
  const rectRef = useRef<Rect | null>(null);
  // Pointer in container coords; circle centre follows it exactly
  // like Button StateLayer (motion values, no re-render per move).
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const circleX = useTransform(pointerX, (v) => v - (rectRef.current?.left ?? 0));
  const circleY = useTransform(pointerY, (v) => v - (rectRef.current?.top ?? 0));
  const trackPointer = (clientX: number, clientY: number) => {
    const c = containerRef.current; if (!c) return;
    const cr = c.getBoundingClientRect();
    pointerX.set(clientX - cr.left + c.scrollLeft);
    pointerY.set(clientY - cr.top + c.scrollTop);
  };

  const measure = (el: HTMLElement): Rect => {
    const c = containerRef.current!;
    const cr = c.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const inset = Math.min(pillInsetY, Math.max(0, (r.height - 1) / 2));
    return {
      top: r.top - cr.top + c.scrollTop + inset,
      left: r.left - cr.left + c.scrollLeft,
      width: r.width,
      height: r.height - inset * 2,
      radius: pillRadius != null ? String(pillRadius)
        : getComputedStyle(el).borderRadius || '0px',
    };
  };

  // A pointer event at the exact resting coordinates is a re-hit-test
  // (content scrolled/moved under a stationary mouse), not intent.
  const stationaryPointer = (e: React.PointerEvent) => {
    const last = lastPointerRef.current;
    return !!last && e.clientX === last.x && e.clientY === last.y;
  };

  const handlePointerOver = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    pointerInsideRef.current = true;
    // Keyboard focus owns the surface until the pointer really moves:
    // a stationary re-hit-test must not retarget it or shrink it via
    // the non-row branch below.
    if (anchorOnCardRef.current && stationaryPointer(e)) return;
    const el = (e.target as HTMLElement).closest?.('[data-hover-row]') as HTMLElement | null;
    const next = el && containerRef.current?.contains(el) ? el : null;
    // Gap between rows: keep the same layer visible — hiding here
    // retriggered grow/shrink on every row crossing (frame RCA).
    // But entering a non-row control (expanded Connector buttons,
    // inputs, links) shrinks it: those carry their own Button
    // StateLayer, and a stuck pill behind them reads broken.
    if (!next) {
      if ((e.target as HTMLElement).closest?.('button, a, input, select, textarea, [role="button"]')) leave();
      return;
    }
    lastPointerRef.current = { x: e.clientX, y: e.clientY, type: e.pointerType };
    anchorOnCardRef.current = false;
    trackPointer(e.clientX, e.clientY);
    if (next !== rowRef.current) {
      rowRef.current = next; setActiveEl(next);
      const r = measure(next); rectRef.current = r; setRect(r);
    }
    setVisible(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') { handleTouchMove(e); return; }
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    pointerInsideRef.current = true;
    // A real move while keyboard focus anchors the layer is hover
    // intent: hand over through the same retarget path as pointerover
    // (moving inside one row fires no pointerover to do it). Same
    // when the layer already shrank (focus on a non-row control like
    // Back, pointer on a non-row control): no active row means a
    // real move inside a row must revive hover, not stay dead until
    // the pointer crosses a child boundary and pointerover fires.
    if ((anchorOnCardRef.current || !rowRef.current) && !stationaryPointer(e)) { handlePointerOver(e); return; }
    lastPointerRef.current = { x: e.clientX, y: e.clientY, type: e.pointerType };
    trackPointer(e.clientX, e.clientY);
  };

  const leave = () => { setVisible(false); rowRef.current = null; setActiveEl(null); anchorOnCardRef.current = false; };
  // Keyboard: the same shared pill follows focus row to row (grow
  // origin = row centre); focus on a non-row control shrinks it.
  const handleFocus = (e: React.FocusEvent) => {
    const el = (e.target as HTMLElement).closest?.('[data-hover-row]') as HTMLElement | null;
    const next = el && containerRef.current?.contains(el) ? el : null;
    if (!next) { leave(); return; }
    const r = next.getBoundingClientRect();
    anchorOnCardRef.current = true;
    trackPointer(r.left + r.width / 2, r.top + r.height / 2);
    if (next !== rowRef.current) {
      rowRef.current = next; setActiveEl(next);
      const rect = measure(next); rectRef.current = rect; setRect(rect);
    }
    setVisible(true);
  };
  const handlePointerLeave = (e: React.PointerEvent) => {
    // Moving into another grouped list under the same layer is not a
    // leave: shrinking here retriggered grow at the next group.
    const next = e.relatedTarget as Node | null;
    if (next && containerRef.current?.contains(next)) return;
    pointerInsideRef.current = false;
    // Content scrolling away from a stationary mouse is not the user
    // leaving: never shrink the keyboard-focus surface for it.
    if (anchorOnCardRef.current && stationaryPointer(e)) return;
    leave();
  };

  const rowAt = (x: number, y: number): HTMLElement | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const row = el?.closest?.('[data-hover-row]') as HTMLElement | null;
    return row && containerRef.current?.contains(row) ? row : null;
  };
  const showRow = (row: HTMLElement | null) => {
    if (!row) { leave(); return; }
    if (row !== rowRef.current) {
      rowRef.current = row; setActiveEl(row);
      const r = measure(row); rectRef.current = r; setRect(r);
    }
    setVisible(true);
  };
  // Focus leaving the container (tab out, click on a non-focusable
  // area) shrinks the layer: handleFocus only fires on the way in,
  // so without this the surface stayed visible stuck on the last
  // focused card after focus was gone. Focus moving inside the
  // container is handleFocus's call. A mouse/pen still resting on
  // a row keeps its hover surface, re-anchored to the pointer.
  const handleBlur = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && containerRef.current?.contains(next)) return;
    const last = lastPointerRef.current;
    const hoverRow = pointerInsideRef.current && last && last.type !== 'touch'
      ? rowAt(last.x, last.y) : null;
    if (hoverRow) {
      anchorOnCardRef.current = false;
      trackPointer(last!.x, last!.y);
      showRow(hoverRow);
      return;
    }
    leave();
  };
  const handleTouchDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    anchorOnCardRef.current = false;
    scrubRef.current = beginScrub(e.clientX, e.clientY);
    rowRef.current = null; setActiveEl(null);
    setGeneration((g) => g + 1);
    trackPointer(e.clientX, e.clientY);
    showRow(rowAt(e.clientX, e.clientY));
  };
  const handleTouchMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !scrubRef.current) return;
    scrubRef.current = moveScrub(scrubRef.current, e.clientX, e.clientY);
    trackPointer(e.clientX, e.clientY);
    if (scrubRef.current.scrubbing) showRow(rowAt(e.clientX, e.clientY));
  };
  const handleTouchEnd = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (endScrubSuppressesClick(scrubRef.current)) suppressNextClick();
    scrubRef.current = null;
    leave(); // lift/leave/scroll-cancel restores (shrinks)
  };

  // Full-area card morph: re-measure the active target while it
  // resizes (accordion height morph, nested layout propagation).
  // The layer's width/height follow the card; grow/shrink stays
  // scale-only at constant opacity (zero fade).
  useEffect(() => {
    if (!activeEl || !visible || typeof ResizeObserver === 'undefined') return;
    const container = containerRef.current;
    if (!container) return;
    let raf = 0;
    let frames = 0;
    const follow = () => {
      raf = 0;
      if (rowRef.current !== activeEl || !containerRef.current) return;
      const r = measure(activeEl);
      const prev = rectRef.current;
      if (!prev || Math.abs(prev.top - r.top) > 0.5 || Math.abs(prev.left - r.left) > 0.5
        || Math.abs(prev.width - r.width) > 0.5 || Math.abs(prev.height - r.height) > 0.5) {
        // Position-only shift (growth above pushes the focused card
        // down, its own size unchanged): snap glued like scroll
        // coupling, and carry a card-centre focus anchor with the
        // card so the circle stays inside the surface.
        if (prev && anchorOnCardRef.current) {
          pointerX.set(pointerX.get() + (r.left - prev.left));
          pointerY.set(pointerY.get() + (r.top - prev.top));
        }
        rectRef.current = r; setRect(r);
        setLayoutCoupled(true);
        if (layoutEndRef.current) clearTimeout(layoutEndRef.current);
        layoutEndRef.current = setTimeout(() => setLayoutCoupled(false), shadeTokens.Time['1x']);
      }
      // Instant in-body growth (e.g. a refusal alert mounting inside
      // an open card) layout-morphs the card via transform: the
      // layout box is final at once, so ResizeObserver fires once
      // while the bounding rect still shows the old size and never
      // again — the layer stayed at the pre-growth height, leaving
      // the new content below the surface. Follow the transform
      // frame by frame until it settles so the surface morphs glued
      // to the card (height only, zero fade). Height-in-flow growth
      // (accordion open) re-fires the observer every frame instead.
      if (getComputedStyle(activeEl).transform !== 'none' && frames++ < 120) {
        raf = requestAnimationFrame(follow);
      }
    };
    const schedule = () => { frames = 0; if (!raf) raf = requestAnimationFrame(follow); };
    const ro = new ResizeObserver(schedule);
    ro.observe(activeEl);
    // Position-only shift: the active card's own size never changes
    // when growth above it (accordion/alert/async content) pushes it
    // down, so observing it alone never fires and the surface stayed
    // highlighting the old spot while keyboard focus sat on the
    // moved card. What does resize is the growing branch: the
    // container/direct children in flow lists, the card's ancestors
    // (its list/group) inside a fixed-height scroll container, or a
    // sibling of an ancestor (growth in the group above). Watch all
    // of those, plus direct-child insertions above the card. Hover
    // needs none of this — the browser re-hit-tests the stationary
    // pointer and retargets — focus has no such event.
    ro.observe(container);
    for (const child of container.children) ro.observe(child);
    let ancestor = activeEl.parentElement;
    while (ancestor && ancestor !== container) {
      ro.observe(ancestor);
      if (ancestor.parentElement) {
        for (const sibling of ancestor.parentElement.children) ro.observe(sibling);
      }
      ancestor = ancestor.parentElement;
    }
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule);
    mo?.observe(container, { childList: true });
    return () => {
      ro.disconnect(); mo?.disconnect();
      if (raf) cancelAnimationFrame(raf);
      if (layoutEndRef.current) clearTimeout(layoutEndRef.current);
      setLayoutCoupled(false);
    };
    // measure is stable enough: it only reads refs + pillRadius.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEl, visible]);

  /* Scroll-coupled hover: every scroll frame, re-target the row
     now under the stationary pointer and snap the layer to it
     (scrollCoupled zeroes the move transition below), so the pill
     tracks content 1:1 instead of vanishing or lagging behind. */
  const handleScroll = () => {
    // Keyboard focus anchors the layer inside the scrolling content,
    // so it already travels glued to the focused card. Retargeting to
    // the resting mouse here stole/shrank it on every Tab
    // focus-scroll; scroll coupling is for hover only.
    if (anchorOnCardRef.current) return;
    const last = lastPointerRef.current;
    if (!last || last.type === 'touch') { leave(); return; }
    if (!visible && !rowRef.current) return;
    anchorOnCardRef.current = false;
    setScrollCoupled(true);
    if (scrollEndRef.current) clearTimeout(scrollEndRef.current);
    scrollEndRef.current = setTimeout(() => setScrollCoupled(false), shadeTokens.Time['1x']);
    trackPointer(last.x, last.y);
    const row = rowAt(last.x, last.y);
    if (!row) { leave(); return; }
    rowRef.current = row; setActiveEl(row);
    const r = measure(row); rectRef.current = r; setRect(r);
    setVisible(true);
  };

  const layer = rect ? (
    <motion.span
      key={`hover-state-layer-${generation}`}
      aria-hidden="true"
      initial={false}
      animate={{ x: rect.left, y: rect.top }}
      transition={reducedMotion || scrollCoupled || layoutCoupled ? { duration: 0 } : {
        x: stateLayerMoveTransition, y: stateLayerMoveTransition,
      }}
      style={{
        position: 'absolute', top: 0, left: 0,
        width: rect.width, height: rect.height,
        zIndex: 0, pointerEvents: 'none',
        borderRadius: rect.radius, overflow: 'hidden',
      }}
    >
      {/* Exact Button StateLayer circle: grows from the pointer,
          shrinks back to it, constant Opacity.Hover. */}
      <motion.span
        initial={{ scale: 0 }}
        animate={{ scale: visible ? 1 : 0 }}
        transition={reducedMotion ? { duration: 0 } : (visible ? stateLayerGrowTransition : stateLayerShrinkTransition)}
        style={{
          position: 'absolute', left: circleX, top: circleY,
          width: Math.hypot(rect.width, rect.height) * 2,
          height: Math.hypot(rect.width, rect.height) * 2,
          x: '-50%', y: '-50%', borderRadius: '50%',
          pointerEvents: 'none',
          backgroundColor: theme.Color.Base.Content[1],
          opacity: shadeTokens.Opacity.Hover,
        }}
      />
    </motion.span>
  ) : null;

  return {
    containerRef,
    layer,
    handlers: {
      onPointerOver: handlePointerOver,
      onPointerLeave: handlePointerLeave,
      onPointerDown: handleTouchDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handleTouchEnd,
      onPointerCancel: handleTouchEnd,
      onScrollCapture: handleScroll,
      onFocusCapture: handleFocus,
      onBlurCapture: handleBlur,
    },
  };
}

export const HoverLayerGroup: React.FC<{
  className?: string;
  pillRadius?: string | number;
  initial?: unknown;
  animate?: unknown;
  exit?: unknown;
  children: React.ReactNode;
}> = ({ className, pillRadius, initial, animate, exit, children }) => {
  const shared = useContext(HoverLayerContext);
  const { containerRef, layer, handlers } = useHoverLayer(pillRadius);
  // Nested group delegates: still exactly one layer for all Settings.
  if (shared) return <motion.div layout="position" initial={initial as never} animate={animate as never} exit={exit as never} className={className} style={{ position: 'relative' }}>{children}</motion.div>;
  return (
    <motion.div layout="position" initial={initial as never} animate={animate as never} exit={exit as never} ref={containerRef as React.RefObject<HTMLDivElement>} className={className}
      style={{ position: 'relative' }} {...handlers}>
      <HoverLayerContext.Provider value={{ layer: null, handlers }}>
        {layer}
        {children}
      </HoverLayerContext.Provider>
    </motion.div>
  );
};

export const HoverPillRows: React.FC<HoverPillRowsProps> = ({
  as = 'div', className, role, 'aria-label': ariaLabel, pillRadius, pillInsetY, scrubBlocksScroll, initial, animate, exit, children,
}) => {
  const shared = useContext(HoverLayerContext);
  const own = useHoverLayer(pillRadius, pillInsetY);
  return React.createElement(
    motion[as] as React.ElementType,
    {
      layout: "position",
      initial, animate, exit,
      ref: shared ? undefined : own.containerRef,
      className, role, 'aria-label': ariaLabel,
      style: { position: 'relative' as const, ...(scrubBlocksScroll ? { touchAction: 'none' as const } : {}) },
      ...(shared ? {} : own.handlers),
    },
    <>
      {shared ? null : own.layer}
      {children}
    </>,
  );
};

export default HoverPillRows;
