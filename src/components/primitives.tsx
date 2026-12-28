/**
 * Shared UI primitives — extracted from App.tsx (modular DX refactor
 * 2026-12-21); markup, classes and motion identical.
 * AccordionBody: height only, fully opaque (blur/fade = page transition only).
 *
 * Layout morph (Shifat 2026-12-29): ALL layout size/position changes
 * morph, no jumpcuts, via native Framer Motion propagation only —
 * `layout` on parents/siblings/items, AnimatePresence for
 * mount/unmount, layoutId for shared elements, LayoutGroup for nested
 * groups. Children morph with parents and ancestors morph when a
 * child changes. Zero fade/opacity everywhere below: conditional
 * panels morph height in flow (ancestors/siblings follow every
 * frame), list items enter/exit with scale + Space-token offset
 * while layout siblings glide to their new positions.
 */
import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Accordion from "./core/Accordion";
import Toggle from "./core/Toggle";
import { shadeTokens } from "../theme";


/** Row/disclosure trigger — the one reusable raw-button primitive
 * (design-system lint, Shifat 2026-12-24). Full-width list rows and
 * disclosure headers are not Shade pill Buttons: they carry their own
 * token-styled classes (.settings-row-btn, .rail-chat-open, ...) and
 * the shared HoverPillRows StateLayer, so wrapping them in core Button
 * would add pill fill/padding/sound and degrade the row. This primitive
 * renders the identical button-element DOM; pill actions still use core
 * Button. check-tokens.mjs fails any raw button element outside core/** and
 * this definition, so new rows reuse this instead of hand-rolling. */
export const RowButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function RowButton({ type = "button", ...rest }, ref) {
    return <button ref={ref} type={type} {...rest} />;
  },
);

import { accordionCloseTransition, accordionOpenTransition, appearTransition, departTransition } from "../motion";
import { isReducedMotion } from "../route-motion";

/**
 * List-item morph props (add/remove/reorder/filter): spread onto a
 * motion.* item inside <AnimatePresence initial={false} mode="popLayout">.
 * The item itself settles with scale + a Space.S offset (zero fade);
 * exiting items pop out of flow so `layout` siblings/ancestors glide
 * to the new layout instead of jumping, and reorders morph position.
 * Parent must be positioned (HoverPillRows/ul stacks already are).
 */
export function useMorphItemProps() {
  const reduced = useReducedMotion();
  return {
    layout: !reduced,
    initial: reduced ? false : { scale: 0.98, y: shadeTokens.Space.S },
    animate: { scale: 1, y: 0, transition: appearTransition },
    exit: reduced
      ? { scale: 1, y: 0, transition: { duration: 0 } }
      : { scale: 0.98, y: shadeTokens.Space.S, transition: departTransition },
  } as const;
}

/**
 * Height-morph clip: content fully opaque and static while the clip
 * grows/shrinks in flow, so ancestors and siblings morph with it
 * every frame (never scale = zero text distortion). The outer
 * motion.div carries `layout` so instant inner changes while settled
 * (a nested panel appearing, text wrapping taller) still morph the
 * ancestor chain instead of jumping. `collapseGap` (a Shade Space
 * token in px) compensates one flex gap while collapsed, so a
 * gapped stack does not jump by one gap when the panel unmounts:
 * a static negative margin plus an equal spacer inside the height
 * clip gives the same open/closed geometry as animating the margin,
 * with height the only animated property (design-lint morph-layout).
 * `fill` is for a panel inside a flex-fill region (the rail chat
 * list): every wrapper layer carries flex:1 + min-height:0 as a
 * column, so the region keeps shrinking/scrolling when a sibling
 * (search bar) morphs open instead of the height:auto wrappers
 * pinning the content at full height and spilling it over the nav
 * below (search-open overlap RCA 2026-12-29). The region size then
 * morphs with the sibling every frame; swap content morphs via its
 * own enter/exit, zero fade.
 */
function HeightMorph({ className, collapseGap, role, fill, pageKey, id, children }: {
  id?: string;
  className?: string;
  pageKey?: string;
  role?: string;
  collapseGap?: number;
  fill?: boolean;
  children: ReactNode;
}) {
  const reduced = isReducedMotion();
  // Clip only while height animates; once settled, overflow visible so
  // focus outlines / success fill at the body edge are never cut
  // (Memory Save clip RCA 2026-12-22).
  const [settled, setSettled] = useState(false);
  const gap = collapseGap ?? 0;
  const fillStyle = fill
    ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" } as const
    : undefined;
  return (
    <motion.div layout={!reduced} data-morph-page={pageKey} style={{ marginBottom: -gap, ...fillStyle }}>
      <motion.div
        initial={reduced ? false : { height: 0 }}
        animate={{ height: "auto", transition: accordionOpenTransition }}
        exit={{ height: 0, transition: accordionCloseTransition }}
        transition={reduced ? { duration: 0 } : undefined}
        onAnimationComplete={() => setSettled(true)}
        style={{ overflow: settled ? "visible" : "hidden", ...fillStyle }}
      >
        {/* Children morph with the card: layout position propagates
            through nested layers, no nested jumpcuts, zero fade. */}
        <motion.div layout="position" id={id} className={className} role={role} style={fillStyle}>
          {children}
        </motion.div>
        {gap > 0 && <div aria-hidden="true" style={{ height: gap }} />}
      </motion.div>
    </motion.div>
  );
}

// Smooth accordion body — height only (Shifat 2026-12-21): content stays
// fully opaque and static while the clip grows/shrinks. No opacity, no
// blur, no masked y-slide, no animateLayout crossfade — blur/fade belongs
// to the page transition only. Height (never scale) = zero distortion.
// Nested accordions propagate: an inner expand grows this body in
// flow, so the card, page and siblings morph with it.
export function AccordionBody({ open, className = "settings-disclosure-body", collapseGap, id, children }: {
  id?: string;
  open: boolean;
  className?: string;
  collapseGap?: number;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <HeightMorph key="content" id={id} className={className} collapseGap={collapseGap}>
          {children}
        </HeightMorph>
      )}
    </AnimatePresence>
  );
}

/**
 * Conditional panel morph: same height-in-flow morph as AccordionBody
 * for non-accordion panels (search bar, confirm bar, notices, action
 * rows) so opening/closing pushes siblings/ancestors smoothly
 * instead of jumpcutting them. Zero fade.
 */
export function MorphPresence({ open, className, collapseGap, role, id, children }: {
  id?: string;
  open: boolean;
  className?: string;
  role?: string;
  collapseGap?: number;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <HeightMorph key="panel" id={id} className={className} collapseGap={collapseGap} role={role}>
          {children}
        </HeightMorph>
      )}
    </AnimatePresence>
  );
}

/**
 * Swap morph for mutually exclusive panels (connect <-> connected,
 * view <-> edit, confirm <-> action, one card state <-> another):
 * the old panel height-collapses, then the new one height-expands,
 * so the card/page/siblings morph through the size change with no
 * overlap and no fade. First mount is instant (initial={false}).
 */
export function MorphSwap({ activeKey, className, collapseGap, fill, children }: {
  activeKey: string;
  className?: string;
  collapseGap?: number;
  /** Panel fills a flex region (see HeightMorph): wrappers shrink
   *  with siblings instead of pinning content height. */
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <AnimatePresence initial={false} mode="wait">
      <HeightMorph key={activeKey} className={className} collapseGap={collapseGap} fill={fill}>
        {children}
      </HeightMorph>
    </AnimatePresence>
  );
}

/**
 * Whole page/view swap (main <-> settings, greeting <-> thread,
 * settings list <-> detail): exactly ONE page mounted at any frame.
 * The old `mode="popLayout"` page swap kept outgoing + incoming
 * mounted together; with zero fade both were fully opaque passing
 * through each other (measured 22 sampled frames, ~638k px² overlap
 * desktop, opacity 1 throughout — page-swap probe 2026-12-29).
 * `mode="wait"` removes the overlap by construction: the old page
 * departs (scale + Space.S, departTransition), unmounts, then the
 * new page appears (appearTransition) — sequential morph, constant
 * opacity, no jumpcut. `fill` pages keep the stage size (flex:1);
 * flow pages height-collapse/expand via HeightMorph so ancestors
 * and siblings (composer) morph frame by frame. First mount is
 * instant (initial={false}); reduced motion is instant both ways.
 * Mirrors Shade-DS Core MorphPageSwap.
 */
export function MorphPageSwap({ activeKey, fill, children }: {
  activeKey: string;
  fill?: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  if (!fill) {
    return (
      <AnimatePresence initial={false} mode="wait">
        <HeightMorph key={activeKey} pageKey={activeKey}>{children}</HeightMorph>
      </AnimatePresence>
    );
  }
  return (
    <AnimatePresence initial={false} mode="wait">
      <motion.div
        key={activeKey}
        data-morph-page={activeKey}
        initial={reduced ? false : { scale: 0.99, y: shadeTokens.Space.S }}
        animate={{ scale: 1, y: 0, transition: reduced ? { duration: 0 } : appearTransition }}
        exit={reduced
          ? { scale: 1, y: 0, transition: { duration: 0 } }
          : { scale: 0.99, y: -shadeTokens.Space.S, transition: departTransition }}
        style={{ flex: 1, minHeight: 0, minWidth: 0, width: "100%", display: "flex", flexDirection: "column" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

// Nested connector disclosure ("More options" / actions) — literal Shade-DS
// Accordion (src/components/core/Accordion.tsx), replacing native <details>
// whose instant open/close popped inside the accordion.
export function MoreDisclosure({ label, bodyClassName = "more-body", children }: {
  label: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <Accordion title={label}>
      <div className={bodyClassName}>{children}</div>
    </Accordion>
  );
}

export function LabelSlot({ active, candidates }: { active: string; candidates: string[] }) {
  return (
    <motion.span layout className="label-slot">
      {candidates.map((text) => (
        <span key={text} className={text === active ? undefined : "is-ghost"} aria-hidden={text !== active || undefined}>
          {text}
        </span>
      ))}
    </motion.span>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  stateText,
  disabled,
  onToggle,
}: {
  label: string;
  description?: string;
  checked: boolean;
  stateText?: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const morph = useMorphItemProps();
  return (
    <motion.div
      layout
      data-hover-row
      className="switch-row"
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onToggle(); }}
    >
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {description && <span className="switch-desc">{description}</span>}
      </span>
      <motion.span layout className="switch-meta" style={{ position: "relative" }}>
        <AnimatePresence initial={false} mode="popLayout">
          {stateText && (
            <motion.span key={stateText} {...morph} className="switch-state">{stateText}</motion.span>
          )}
        </AnimatePresence>
        <Toggle ariaLabel={label} isOn={checked} disabled={disabled} onToggle={onToggle} />
      </motion.span>
    </motion.div>
  );
}
