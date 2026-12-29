import { AnimatePresence, motion } from "framer-motion";
import { gentleSpring } from "../motion";
import { useMorphItemProps } from "./primitives";
import { shadeTokens } from "../theme";
import type { GenUiCard as GenUiCardData } from "../genui";
import { Button } from "./core/Button";
import { OutputView } from "./OutputView";

/**
 * Generative UI card (A2UI pattern): the model describes, Starfall
 * draws with Shade-DS. One calm card, primary action first, tap sends
 * the prompt as the person's own words. No model code ever runs.
 */
export function GenUiCard({
  card,
  onAction,
}: {
  card: GenUiCardData;
  onAction: (prompt: string) => void;
}) {
  const morph = useMorphItemProps();
  return (
    <motion.div layout className="genui-card">
      {card.media && <OutputView outputs={[card.media]} />}
      {card.title && <motion.div layout="position" className="genui-title">{card.title}</motion.div>}
      {card.body && <motion.div layout="position" className="genui-body">{card.body}</motion.div>}
      {card.items.length > 0 && (
        <motion.dl layout className="genui-items" style={{ position: "relative" }}>
          <AnimatePresence initial={false} mode="popLayout">
          {card.items.map((item, i) => (
            <motion.div {...morph} className="genui-item" key={`${item.label}-${i}`}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </motion.div>
          ))}
          </AnimatePresence>
        </motion.dl>
      )}
      {card.actions.length > 0 && (
        <motion.div layout className="genui-actions">
          {card.actions.map((action, i) => (
            <Button
              transition={gentleSpring}
              key={`${action.label}-${i}`}
              type="button"
              variant={action.kind}
              size="M"
              customRadius={shadeTokens.Radius.XL - shadeTokens.Space.M}
              className="btn-auto btn-tap"
              onClick={() => {
                if (action.url) {
                  window.open(action.url, "_blank", "noopener,noreferrer");
                } else if (action.prompt) {
                  onAction(action.prompt);
                }
              }}
            >
              {action.label}
            </Button>
          ))}
        </motion.div>
      )}
    </motion.div>
  );
}
