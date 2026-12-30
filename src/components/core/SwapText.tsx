/**
 * SwapText — the one text-swap primitive (Shifat 2026-12-30).
 * Default: masked slide up — old text slides up out through an
 * overflow-hidden mask, new text slides up in, opacity constant.
 * Sidebar + settings exception (Shifat 2026-12-30 22:53: "Rm all
 * text animations of settings, sidebar"): inside <InstantText>
 * the swap is instant plain text, zero transform/clip slide.
 * Composer/chat prompt is never wrapped, so its text animation
 * is untouched. Reduced motion is instant everywhere (a11y).
 * Configure props only: `text`, `wrap` for long toast/status copy.
 * Time/ease come from designTokens.js (textSwapTransition).
 */
import { createContext, useContext, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { textSwapTransition } from "../../motion";

const InstantTextContext = createContext(false);

/** Wrap sidebar/settings subtrees: every text swap inside is instant. */
export function InstantText({ children }: { children: ReactNode }) {
  return <InstantTextContext.Provider value={true}>{children}</InstantTextContext.Provider>;
}

export function useInstantText() {
  return useContext(InstantTextContext);
}

export function SwapText({ text, wrap = false }: { text: string; wrap?: boolean }) {
  const reduced = useReducedMotion();
  const instant = useInstantText();
  if (instant) {
    return (
      <span
        data-swap-text={text}
        data-instant-text="true"
        style={{
          display: wrap ? "block" : "inline-flex",
          verticalAlign: "bottom",
          maxWidth: "100%",
          minWidth: 0,
          whiteSpace: wrap ? "normal" : "nowrap",
          overflowWrap: wrap ? "anywhere" : undefined,
        }}
      >
        {text}
      </span>
    );
  }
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
