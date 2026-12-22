/**
 * Token facade — the one import surface for design tokens (DX refactor
 * 2026-12-21). Values still live in exactly one place each:
 * - theme.ts  — Shade-DS Theme.tsx mirror (color/space/radius/time/type,
 *               custom 1px borders, CSS var injection incl. layout tokens)
 * - motion.ts — springs/eases built on theme.ts Time tokens
 * New code imports from here; existing imports keep working.
 * Rules: no hex/rgb outside theme.ts, no plain CSS border, no invented
 * durations — enforced by scripts/check-tokens.mjs (`npm run check`).
 */
export {
  shadeTokens, shadeFonts, shadeBaseUnits, geminiBeamColors,
  getBorder1px, getBorder1pxEdge, getOutline2px, diffusedBorderColor,
  applyShadeTokens, getShadeCssVars, getShadePalette,
  type ShadeThemeMode, type ShadeResolvedTheme,
} from "./theme";
export {
  gentleSpring, dragSpring, easeOutBack, easeInBack,
  easeOutBackSoft, easeInBackSoft,
  appearTransition, departTransition,
  accordionOpenTransition, accordionCloseTransition,
} from "./motion";
