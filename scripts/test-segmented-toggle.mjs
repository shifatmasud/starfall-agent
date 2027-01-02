// Shade-DS SegmentedTab + monochrome Toggle guard (Shifat approved 2026-12-22).
// Exact upstream code/dependencies; only adaptations: theme-shim + soundService
// paths, getBorder1px instead of plain CSS border (standing rule), unique
// layoutId per group, 48px touch height, aria/keyboard, monochrome Toggle
// active token (Base.Content[1], never purple Active).
import { existsSync, readFileSync } from "node:fs";
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "");
let bad = 0;
const ok = (c, m) => { if (!c) { console.error("FAIL", m); bad++; } };

const seg = read("src/components/core/SegmentedTab.tsx");
const tog = read("src/components/core/Toggle.tsx");
const prim = read("src/components/primitives.tsx");
const app = read("src/App.tsx");
const dt = read("src/designTokens.js");
for (const s of ["Segmented: { type: \"spring\", stiffness: 400, damping: 30 }","Toggle: { Width: 40, Height: 24, Knob: 16"]) ok(dt.includes(s), `designTokens exact value missing: ${s}`);
const css = read("src/styles.css") + read("src/styles.settings.css");

// Exact upstream SegmentedTab markers.
for (const s of ["layoutId", "Spring.Segmented", "playSound('tick')",
  "theme.Color.Base.Surface[3]", "theme.Color.Base.Surface[1]", // track Surface3 vs card Surface2 figure-ground
  "theme.Type.Readable.Label.S", "theme.space['Space.2XS']",
  "calc(${theme.radius['Radius.M']} - ${theme.space['Space.2XS']})",
  "color: isActive ? theme.Color.Base.Content[1] : theme.Color.Base.Content[2]"])
  ok(seg.includes(s), `SegmentedTab exact marker missing: ${s}`);
ok(seg.includes("getBorder1px"), "SegmentedTab must use getBorder1px");
ok(!/border:\s*`1px solid/.test(seg), "SegmentedTab plain CSS border remains");
ok(seg.includes("aria-pressed"), "SegmentedTab aria-pressed missing");
ok(seg.includes("theme.space['Space.5XL']"), "SegmentedTab 48px Space.5XL missing");
// Tab labels never wrap mid-word (2026-12-30: 4-tab group at 360px,
// Space.L inline padding wrapped "Balanced"/"Deepest" to 2 lines).
ok(seg.includes("whiteSpace: 'nowrap'"), "SegmentedTab label nowrap missing");
ok(!seg.includes("overflowWrap: 'anywhere'"), "SegmentedTab mid-word wrap remains");
ok(seg.includes("padding: `${theme.space['Space.S']} ${theme.space['Space.S']}`"), "SegmentedTab Space.S padding missing");

// Exact upstream Toggle markers, monochrome only.
for (const s of ["useMotionValue(isOn ? 16 : 0)", "Spring.Toggle",
  "useTransform(springX, [0, 8, 16], [1, 1.75, 1])",
  "clipPath: 'inset(0 100% 0 0)'", "clipPath: 'inset(0 0 0 100%)'",
  "Spring.ToggleTrack", "playSound('toggle')",
  "width: ComponentSize.Toggle.Width", "height: ComponentSize.Toggle.Height", "width: ComponentSize.Toggle.Knob"])
  ok(tog.includes(s), `Toggle exact marker missing: ${s}`);
ok(tog.includes("theme.Color.Base.Content[1]"), "Toggle monochrome active token missing");
ok(!tog.includes("Color.Active"), "Toggle purple Active token remains");
ok(tog.includes('role="switch"') && tog.includes("aria-checked"), "Toggle switch a11y missing");

// Wiring: SwitchRow uses Toggle; hand-rolled track gone.
ok(prim.includes('from "./core/Toggle"') && prim.includes("<Toggle"), "SwitchRow does not use Toggle");
ok(!prim.includes("switch-track"), "hand-rolled switch-track remains in primitives");
ok(!css.includes(".switch-track"), "dead switch-track CSS remains");

// SegmentedTab replaces Theme trio + short AI selects (Gemini + ChatGPT).
// 2027-01-02 audit deduped the second Gemini tuning block (tuning shows
// once, after key saved): theme + 3 gemini + 2 chatgpt = 6, no duplicates.
ok(app.includes('from "./components/core/SegmentedTab"'), "App does not import SegmentedTab");
const segUses = (app.match(/<SegmentedTab/g) || []).length;
ok(segUses >= 6, `SegmentedTab uses ${segUses} < 6 (theme + 3 gemini + 2 chatgpt)`);
ok(!app.includes("-alt\""), "duplicate alt tuning block returned");
for (const id of ["theme", "gemini-thinking", "gemini-creativity", "gemini-length",
  "chatgpt-reasoning", "chatgpt-length"])
  ok(app.includes(`layoutId="${id}"`) || app.includes(`layoutId={\`${id}`) || app.includes(`"${id}-`), `unique layoutId missing: ${id}`);
ok(!app.includes("settings-theme-actions"), "old Theme button trio remains");
// Long lists stay native select (model, voice).
ok(app.includes("GEMINI_MODELS.map") && app.includes("LIVE_VOICES.map"), "model/voice selects removed");

if (bad) { console.error(`test-segmented-toggle: ${bad} failure(s)`); process.exit(1); }
console.log("test-segmented-toggle: ok (exact SegmentedTab + monochrome Toggle)");
