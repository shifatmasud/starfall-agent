// Shade-DS polish guard (Shifat approved 2026-12-22): AnimatedCopyIcon,
// Select hover-pill rows, exact Input focus glow, Button SuccessLayer where
// it applies. Exact upstream code/dependencies; adaptations documented in-file.
import { existsSync, readFileSync } from "node:fs";
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
let bad = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL", m); bad++; } };

const copy = read("src/components/core/AnimatedCopyIcon.tsx");
const input = read("src/components/core/Input.tsx");
const pill = read("src/components/core/HoverPillRows.tsx");
const app = read("src/App.tsx");
const css = read("src/styles.css") + read("src/styles.settings.css");

// Exact upstream AnimatedCopyIcon markers.
for (const s of ["M216,40H88a8,8,0,0,0-8,8V88H40", 'AnimatePresence mode="wait"',
  "initial={{ scale: 0.5 }}", "stiffness: 500, damping: 30", // scale-only, zero opacity/blur (2026-12-29)
  "<AnimatedCheckIcon size={14} strokeWidth={32} />", "width: 14"])
  ok(copy.includes(s), `AnimatedCopyIcon exact marker missing: ${s}`);
ok(app.includes('from "./components/core/AnimatedCopyIcon"'), "App does not import AnimatedCopyIcon");
ok(app.includes("<AnimatedCopyIcon isCopied={copiedMsgId === m.id}"), "copy button does not use AnimatedCopyIcon");

// Exact upstream Input focus glow markers.
for (const s of ["getBorder1px(theme.Color.Base.Surface[3])",
  "0 0 1px 0px ${theme.Color.Base.Content[1]}, inset 0 0 1px 0px ${theme.Color.Base.Content[1]}",
  "playTypingSound()", "playSound('press')", "playSound('release')",
  "theme.height['Height.M']", "theme.radius['Radius.S']",
  "transition: `box-shadow ${theme.time['Time.2x']} ease`"])
  ok(input.includes(s), `Input exact marker missing: ${s}`);
ok(!/border:\s*`1px solid/.test(input), "Input plain CSS border remains");
ok(app.includes('from "./components/core/Input"'), "App does not import Input");
const inputUses = (app.match(/<ShadeInput/g) || []).length;
ok(inputUses >= 3, `ShadeInput uses ${inputUses} < 3 (key + memory + schedule)`);

// Every hover = exact Button StateLayer (Shifat 2026-12-22, supersedes
// the Select following pill on rows; Select dropdown keeps its pill).
for (const s of ["hover-state-layer", "shadeTokens.Opacity.Hover",
  "theme.Color.Accent.Surface[1]", "stateLayerMoveTransition",
  "stateLayerGrowTransition", "stateLayerShrinkTransition",
  "data-hover-row", "useReducedMotion"])
  ok(pill.includes(s), `HoverPillRows StateLayer marker missing: ${s}`);
ok(!pill.includes("stiffness: 500"), "HoverPillRows fast spring move returned (must be shared 300ms transition)");
ok(!pill.includes("createPortal"), "per-row portal retriggers hover");
ok(app.includes('from "./components/core/HoverPillRows"'), "App does not import HoverPillRows");
const pillUses = (app.match(/<HoverPillRows/g) || []).length;
ok(pillUses >= 8, `HoverPillRows uses ${pillUses} < 8 (rail nav + recents + settings lists)`);
const rowMarks = (app.match(/data-hover-row/g) || []).length;
ok(rowMarks >= 10, `data-hover-row marks ${rowMarks} < 10`);
ok(css.includes("[data-hover-row]") && /position:\s*relative/.test(css), "rows host the StateLayer");

// Button SuccessLayer where it applies: save/add actions only, never destructive.
const successUses = (app.match(/enableSuccess=/g) || []).length;
ok(successUses >= 4, `enableSuccess uses ${successUses} < 4 (memory save/edit + schedule + key)`);
for (const s of ['successLabel="Saved"', 'successLabel="Added"'])
  ok(app.includes(s), `successLabel missing: ${s}`);

if (bad) { console.error(`test-shade-polish: ${bad} failure(s)`); process.exit(1); }
console.log("test-shade-polish: ok (AnimatedCopyIcon + StateLayer hover + Input glow + SuccessLayer)");
