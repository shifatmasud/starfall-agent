import React, { useEffect, useRef, useState } from "react";
import { Button, type ButtonProps } from "./core/Button";
import { spawnPageRipple } from "./PageRipple";

export interface MagneticGlowButtonProps extends ButtonProps {
  proximityRadius?: number;
  maxOffset?: number;
}

const DEFAULT_PROXIMITY_RADIUS = 72;
const DEFAULT_MAX_OFFSET = 6;
const SPRING_STIFFNESS = 170; // gentle drag inertia (motion.ts dragSpring)
const SPRING_DAMPING = 21;
const SPRING_MAX_STEP = 0.008;
const LOCK_SCALE = { scale: 1, y: 0 } as const;

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    setMatches(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/**
 * Primary circle wrapper for Shade-DS Button:
 * 1. Subtle click feedback from the EXISTING outer glow layers only
 *    (Shifat 2026-12-21: no extra elements, no new borders on click).
 *    Pressing gently scales the two idle Gemini halos up a touch and
 *    releasing settles them back — nothing is spawned, parent size and
 *    disc never change, no fade/blur animation (page-morph only).
 * 2. Magnetic hover proximity: fine pointers within proximityRadius gently
 *    pull the mover via rAF damped spring capped at maxOffset.
 * 3. Outer blurry light Gemini glow behind the disc (idle, unchanged).
 *
 * Sound: the generic Shade Button tick (bright 5.4kHz ping) is bypassed
 * for this button only, so a voice click never stacks tick + talk/send
 * tones into a robotic high-pitch synth. The single quiet Shade-DS
 * recipe mapped in ui-sounds.ts is the only click sound. Button.tsx
 * variants are untouched; the wrapper intercepts the click in capture
 * phase and forwards it to the caller's onClick itself.
 */
export const MagneticGlowButton = React.forwardRef<HTMLButtonElement, MagneticGlowButtonProps>(({
  proximityRadius = DEFAULT_PROXIMITY_RADIUS,
  maxOffset = DEFAULT_MAX_OFFSET,
  className,
  disabled = false,
  onClick,
  children,
  ...rest
}, ref) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const moverRef = useRef<HTMLSpanElement>(null);
  const [pressing, setPressing] = useState(false);
  const pressTimerRef = useRef<number>(0);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const finePointer = useMediaQuery("(pointer: fine)");

  // Magnetic hover proximity — fine mouse pointers only, zero idle rAF loop.
  useEffect(() => {
    const mover = moverRef.current;
    if (!finePointer || reducedMotion || disabled) {
      if (mover) mover.style.transform = "";
      return;
    }

    const pos = { x: 0, y: 0 };
    const vel = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    let rafId = 0;
    let lastTime = 0;

    const step = (now: number) => {
      const node = moverRef.current;
      if (!node) {
        rafId = 0;
        return;
      }

      const totalDt = lastTime ? Math.min(0.032, (now - lastTime) / 1000) : 0.016;
      lastTime = now;

      let remaining = totalDt;
      while (remaining > 0) {
        const dt = Math.min(SPRING_MAX_STEP, remaining);
        const ax = (target.x - pos.x) * SPRING_STIFFNESS - vel.x * SPRING_DAMPING;
        const ay = (target.y - pos.y) * SPRING_STIFFNESS - vel.y * SPRING_DAMPING;
        vel.x += ax * dt;
        vel.y += ay * dt;
        pos.x += vel.x * dt;
        pos.y += vel.y * dt;
        remaining -= dt;
      }

      const settled =
        Math.hypot(pos.x - target.x, pos.y - target.y) < 0.04 &&
        Math.hypot(vel.x, vel.y) < 0.04;

      if (settled) {
        pos.x = target.x;
        pos.y = target.y;
        vel.x = 0;
        vel.y = 0;
        rafId = 0;
        lastTime = 0;
        if (target.x === 0 && target.y === 0) {
          node.style.transform = "";
        } else {
          node.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;
        }
        return;
      }

      node.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;
      rafId = window.requestAnimationFrame(step);
    };

    const ensureLoop = () => {
      if (!rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(step);
      }
    };

    const resetTarget = () => {
      if (target.x !== 0 || target.y !== 0 || pos.x !== 0 || pos.y !== 0) {
        target.x = 0;
        target.y = 0;
        ensureLoop();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);

      if (dist > 0 && dist < proximityRadius) {
        // C1-smooth radial pull: 0 at center, peaks at maxOffset at radius/2, 0 at boundary.
        const u = dist / proximityRadius;
        const mag = 4 * u * (1 - u) * maxOffset;
        target.x = (dx / dist) * mag;
        target.y = (dy / dist) * mag;
        ensureLoop();
      } else {
        resetTarget();
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", resetTarget);
    window.addEventListener("blur", resetTarget);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", resetTarget);
      window.removeEventListener("blur", resetTarget);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (moverRef.current) moverRef.current.style.transform = "";
    };
  }, [finePointer, reducedMotion, disabled, proximityRadius, maxOffset]);

  useEffect(() => () => window.clearTimeout(pressTimerRef.current), []);

  const pressGlow = (e?: React.PointerEvent<HTMLSpanElement>) => {
    if (disabled) return;
    if (!reducedMotion) setPressing(true);
    // Full-page organic turbulence ring ripple from the exact click origin
    // (Shifat 2026-12-21 20:55 Dhaka; supersedes the earlier no-extra-
    // elements click rule for this one requested effect).
    if (e) spawnPageRipple(e.clientX, e.clientY);
  };
  const releaseGlow = () => setPressing(false);

  // Capture-phase click: forward to the caller ourselves so the generic
  // Button tick never stacks on the voice sound (see header note).
  const handleClickCapture = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (disabled) return;
    e.stopPropagation();
    if (e.detail === 0) {
      // Keyboard activation has no pointerdown/up pair: brief glow pulse
      // + ripple from the button center.
      pressGlow();
      const rect = anchorRef.current?.getBoundingClientRect();
      if (rect) spawnPageRipple(rect.left + rect.width / 2, rect.top + rect.height / 2);
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = window.setTimeout(releaseGlow, 180);
    }
    onClick?.(e as unknown as React.MouseEvent<HTMLButtonElement>);
  };

  return (
    <span
      ref={anchorRef}
      className="mwb-anchor"
      onClickCapture={handleClickCapture}
      onPointerDownCapture={pressGlow}
      onPointerUpCapture={releaseGlow}
      onPointerCancelCapture={releaseGlow}
      onPointerLeave={releaseGlow}
    >
      <span ref={moverRef} className="mwb-mover">
        <span className={pressing ? "mwb-scale is-pressing" : "mwb-scale"}>
          <span className="mwb-visual">
            <span className="mwb-disc" aria-hidden="true" />
            <Button
              ref={ref}
              variant="tertiary"
              size="L"
              customRadius="full"
              customColor="var(--shade-accent-content-1)"
              className={className ? `mwb-btn ${className}` : "mwb-btn"}
              disabled={disabled}
              whileHover={LOCK_SCALE}
              whileTap={LOCK_SCALE}
              animate={LOCK_SCALE}
              {...rest}
            >
              {children}
            </Button>
          </span>
        </span>
      </span>
    </span>
  );
});

MagneticGlowButton.displayName = "MagneticGlowButton";

export default MagneticGlowButton;
