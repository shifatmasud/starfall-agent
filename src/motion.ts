/**
 * Starfall motion language (Shifat 2026-12-21 18:06 Dhaka):
 * - Gentle motion must (Shifat 2026-12-22): never snappy, never slow.
 *   App transitions live in the 200–300ms Shade Time band; hover state
 *   layer exactly 300ms (Time["3x"]).
 * - Click + drag inertia: gentle spring (soft settle, tiny overshoot,
 *   never stiff/robotic). Damping ratio ~0.85.
 * - Appear: easeOutBack. Departure: easeInBack.
 * Exceptions kept by earlier standing rules:
 * - Page transition: blur fade in/out only (no morph/slide/back ease).
 * - Accordion: height only, fully opaque (back eases apply to the
 *   height clip itself, never opacity/blur/y-slide).
 * - Shade-DS Button variants untouched: click spring is passed in as
 *   the transition prop from call sites / MotionConfig default.
 */
export const gentleSpring = {
  type: "spring",
  stiffness: 260,
  damping: 26,
  mass: 0.9,
} as const;

/** Drag/magnetic inertia: softer than click, velocity carries through. */
export const dragSpring = { stiffness: 170, damping: 21 } as const;

export const easeOutBack = [0.34, 1.56, 0.64, 1] as const;
export const easeInBack = [0.36, 0, 0.66, -0.56] as const;
/** Milder back for large height clips so content never bounces hard. */
export const easeOutBackSoft = [0.34, 1.25, 0.64, 1] as const;
export const easeInBackSoft = [0.36, 0, 0.66, -0.25] as const;

import { shadeTokens } from "./theme";
/** Durations are exact Shade-DS Theme.tsx Time tokens, never invented. */
export const appearTransition = { duration: shadeTokens.Time["3x"] / 1000, ease: easeOutBack } as const;
/** Hover StateLayer (Shifat 2026-12-24): grow/move ease-out, shrink
 *  ease-in, both exactly Shade-DS Time["3x"] = 300ms. Single shared
 *  transition reused by Button StateLayer, HoverPillRows and Select —
 *  never re-declare the duration/ease per component, and never a fast
 *  spring for the row-to-row move (that read as too fast). */
export const easeOut = [0.22, 1, 0.36, 1] as const;
export const easeIn = [0.4, 0, 1, 1] as const;
export const stateLayerGrowTransition = { duration: shadeTokens.Time["3x"] / 1000, ease: easeOut } as const;
export const stateLayerShrinkTransition = { duration: shadeTokens.Time["3x"] / 1000, ease: easeIn } as const;
export const stateLayerMoveTransition = stateLayerGrowTransition;
export const departTransition = { duration: shadeTokens.Time.Subtle[2] / 1000, ease: easeInBackSoft } as const;
export const accordionOpenTransition = { height: { duration: shadeTokens.Time["3x"] / 1000, ease: easeOutBackSoft } } as const;
export const accordionCloseTransition = { height: { duration: shadeTokens.Time.Subtle[2] / 1000, ease: easeInBackSoft } } as const;

/**
 * Layout morph (Shifat 2026-12-29): every layout size/position change
 * morphs, no jumpcuts. Native Framer Motion propagation only:
 * `layout` on parents/siblings/list items, `layoutId` for shared
 * elements, AnimatePresence for mount/unmount, LayoutGroup for nested
 * groups. Children morph with parents and ancestors morph when a
 * child changes because layout measurements propagate through the
 * tree. Zero fade/opacity: enter/exit is scale + Space-token offset,
 * conditional panels morph height in flow (accordion transitions).
 * Layout animations inherit this gentle spring via MotionConfig;
 * the explicit token is for elements that set their own transition.
 */
export const layoutTransition = gentleSpring;
