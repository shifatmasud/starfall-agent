/**
 * Row hover = one free Button StateLayer background that moves
 * smoothly between rows (Shifat 2026-12-22: "Use Button state layer
 * for every hover" + "Hover pill free bg layer moves smooth, not
 * per-row retrigger" + "Same state layer grows shrinks").
 * Exactly one layer per container: it never remounts per row, so
 * moving row to row springs the same layer (Select pill spring
 * 500/38) instead of fading a new one in. Enter grows it, leave
 * shrinks it — same layer, Time.3x = 300ms both ways.
 * Look = exact Button StateLayer: Content 1 at Opacity.Hover.
 * Touch scrub: drag over rows moves the same layer, lift/leave/
 * scroll-cancel shrinks it, tap opens, drag never navigates,
 * vertical scroll never blocked (passive, no preventDefault).
 */
import React, { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useTheme } from './sub-components/theme-shim';
import { shadeTokens } from '../../theme';
import { beginScrub, moveScrub, endScrubSuppressesClick, suppressNextClick, type ScrubState } from '../../touch-scrub';

interface HoverPillRowsProps {
  as?: 'div' | 'ul' | 'nav';
  className?: string;
  role?: string;
  'aria-label'?: string;
  pillRadius?: string | number;
  /** Sidebar/selectors: scroll blocked while scrubbing (touch-action none). */
  scrubBlocksScroll?: boolean;
  children: React.ReactNode;
}

interface Rect { top: number; left: number; width: number; height: number; radius: string }

const MOVE = { type: 'spring', stiffness: 500, damping: 38 } as const;
const GROW = { duration: shadeTokens.Time["3x"] / 1000, ease: [0.22, 1, 0.36, 1] as const };
const SHRINK = { duration: shadeTokens.Time["3x"] / 1000, ease: [0.4, 0, 1, 1] as const };

export const HoverPillRows: React.FC<HoverPillRowsProps> = ({
  as = 'div', className, role, 'aria-label': ariaLabel, pillRadius, scrubBlocksScroll, children,
}) => {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLElement | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [visible, setVisible] = useState(false);
  const rowRef = useRef<HTMLElement | null>(null);
  const scrubRef = useRef<ScrubState | null>(null);

  const measure = (el: HTMLElement): Rect => {
    const c = containerRef.current!;
    const cr = c.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      top: r.top - cr.top + c.scrollTop,
      left: r.left - cr.left + c.scrollLeft,
      width: r.width,
      height: r.height,
      radius: pillRadius != null ? String(pillRadius)
        : getComputedStyle(el).borderRadius || '0px',
    };
  };

  const handlePointerOver = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const el = (e.target as HTMLElement).closest?.('[data-hover-row]') as HTMLElement | null;
    const next = el && containerRef.current?.contains(el) ? el : null;
    // Gap between rows: keep the same layer visible — hiding here
    // retriggered grow/shrink on every row crossing (frame RCA).
    if (!next) return;
    if (next !== rowRef.current) {
      rowRef.current = next;
      setRect(measure(next));
    }
    setVisible(true);
  };

  const leave = () => { setVisible(false); rowRef.current = null; };

  const rowAt = (x: number, y: number): HTMLElement | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const row = el?.closest?.('[data-hover-row]') as HTMLElement | null;
    return row && containerRef.current?.contains(row) ? row : null;
  };
  const showRow = (row: HTMLElement | null) => {
    if (!row) { leave(); return; }
    if (row !== rowRef.current) { rowRef.current = row; setRect(measure(row)); }
    setVisible(true);
  };
  const handleTouchDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    scrubRef.current = beginScrub(e.clientX, e.clientY);
    showRow(rowAt(e.clientX, e.clientY));
  };
  const handleTouchMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch' || !scrubRef.current) return;
    scrubRef.current = moveScrub(scrubRef.current, e.clientX, e.clientY);
    if (scrubRef.current.scrubbing) showRow(rowAt(e.clientX, e.clientY));
  };
  const handleTouchEnd = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (endScrubSuppressesClick(scrubRef.current)) suppressNextClick();
    scrubRef.current = null;
    leave(); // lift/leave/scroll-cancel restores (shrinks)
  };

  return React.createElement(
    as,
    {
      ref: containerRef, className, role, 'aria-label': ariaLabel,
      style: { position: 'relative' as const, ...(scrubBlocksScroll ? { touchAction: 'none' as const } : {}) },
      onPointerOver: handlePointerOver,
      onPointerLeave: leave,
      onPointerDown: handleTouchDown,
      onPointerMove: handleTouchMove,
      onPointerUp: handleTouchEnd,
      onPointerCancel: handleTouchEnd,
    },
    <>
      {rect && (
        <motion.span
          key="hover-state-layer"
          aria-hidden="true"
          initial={false}
          animate={{
            top: rect.top, left: rect.left, width: rect.width, height: rect.height,
            opacity: visible ? 1 : 0,
            scale: visible ? 1 : 0.96,
          }}
          transition={reducedMotion ? { duration: 0 } : {
            top: MOVE, left: MOVE, width: MOVE, height: MOVE,
            opacity: visible ? GROW : SHRINK,
            scale: visible ? GROW : SHRINK,
          }}
          style={{
            position: 'absolute', zIndex: 0, pointerEvents: 'none',
            borderRadius: rect.radius, overflow: 'hidden',
          }}
        >
          <span style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            backgroundColor: theme.Color.Base.Content[1],
            opacity: shadeTokens.Opacity.Hover,
          }} />
        </motion.span>
      )}
      {children}
    </>,
  );
};

export default HoverPillRows;
