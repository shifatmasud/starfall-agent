/**
 * SwapText — the one text-swap primitive (Shifat 2026-12-30).
 * Text swap must be masked slide up: the old text slides up out
 * through an overflow-hidden mask, the new text slides up in from
 * below, opacity constant at 1. No fade, no blur, no instant swap.
 * Reduced motion is the only exception (instant, a11y).
 * Configure props only: `text`, `wrap` for long toast/status copy.
 * Time/ease come from designTokens.js (textSwapTransition).
 */
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { textSwapTransition } from "../../motion";

export function SwapText({ text, wrap = false }: { text: string; wrap?: boolean }) {
  const reduced = useReducedMotion();
  return (
    <motion.span
      layout={reduced ? false : "position"}
      data-swap-text={text}
      style={{
        position: "relative",
        display: wrap ? "block" : "inline-flex",
        overflow: "hidden",
        verticalAlign: "bottom",
        maxWidth: "100%",
        minWidth: 0,
        /* Mask headroom so ascenders/descenders are never clipped by
           the overflow mask at rest; negative margin cancels it in
           layout, so surrounding geometry is unchanged. */
        paddingBlock: "0.14em",
        marginBlock: "-0.14em",
      }}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={text}
          initial={reduced ? false : { y: "110%" }}
          animate={{ y: "0%" }}
          exit={reduced ? { y: "0%" } : { y: "-110%" }}
          transition={reduced ? { duration: 0 } : textSwapTransition}
          style={{
            display: "inline-block",
            whiteSpace: wrap ? "normal" : "nowrap",
            overflowWrap: wrap ? "anywhere" : undefined,
            opacity: 1,
          }}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </motion.span>
  );
}

export default SwapText;
