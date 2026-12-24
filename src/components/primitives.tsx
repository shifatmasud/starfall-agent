/**
 * Shared UI primitives — extracted from App.tsx (modular DX refactor
 * 2026-12-21); markup, classes and motion identical.
 * AccordionBody: height only, fully opaque (blur/fade = page transition only).
 */
import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Accordion from "./core/Accordion";
import Toggle from "./core/Toggle";
import StateLayer from "./core/sub-components/StateLayer";
import { useTheme } from "./core/sub-components/theme-shim";
import { shadeTokens } from "../theme";


/** Row/disclosure trigger — the one reusable raw-button primitive
 * (design-system lint, Shifat 2026-12-24). Full-width list rows and
 * disclosure headers are not Shade pill Buttons: they carry their own
 * token-styled classes (.settings-row-btn, .rail-chat-open, ...) and
 * the shared HoverPillRows StateLayer, so wrapping them in core Button
 * would add pill fill/padding/sound and degrade the row. This primitive
 * renders the identical <button> DOM; pill actions still use core
 * Button. check-tokens.mjs fails any raw <button> outside core/** and
 * this definition, so new rows reuse this instead of hand-rolling. */
export const RowButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function RowButton({ type = "button", ...rest }, ref) {
    return <button ref={ref} type={type} {...rest} />;
  },
);

/** Exact Button StateLayer for hover surfaces that are not Shade Buttons
 *  (disclosure triggers): Content 1 at Opacity.Hover, 300ms grow/shrink
 *  inside StateLayer itself. Parent must be position:relative. */
export function HoverState() {
  const { theme } = useTheme();
  return (
    <span aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", borderRadius: "inherit", pointerEvents: "none" }}>
      <StateLayer color={theme.Color.Base.Content[1]} opacity={shadeTokens.Opacity.Hover} />
    </span>
  );
}
import { accordionCloseTransition, accordionOpenTransition } from "../motion";
import { isReducedMotion } from "../route-motion";

// Smooth accordion body — height only (Shifat 2026-12-21): content stays
// fully opaque and static while the clip grows/shrinks. No opacity, no
// blur, no masked y-slide, no animateLayout crossfade — blur/fade belongs
// to the page transition only. Height (never scale) = zero distortion.
export function AccordionBody({ open, className = "settings-disclosure-body", children }: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reduced = isReducedMotion();
  // Clip only while height animates; once settled, overflow visible so
  // focus outlines / success fill at the body edge are never cut
  // (Memory Save clip RCA 2026-12-22).
  const [settled, setSettled] = useState(false);
  return (
    <AnimatePresence initial={false} onExitComplete={() => setSettled(false)}>
      {open && (
        <motion.div
          key="content"
          initial={reduced ? false : { height: 0 }}
          animate={{ height: "auto", transition: accordionOpenTransition }}
          exit={{ height: 0, transition: accordionCloseTransition }}
          transition={reduced ? { duration: 0 } : undefined}
          onAnimationComplete={() => setSettled(true)}
          style={{ overflow: settled ? "visible" : "hidden" }}
        >
          <div className={className}>
            {children}
          </div>
        </motion.div>
      )}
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
    <span className="label-slot">
      {candidates.map((text) => (
        <span key={text} className={text === active ? undefined : "is-ghost"} aria-hidden={text !== active || undefined}>
          {text}
        </span>
      ))}
    </span>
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
  return (
    <div
      data-hover-row
      className="switch-row"
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onToggle(); }}
    >
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {description && <span className="switch-desc">{description}</span>}
      </span>
      <span className="switch-meta">
        {stateText && <span className="switch-state">{stateText}</span>}
        <Toggle ariaLabel={label} isOn={checked} disabled={disabled} onToggle={onToggle} />
      </span>
    </div>
  );
}
