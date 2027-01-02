/**
 * Cloned from Shade-DS components/Core/TextArea.tsx, MIT, Shifat Masud
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * STARFALL ADAPTATION NOTE (exact code + dependencies, 2026-12-22):
 * - Imports adapted to ./sub-components/theme-shim and ../../services/soundService
 *   (exact Shade-DS Theme.tsx tokens + sound service, already in Starfall).
 * - placeholder/ariaLabel/autoComplete/rows/className/onKeyDown/onPaste/onDrop
 *   passthrough only; exact Expressive.Data type, Surface[3], Radius.M,
 *   Space.12XL min height, sounds unchanged. Callers may pass Surface[2] +
 *   Radius.L via upstream style prop to read on white settings (Input lesson).
 */
import React from 'react';
import { motion } from 'framer-motion';
import { useTheme } from './sub-components/theme-shim';
import { playSound, playTypingSound } from '../../services/soundService';

interface TextAreaProps {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  style?: React.CSSProperties;
  placeholder?: string;
  ariaLabel?: string;
  autoComplete?: string;
  rows?: number;
  className?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLTextAreaElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLTextAreaElement>) => void;
}

const TextArea: React.FC<TextAreaProps> = ({ value, onChange, onFocus, onBlur, style, placeholder, ariaLabel, autoComplete, rows, className, onKeyDown, onPaste, onDrop, onDragOver }) => {
  const { theme } = useTheme();
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  // Hug the text (visual audit 2027-01-02): fixed rows clipped the
  // last line half-visible on phone (64px box, 84px of text) with a
  // hidden inner scroll, so the end of a memory could not be read
  // before Save. Grow to fit; minHeight token still floors it.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // minHeight, not height: callers pass flex:1 for row width, which
    // on phone (column field-row) makes the height basis 0 and would
    // shrink a set height back to the floor. Nothing shrinks below
    // minHeight, and the token floor is kept for short text.
    if (!el.dataset.minFloor) el.dataset.minFloor = String(parseFloat(getComputedStyle(el).minHeight) || 0);
    el.style.minHeight = '0px';
    el.style.minHeight = `${Math.max(el.scrollHeight, Number(el.dataset.minFloor))}px`;
  }, [value]);

  const baseStyle: React.CSSProperties = {
    ...theme.Type.Expressive.Data,
    width: '100%',
    minHeight: theme.space['Space.12XL'],
    backgroundColor: theme.Color.Base.Surface[3],
    padding: theme.space['Space.M'],
    borderRadius: theme.radius['Radius.M'],
    // Custom border only (Shifat 2026-12-30): Theme getBorder1px inset
    // ring, all sides same, zero clipping — same resting border as
    // Input/Select; never plain CSS border. Caller style may repaint
    // background/radius, the ring stays.
    ...theme.border.getBorder1px(theme.Color.Base.Surface[3]),
    color: theme.Color.Base.Content[1],
    resize: 'none',
    // No inline outline none: it overrides the global :focus-visible
    // 2px token ring (styles.css) and, with no replacement border,
    // made focus invisible in the custom headers field (2026-12-30
    // audit, measured outline none / shadow none while focused).
  };

  return (
    <motion.textarea
      layout
      ref={ref}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoComplete={autoComplete}
      rows={rows}
      className={className}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onChange={(e) => {
        onChange(e);
        playTypingSound();
      }}
      onFocus={() => {
        playSound('press');
        if (onFocus) onFocus();
      }}
      onBlur={() => {
        playSound('release');
        if (onBlur) onBlur();
      }}
      spellCheck={false}
      style={{ ...baseStyle, ...style }}
    />
  );
};


export default TextArea;
