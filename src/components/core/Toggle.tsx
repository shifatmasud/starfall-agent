/**
 * Cloned from Shade-DS components/Core/Toggle.tsx, MIT, Shifat Masud
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * STARFALL ADAPTATION NOTE (exact code + dependencies, 2026-12-22):
 * - Imports adapted to ./sub-components/theme-shim and ../../services/soundService
 *   (exact Shade-DS Theme.tsx tokens + sound service, already in Starfall).
 * - Monochrome only (Shifat's pick): active track uses Base.Content[1]
 *   instead of upstream purple Active.Content[1]. Nothing else recolored.
 * - Optional label (SwitchRow already renders label/description/state),
 *   disabled, and switch semantics (role/aria-checked/keyboard) on the track;
 *   upstream geometry, springs, clip reveal, stretch and sound unchanged.
 */
import React, { useEffect } from 'react';
import { motion, useMotionValue, useSpring, useTransform, AnimatePresence } from 'framer-motion';
import { useTheme } from './sub-components/theme-shim';
import { playSound } from '../../services/soundService';
import { Spring, ComponentSize } from '../../designTokens.js';

interface ToggleProps {
  label?: string;
  ariaLabel?: string;
  isOn: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

const Toggle: React.FC<ToggleProps> = ({ label, ariaLabel, isOn, disabled, onToggle }) => {
  const { theme } = useTheme();

  const activeColor = theme.Color.Base.Content[1];

  const motionX = useMotionValue(isOn ? 16 : 0);
  const springX = useSpring(motionX, Spring.Toggle);

  useEffect(() => {
    motionX.set(isOn ? 16 : 0);
  }, [isOn, motionX]);

  const scaleX = useTransform(springX, [0, 8, 16], [1, 1.75, 1]);

  // >=48px hit/focus target (Space.5XL) around the exact 40x24 visual
  // track: the switch itself never grows, only its touch area does.
  const hitStyle: React.CSSProperties = {
    minWidth: theme.space['Space.5XL'],
    minHeight: theme.space['Space.5XL'],
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    cursor: disabled ? 'not-allowed' : 'pointer',
    flexShrink: 0,
    // Pill exceptions (2026-12-29): buttons + search + toggles +
    // chat prompt. Switch track/hit = Radius.Full, thumb circle.
    borderRadius: theme.radius['Radius.Full'],
  };

  const trackStyle: React.CSSProperties = {
    width: ComponentSize.Toggle.Width,
    height: ComponentSize.Toggle.Height,
    borderRadius: theme.radius['Radius.Full'],
    display: 'flex',
    alignItems: 'center',
    padding: ComponentSize.Toggle.Padding,
    cursor: disabled ? 'not-allowed' : 'pointer',
    flexShrink: 0,
    position: 'relative',
    overflow: 'hidden',
    // Off track = Base Surface 4 (Shifat 2026-12-31: another base
    // surface color to fix light mode, no ring): Surface 3 read
    // 1.21:1 on the Surface 1 page in light; Surface 4 reads
    // 1.37:1 light / 1.62:1 dark, thumb Surface 1 same contrast.
    backgroundColor: theme.Color.Base.Surface[4],
    boxSizing: 'border-box',
    // Disabled steps to Opacity.High, not Opacity.Disabled (visual
    // audit 2026-12-31): the off track is already the quietest surface
    // (1.37:1 light / 1.62:1 dark on the page) and the thumb is page
    // colour, so 0.4 composited the whole switch to 1.13:1 / 1.18:1 —
    // the blocked Notifications switch read as missing beside the
    // visible Pause switch. 0.8 keeps it quieter than enabled
    // (1.28:1 / 1.44:1) while the state stays perceptible; the row
    // words and not-allowed cursor carry why it cannot be tapped.
    opacity: disabled ? theme.opacity['Opacity.High'] : undefined,
  };

  const thumbStyle: React.CSSProperties = {
    width: ComponentSize.Toggle.Knob,
    height: ComponentSize.Toggle.Knob,
    borderRadius: '50%',
    backgroundColor: theme.Color.Base.Surface[1],
    boxShadow: theme.effects['Effect.Shadow.Drop.1'],
    position: 'relative',
    zIndex: 2,
  };

  const activate = () => {
    if (disabled) return;
    playSound('toggle');
    onToggle();
  };

  const track = (
    <motion.div
      layout
      role="switch"
      aria-checked={isOn}
      aria-label={ariaLabel ?? label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      style={hitStyle}
      onClick={(e) => {
        e.stopPropagation();
        activate();
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          activate();
        }
      }}
    >
     <div style={trackStyle} aria-hidden="true">
      <AnimatePresence mode="popLayout">
        {isOn && (
          <motion.div
            key="active-bg"
            initial={{ clipPath: 'inset(0 100% 0 0)' }}
            animate={{ clipPath: 'inset(0 0% 0 0)' }}
            exit={{ clipPath: 'inset(0 0 0 100%)' }}
            transition={Spring.ToggleTrack}
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: activeColor,
              zIndex: 1,
            }}
          />
        )}
      </AnimatePresence>
      <motion.div
        layout="size"
        transition={Spring.ToggleKnob}
        style={{
          ...thumbStyle,
          x: springX,
          scaleX,
          originX: 0.5,
          originY: 0.5
        }}
      />
     </div>
    </motion.div>
  );

  if (!label) return track;

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
      <label style={{ ...theme.Type.Readable.Label.S, color: theme.Color.Base.Content[2] }}>
        {label}
      </label>
      {track}
    </div>
  );
};

export default Toggle;
