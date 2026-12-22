import { Suspense, lazy, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { appearTransition, departTransition, gentleSpring } from "../motion";
import {
  getActiveShadeTheme, getShadePalette, shadeTokens, subscribeActiveShadeTheme,
} from "../theme";
import { HOME_STATUS_KEY, homeStatusOrbState, type ToastItem } from "../toasts";
import { Button } from "./core/Button";

/**
 * Libraries.dev Thinking Orbs (MIT, Jakub Antalik, thinking-orbs@0.3.2),
 * exact upstream canvas code via its package, adapted only at the edges:
 * 20px inline preset, Shade-DS Content 2 ink, resolved Shade theme,
 * paused under reduced motion (upstream also paints a static frame),
 * lazy chunk so idle/outcome UI pays no bundle or GPU cost. One orb,
 * ongoing home status only — never outcomes, errors, or decoration.
 */
const ThinkingOrb = lazy(() =>
  import("thinking-orbs").then((m) => ({ default: m.ThinkingOrb })),
);

/**
 * Stacked temporary popups, bottom center (Shifat 2026-12-21 18:55).
 * Homepage status (Listening/Connecting/Working) is the same stack
 * (19:03, corrected 19:13): one sticky popup on the Hello homepage
 * only, never chat/Settings, pinned nearest the composer while the
 * state lasts. Never eye-catchy: muted Surface 3, Content 2, one quiet Thinking Orb for ongoing state, no
 * status color, no shadow, no sound. Motion is appear/departure only
 * (easeOutBack in, easeInBack out, Theme.tsx Time tokens) — no fade,
 * no blur; that pair belongs to page transitions only. Plain notices
 * never block taps (pointer-events none in CSS); only an actionable
 * notice (Retry / Refresh) takes pointer events, and hovering or
 * focusing it pauses its dwell so the action cannot vanish mid-reach.
 */
export function ToastStack({
  toasts,
  aboveComposer,
  reducedMotion,
  onDismiss,
  onPause,
  onResume,
}: {
  toasts: ToastItem[];
  /** Home clears the sticky composer; Settings sits at the true bottom. */
  aboveComposer: boolean;
  reducedMotion: boolean;
  onDismiss: (id: number) => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
}) {
  const resolvedTheme = useSyncExternalStore(
    subscribeActiveShadeTheme, getActiveShadeTheme, getActiveShadeTheme,
  );
  const orbInk = getShadePalette(resolvedTheme).Base.Content[2];
  return (
    <div className={`toast-stack${aboveComposer ? " is-above-composer" : ""}`} aria-label="Notifications">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout="position"
            className={`toast${toast.actionLabel ? " has-action" : ""}`}
            role={toast.tone === "error" ? "alert" : "status"}
            aria-live={toast.tone === "error" ? "assertive" : "polite"}
            initial={reducedMotion ? false : { y: shadeTokens.Space.S, scale: 0.98 }}
            animate={{ y: 0, scale: 1, transition: appearTransition }}
            exit={reducedMotion ? { y: 0, scale: 1 } : { y: shadeTokens.Space.S, scale: 0.98, transition: departTransition }}
            onMouseEnter={toast.actionLabel ? () => onPause(toast.id) : undefined}
            onMouseLeave={toast.actionLabel ? () => onResume(toast.id) : undefined}
            onFocus={toast.actionLabel ? () => onPause(toast.id) : undefined}
            onBlur={toast.actionLabel ? () => onResume(toast.id) : undefined}
          >
            {toast.key === HOME_STATUS_KEY && homeStatusOrbState(toast.text) && (
              <Suspense fallback={null}>
                <ThinkingOrb
                  className="toast-orb"
                  state={homeStatusOrbState(toast.text)!}
                  size={20}
                  theme={resolvedTheme}
                  color={orbInk}
                  paused={reducedMotion}
                  aria-hidden="true"
                />
              </Suspense>
            )}
            <span className="toast-text">{toast.text}</span>
            {toast.actionLabel && toast.onAction && (
              <Button
                transition={gentleSpring}
                type="button"
                variant="tertiary"
                size="M"
                customRadius={shadeTokens.Radius.L - shadeTokens.Space.XS}
                customColor="var(--shade-base-content-1)"
                className="toast-action"
                onClick={() => {
                  const run = toast.onAction;
                  onDismiss(toast.id);
                  run?.();
                }}
              >
                {toast.actionLabel}
              </Button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
