// Shade-DS Select + TextArea guard (Shifat approved 2026-12-22): exact
// upstream code/dependencies, hover-pill unwanted behaviors fixed, wired for
// voice/model selectors. Adaptations documented in-file.
import { existsSync, readFileSync } from "node:fs";
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
let bad = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL", m); bad++; } };

const select = read("src/components/core/Select.tsx");
const textarea = read("src/components/core/TextArea.tsx");
const shim = read("src/designTokens.js");
const app = read("src/App.tsx");
const pkg = read("package.json");

// Exact upstream Select markers (portal, hover pill geometry, blur label);
// hover motion = shared 300ms StateLayer transition, never hardcoded/spring.
for (const s of ["createPortal", "data-select-overlay", "select-hover-pill-list",
  "stateLayerMoveTransition", "stateLayerGrowTransition", "stateLayerShrinkTransition",
  "pillRect.top + 2", "pillRect.left + 4",
  "Math.max(0, pillRect.width - 8)", "Math.max(0, pillRect.height - 4)",
  "initial={{ scale: 0.9 }}", // scale-only, zero opacity/blur (2026-12-29) "playSound('chime')", "playSound('tick')",
  "theme.border.getBorder1px(isOpen ? theme.Color.Base.Content[1] : theme.Color.Base.Surface[3])",
  "rotate: isOpen ? 180 : 0"])
  ok(select.includes(s), `Select exact marker missing: ${s}`);
// Hover-pill unwanted behaviors fixed.
for (const s of ["touchMovedRef", "TOUCH_SLOP", "scrollIntoView", "aria-haspopup=\"listbox\"",
  "aria-expanded={isOpen}", "role=\"listbox\"", "role=\"option\"", "aria-selected",
  "ArrowDown", "ArrowUp", "Escape", "disabled", "ariaLabel",
  "window.innerHeight", "window.innerWidth", "flipAbove", "activeIdx",
  "onScroll={handleListScroll}", "textOverflow: 'ellipsis'"])
  ok(select.includes(s), `Select behavior fix missing: ${s}`);
ok(!select.includes("onTouchEnd={() => {\n        const targetIdx = hoveredIdx"),
  "Select still selects on any touch end (scroll-to-browse picks an option)");
ok(select.includes("theme.space['Space.5XL']"), "Select option/trigger touch height missing");
// Escape closes only the dropdown (topmost layer): it must stopPropagation
// or the window-level Escape handlers also fire and leave the page
// (2026-12-30 audit: one Escape closed the model list AND went back to
// the settings list).
ok(/e\.key === 'Escape'[\s\S]{0,400}e\.stopPropagation\(\); handleClose\(\);/.test(select),
  "Select Escape does not stopPropagation (one Escape would close list + leave page)");
ok(!select.includes("duration: 0.3"), "Select hardcoded hover duration returned (reuse Shade Time token)");
ok(!select.includes("stiffness: 500, damping: 38"), "Select fast hover spring returned (must be shared 300ms transition)");

// Exact upstream TextArea markers.
for (const s of ["theme.Type.Expressive.Data", "theme.space['Space.12XL']",
  "theme.Color.Base.Surface[3]", "theme.radius['Radius.M']", "resize: 'none'",
  "playTypingSound()", "playSound('press')", "playSound('release')", "spellCheck={false}"])
  ok(textarea.includes(s), `TextArea exact marker missing: ${s}`);
for (const s of ["placeholder", "ariaLabel", "autoComplete", "rows", "className", "onKeyDown", "onPaste", "onDrop"])
  ok(textarea.includes(s), `TextArea passthrough missing: ${s}`);
ok(shim.includes("Expressive"), "designTokens getComponentTheme missing Type.Expressive (Select floating label + TextArea)");

// Wiring: voice/model selectors use Shade Select, no native select left in key cards.
ok(app.includes('from "./components/core/Select"'), "App does not import Shade Select");
ok(app.includes('from "./components/core/TextArea"'), "App does not import Shade TextArea");
const selectUses = (app.match(/<ShadeSelect/g) || []).length;
// 2027-01-02 audit deduped Gemini tuning (once, after key saved):
// memory kind + gemini model + gemini voice + chatgpt model = 4.
ok(selectUses >= 4, `ShadeSelect uses ${selectUses} < 4 (memory kind + gemini model+voice + chatgpt model)`);
for (const label of ["Memory kind", "Gemini model", "Gemini voice", "ChatGPT model"])
  ok((app.match(new RegExp(`ariaLabel="${label}"`, "g")) || []).length === 1, `ShadeSelect ${label} not exactly once`);
ok(!/<select className="settings-input" value=\{ai\./.test(app), "native model select remains");
ok(!/<select className="settings-input" value=\{voice\}/.test(app), "native voice select remains");
const textareaUses = (app.match(/<ShadeTextArea/g) || []).length;
ok(textareaUses >= 1, `ShadeTextArea uses ${textareaUses} < 1 (custom headers)`);
ok(pkg.includes("test-shade-select-textarea.mjs"), "test not wired into npm test");

if (bad) { console.error(`test-shade-select-textarea: ${bad} failure(s)`); process.exit(1); }
console.log("test-shade-select-textarea: ok (exact Select + TextArea, hover-pill behaviors fixed)");
