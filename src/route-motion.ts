/**
 * Motion capability checks — extracted from App.tsx (2026-12-21).
 * Page transition is instant jump cut, no morph (Shifat 2026-12-30);
 * reduced motion disables component motion that checks this.
 */
export function isReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
