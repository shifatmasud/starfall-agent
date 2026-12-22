import { gentleSpring } from "../motion";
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
  return (
    <div className="genui-card">
      {card.media && <OutputView outputs={[card.media]} />}
      {card.title && <div className="genui-title">{card.title}</div>}
      {card.body && <div className="genui-body">{card.body}</div>}
      {card.items.length > 0 && (
        <dl className="genui-items">
          {card.items.map((item, i) => (
            <div className="genui-item" key={`${item.label}-${i}`}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.actions.length > 0 && (
        <div className="genui-actions">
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
        </div>
      )}
    </div>
  );
}
