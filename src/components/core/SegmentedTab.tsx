/**
 * Cloned from Shade-DS components/Core/SegmentedTab.tsx, MIT, Shifat Masud
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * STARFALL ADAPTATION NOTE (exact code + dependencies, 2026-12-22):
 * - Imports adapted to ./sub-components/theme-shim and ../../services/soundService
 *   (exact Shade-DS Theme.tsx tokens + sound service, already in Starfall).
 * - Plain CSS borders replaced with Theme.tsx custom getBorder1px technique
 *   (standing rule: no CSS borders, Theme.tsx custom ones only).
 * - Optional `layoutId` prop; when omitted it is namespaced per instance
 *   with useId so multiple groups never share one sliding pill.
 * - type="button", aria-pressed, keyboard activation (click detail 0), and
 *   Height.M (44px) touch height; upstream geometry/motion/sound unchanged.
 */
import React, { useId, useRef } from 'react';
import { motion } from 'framer-motion';
import { useTheme } from './sub-components/theme-shim';
import { playSound } from '../../services/soundService';
import { Spring } from '../../designTokens.js';

interface SegmentedTabProps {
  tabs: { id: string; title: string; icon?: React.ReactNode }[];
  activeTab: string;
  onTabClick: (id: string) => void;
  layoutId?: string;
  ariaLabel?: string;
}

const SegmentedTab: React.FC<SegmentedTabProps> = ({ tabs, activeTab, onTabClick, layoutId, ariaLabel }) => {
  const { theme } = useTheme();
  const instanceId = useId();
  const pillLayoutId = layoutId ?? `segmented-tab-active-${instanceId}`;
  const scrubbingRef = useRef(false);
  // Columns touch scrub: drag across columns, active pill follows;
  // scroll blocked while scrubbing (touch-action none on container).
  const scrubTo = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const btn = el?.closest?.('[data-segmented-tab]') as HTMLElement | null;
    const id = btn?.getAttribute('data-segmented-tab');
    if (id && id !== activeTab) { playSound('tick'); onTabClick(id); }
  };

  return (
    <motion.div layout role="group" aria-label={ariaLabel}
      onPointerDown={(e) => { if (e.pointerType === 'touch') scrubbingRef.current = true; }}
      onPointerMove={(e) => { if (e.pointerType === 'touch' && scrubbingRef.current) scrubTo(e.clientX, e.clientY); }}
      onPointerUp={() => { scrubbingRef.current = false; }}
      onPointerCancel={() => { scrubbingRef.current = false; }}
      style={{ touchAction: 'none',
      display: 'flex',
      width: '100%',
      padding: theme.space['Space.2XS'],
      backgroundColor: theme.Color.Base.Surface[3], // figure-ground: card is Surface[2], track must differ (2026-12-29); active stays Surface[1]
      borderRadius: theme.radius['Radius.M'],
      ...theme.border.getBorder1px(theme.Color.Base.Surface[3]),
      position: 'relative',
      gap: theme.space['Space.2XS'],
      boxSizing: 'border-box',
    }}>
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <motion.button
            layout
            key={tab.id}
            type="button"
            aria-pressed={isActive}
            data-segmented-tab={tab.id}
            onPointerDown={(e) => {
              e.preventDefault();
              playSound('tick');
              onTabClick(tab.id);
            }}
            onClick={(e) => {
              // Keyboard activation only; pointer already handled above.
              if (e.detail === 0) {
                playSound('tick');
                onTabClick(tab.id);
              }
            }}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: theme.space['Space.S'],
              minHeight: theme.space['Space.5XL'],
              minWidth: theme.space['Space.5XL'],
              // Inline Space.S (not L): a 4-tab group at 360px gives each
              // tab 76px; Space.L padding left 44px and "Balanced"/
              // "Deepest" wrapped mid-word (measured 2026-12-30).
              padding: `${theme.space['Space.S']} ${theme.space['Space.S']}`,
              backgroundColor: 'transparent',
              border: 'none',
              color: isActive ? theme.Color.Base.Content[1] : theme.Color.Base.Content[2],
              cursor: 'pointer',
              position: 'relative',
              zIndex: 1,
              ...theme.Type.Readable.Label.S,
              /* No text color animation in settings (Shifat 2026-12-30 22:53): label color swaps instantly, pill spring stays. */
              // Keyboard focus must show the global
              // :focus-visible 2px token ring (styles.css); inline none
              // made all 16 key-page tabs focus-invisible (2026-12-30).
              textAlign: 'center',
              whiteSpace: 'nowrap',
            }}
          >
            {isActive && (
              <motion.div
                layoutId={pillLayoutId}
                style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: theme.Color.Base.Surface[1],
                  borderRadius: `calc(${theme.radius['Radius.M']} - ${theme.space['Space.2XS']})`,
                  border: 'none',
                  boxShadow: `${theme.effects['Effect.Shadow.Drop.1']}, ${theme.border.getBorder1px(theme.Color.Base.Surface[3]).boxShadow}`,
                  zIndex: -1,
                }}
                transition={Spring.Segmented}
              />
            )}
            <motion.span layout="position" style={{ display: 'flex', alignItems: 'center', gap: theme.space['Space.S'], color: isActive ? theme.Color.Base.Content[1] : theme.Color.Base.Content[2] }}>
              {tab.icon}
              {tab.title}
            </motion.span>
          </motion.button>
        );
      })}
    </motion.div>
  );
};

export default SegmentedTab;
