/**
 * Cloned from Shade-DS components/Core/Accordion.tsx, MIT, Shifat Masud
 *
 * STARFALL ADAPTATION NOTE (imports only, component code exact):
 * - Plus icon: phosphor-react -> @phosphor-icons/react (same icon set).
 * - useTheme: ../../Theme.tsx -> ./sub-components/theme-shim (exact Theme.tsx
 *   tokens via src/theme.ts, reactive light/dark, same shape as Button clone).
 * - playSound: exact Shade-DS services/soundService.ts at ../../services/soundService.
 * STARFALL OVERRIDE (Shifat 2026-12-21): body animation is height only —
 * no opacity fade, no blur, no masked y-slide, no layout FLIP (all read as
 * blur/fade on weak phones). Blur/fade is page-transition only.
 * Connector rows keep their rich settings-row header (name/status/chevron) and
 * reuse this component's exact masked-slide animation via AccordionBody in
 * App.tsx; this component is the canonical Shade-DS accordion for title rows.
 * Layout morph (2026-12-29): container carries native `layout` and the
 * body height-morphs in flow, so ancestors/siblings morph when this
 * accordion (or a nested one inside it) expands. Zero fade.
 */
import React, { useEffect, useId, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus } from '@phosphor-icons/react/dist/csr/Plus';
import { useTheme } from './sub-components/theme-shim';
import { playSound } from '../../services/soundService';
import { easeOutBack, easeInBack, accordionOpenTransition, accordionCloseTransition } from '../../motion';

interface AccordionProps {
  title: string;
  ariaLabel?: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}

const Accordion: React.FC<AccordionProps> = ({ title, ariaLabel, children, defaultOpen = false }) => {
  const { theme } = useTheme();
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [isHovered, setIsHovered] = useState(false);
  const [settled, setSettled] = useState(false);
  const bodyId = useId();
  // Settle on token time too: onAnimationComplete can miss when layout
  // already sizes the box, leaving overflow hidden forever (clipping
  // hunt 2026-12-30). Time.3x = accordion open duration token.
  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => setSettled(true), parseInt(theme.time['Time.3x']));
    return () => clearTimeout(t);
  }, [isOpen, theme]);

  const containerStyle: React.CSSProperties = {
    marginBottom: theme.space['Space.S'],
    borderRadius: theme.radius['Radius.M'],
    width: '100%',
    height: 'auto',
    flex: 'none',
    position: 'relative',
    overflow: 'visible',
  };

  const headerStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: `${theme.space['Space.M']} ${theme.space['Space.L']}`,
    cursor: 'pointer',
    userSelect: 'none',
    backgroundColor: 'transparent',
    position: 'relative',
    borderRadius: theme.radius['Radius.M'],
    // >=48px touch target: Space.5XL is exactly 48 (Shade-DS source).
    minHeight: theme.space['Space.5XL'],
    boxSizing: 'border-box',
  };

  const titleStyle: React.CSSProperties = {
    ...theme.Type.Readable.Label.S,
    color: isHovered || isOpen ? theme.Color.Base.Content[1] : theme.Color.Base.Content[2],
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    fontWeight: 600,
  };

  // Gestalt continuity: body text aligns with the header title (one
  // inset level, Space.L) instead of header inset + body padding +
  // body margin stacking into a card-in-card second level.
  const contentWrapperStyle: React.CSSProperties = {
    padding: `0 ${theme.space['Space.L']} ${theme.space['Space.M']}`,
  };

  return (
    <motion.div layout data-hover-row data-hover-card style={containerStyle}>
      {/* Expandable card: the ONE shared HoverLayerGroup StateLayer
          covers this whole card (header + expanded body), clipped
          to the card radius — never just the button/header row.
          Morph = full layout size/position + height, zero fade. */}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={bodyId}
        aria-label={ariaLabel}
        style={{ ...headerStyle, width: '100%', border: 'none', font: 'inherit', textAlign: 'left' }}
        onClick={() => {
          playSound('tick');
          setIsOpen(!isOpen);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') {
            playSound('whisper', 0.4);
          }
          setIsHovered(true);
        }}
        onPointerLeave={() => setIsHovered(false)}
      >
        <span style={titleStyle}>{title}</span>
        <motion.div
          layout="position"
          initial={false}
          animate={{ 
            rotate: isOpen ? 45 : 0,
            scale: isHovered ? 1.1 : 1,
            color: isOpen ? theme.Color.Base.Content[1] : theme.Color.Base.Content[2]
          }}
          transition={{ duration: parseInt(isOpen ? theme.time['Time.3x'] : theme.time['Time.2x']) / 1000, ease: isOpen ? easeOutBack : easeInBack }}
        >
          <Plus size={parseInt(theme.space['Space.L'])} weight="bold" aria-hidden="true" />
        </motion.div>
      </button>
      <AnimatePresence initial={false} onExitComplete={() => setSettled(false)}>
        {isOpen && (
          /* Height only: content is fully opaque and static; the clip grows.
             Outer layout wrapper propagates size changes to ancestors. */
          <motion.div layout key="content">
          <motion.div
            initial={{ height: 0 }}
            animate={{ height: 'auto', transition: accordionOpenTransition }}
            exit={{ height: 0, transition: accordionCloseTransition }}
            onAnimationComplete={() => setSettled(true)}
            style={{ overflow: settled && isOpen ? 'visible' : 'hidden' }}
          >
            <motion.div layout="position" id={bodyId} style={contentWrapperStyle}>
              {children}
            </motion.div>
          </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export default Accordion;
