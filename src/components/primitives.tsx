/**
 * Shared UI primitives — extracted from App.tsx (modular DX refactor
 * 2026-12-21); markup, classes and motion identical.
 * AccordionBody: height only, fully opaque (blur/fade = page transition only).
 *
 * Layout morph (Shifat 2026-12-29, corrected 2026-12-30): layout
 * changes morph, no jumpcuts, via native Framer Motion propagation
 * only — layout="position" on parents/siblings/items by default
 * (plain size layout scale-distorts text/icons: composer measured
 * scaleY 1.256 while typing), AnimatePresence for mount/unmount,
 * layoutId for shared elements, LayoutGroup for nested groups.
 * Size layout ONLY at Accordion, inputs, and where size genuinely
 * matters (allowlist in scripts/test-morph-layout.mjs). Children
 * morph with parents and ancestors morph when a child changes.
 * Zero fade/opacity everywhere below: conditional
 * panels morph height in flow (ancestors/siblings follow every
 * frame), list items enter/exit with scale + Space-token offset
 * while layout siblings glide to their new positions.
 */
import { forwardRef, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, motion, usePresence, useReducedMotion } from "framer-motion";
import Accordion from "./core/Accordion";
import Toggle from "./core/Toggle";
import { SwapText } from "./core/SwapText";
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
 * exiting items pop out of flow so layout="position" siblings glide
 * to the new layout instead of jumping, and reorders morph position.
 * Parent must be positioned (HoverPillRows/ul stacks already are).
 */
export function useMorphItemProps() {
  const reduced = useReducedMotion();
  return {
    layout: reduced ? false : "position",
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
 * motion.div carries plain size `layout` (Accordion exception,
 * Shifat 2026-12-30: size only at Accordion/inputs/size-matters) so
 * instant inner changes while settled still morph the ancestor
 * chain; the height clip below is real height, never scale, and
 * children carry layout="position" so text never distorts. `collapseGap` (a Shade Space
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
  const [isPresent, safeToRemove] = usePresence();
  // onAnimationComplete never fires when fill layout already sizes the
  // box (rail chat list measured overflow hidden forever, 2026-12-30
  // clipping hunt) — settle on the open-transition token time too.
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), shadeTokens.Time["3x"]);
    return () => clearTimeout(t);
  }, []);
  // Exit completion is ours to signal (2026-12-30 audit): the height
  // clip collapses to 0, but presence removal never arrived on its
  // own — closed search/confirm/paste panels stayed in the DOM
  // invisible with focusable controls and stale values at +4000ms,
  // and mode="wait" swaps (schedule list, ChatGPT connected) never
  // mounted the next panel. The close transition is the Subtle[2]
  // token, so removal lands exactly when the collapse ends.
  useEffect(() => {
    if (isPresent) return;
    const t = setTimeout(safeToRemove, reduced ? 0 : shadeTokens.Time.Subtle[2]);
    return () => clearTimeout(t);
  }, [isPresent, reduced, safeToRemove]);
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
        style={{ overflow: settled && isPresent ? "visible" : "hidden", ...fillStyle }}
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
 * settings list <-> detail): NO page transition at all (Shifat
 * 2026-12-30 22:33 "Rm transitions from page. No ease or spring").
 * Plain element only — no motion, no AnimatePresence, no ease, no
 * spring, no scale/slide/fade/wait. Exactly one page mounted; the
 * new page replaces the old in the same frame. `fill` pages keep
 * the stage size (flex:1). Component morphs inside the page stay.
 */
export function PageSwap({ activeKey, fill, children }: {
  activeKey: string;
  fill?: boolean;
  children: ReactNode;
}) {
  if (!fill) return <>{children}</>;
  return (
    <div
      key={activeKey}
      data-page={activeKey}
      /* No width:100% (Shifat 2026-12-30 right-gap RCA): inside
         .settings-page the bleed-compensation rule gives this wrapper
         negative inline margins + equal padding; width:100% pinned it
         to the content box, so padding ate 2x Space L from the right
         only and every Settings section stopped short of the right
         gutter. Flex stretch fills full width with equal gaps. */
      style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}
    >
      {children}
    </div>
  );
}

// Nested connector disclosure ("More options" / actions) — literal Shade-DS
// Accordion (src/components/core/Accordion.tsx), replacing native <details>
// whose instant open/close popped inside the accordion.
export function MoreDisclosure({ label, ariaLabel, bodyClassName = "more-body", flush = false, children }: {
  label: string;
  ariaLabel?: string;
  bodyClassName?: string;
  /* Flush: nested inside a padded record card, the Accordion's own
     Space.L header/body inset stacks on the card's Space.L padding, so
     the disclosure text sits a second level in from the card text it
     belongs to (schedule card: MORE at x56, title at x40). The wrapper
     cancels exactly that one inset level (and the container's Space.S
     bottom margin, which double-counts against card padding) so header
     and actions align with the card's text edge. Accordion clone exact.
     Vertical (visual audit 2027-01-01): the header's invisible inset
     also stacked on the card's related gap, so MORE text sat 28px
     below the Next/last hint and 32px above the card's bottom edge —
     inside-card voids bigger than the 24px section gap between
     cards, while title->cadence is related 8 and cadence->hint 12.
     Space M pull-up top and bottom nets the group step: hint->MORE
     16, and expanded the last action (Delete) keeps the card's 16px
     bottom inset instead of floating 28px above the edge. The 48px
     header hit box is unchanged; only invisible inset is cancelled. */
  flush?: boolean;
  children: ReactNode;
}) {
  const disclosure = (
    <Accordion title={label} ariaLabel={ariaLabel}>
      <div className={bodyClassName}>{children}</div>
    </Accordion>
  );
  if (!flush) return disclosure;
  return (
    <motion.div
      layout="position"
      style={{ marginInline: -shadeTokens.Space.L, marginTop: -shadeTokens.Space.M, marginBottom: -(shadeTokens.Space.S + shadeTokens.Space.M) }}
    >
      {disclosure}
    </motion.div>
  );
}

export function LabelSlot({ active, candidates }: { active: string; candidates: string[] }) {
  /* Ghost candidates reserve the widest label (zero layout shift);
     the visible label swaps via SwapText — instant plain text in
     sidebar/settings (Shifat 2026-12-30 22:53, no text animations
     there), masked slide only outside InstantText. */
  return (
    <motion.span layout="position" className="label-slot" style={{ position: "relative" }}>
      {candidates.map((text) => (
        <span key={text} className="is-ghost" aria-hidden="true">
          {text}
        </span>
      ))}
      <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
        <SwapText text={active} />
      </span>
    </motion.span>
  );
}

export function SwitchRow({
  label,
  description,
  descriptionTone,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  description?: string;
  descriptionTone?: "warning";
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <motion.div
      layout="position"
      /* No hover StateLayer on toggles (Shifat 2026-12-30): the switch
         itself is the feedback; row hover grabbed attention. */
      className="switch-row"
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onToggle(); }}
    >
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {description && <span className={`switch-desc${descriptionTone === "warning" ? " is-warning" : ""}`}>{description}</span>}
      </span>
      {/* No On/Off text beside toggles (Shifat 2026-12-30): the
          switch position is the state. */}
      <motion.span layout="position" className="switch-meta" style={{ position: "relative" }}>
        <Toggle ariaLabel={label} isOn={checked} disabled={disabled} onToggle={onToggle} />
      </motion.span>
    </motion.div>
  );
}
