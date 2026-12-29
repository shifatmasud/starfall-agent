// Exact Shade-DS Theme.tsx guard (upstream main, audited 2026-12-22).
// Standing Starfall overrides documented in theme.ts (no idle shadow,
// diffused border opacity, gentle motion) are not re-litigated here.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const read = (p) => readFileSync(p, "utf8");
const theme = read("src/designTokens.js"), css = read("src/styles.css"),
  settings = read("src/styles.settings.css"), index = read("index.html"),
  shim = read("src/components/core/sub-components/theme-shim.ts");
let bad = 0;
const ok = (cond, msg) => { if (!cond) { console.error("FAIL", msg); bad++; } };

// Divider single-edge geometry: upstream offsets ±2px, blur 1, spread -1.
for (const s of ["0 -2px 1px -1px", "inset 0 2px 1px -1px", "0 2px 1px -1px",
  "inset 0 -2px 1px -1px", "2px 0 1px -1px", "inset -2px 0 1px -1px",
  "-2px 0 1px -1px", "inset 2px 0 1px -1px"])
  ok(theme.includes(s), `divider edge missing ${s}`);
// Focus = exact getOutline2px, no invented 1px outline anywhere.
ok(!theme.includes("getOutline1px") && !css.includes("outline-1px") &&
   !settings.includes("outline-1px") && !shim.includes("getOutline1px"),
   "invented getOutline1px still present");
ok(theme.includes('"--shade-outline-2px-focus": getOutline2px'), "2px focus var missing");
// Every var(--shade-*) used must be defined by theme.ts or locally.
const defined = new Set([...theme.matchAll(/"(--[a-z0-9-]+)":/g)].map(m => m[1]));
for (const t of [css, settings]) for (const m of t.matchAll(/(--[a-z0-9-]+)\s*:/g)) defined.add(m[1]);
const walk = (d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk("src").filter(f => /\.(css|tsx?)$/.test(f)))
  for (const m of read(f).matchAll(/var\((--shade-[a-z0-9-]+)/g))
    ok(defined.has(m[1]), `${f} uses undefined ${m[1]}`);
// Complete type vars: every Title/Body/Label/Display/Headline/Quote/Data field.
for (const v of ["title-l-ls","title-m-ls","title-s-ls","body-m-ls","body-s-ls",
  "display-l-weight","display-m-weight","display-m-ls","display-s-size","display-s-lh","display-s-weight","display-s-ls",
  "headline-l-weight","headline-l-ls","headline-m-weight","headline-m-ls","headline-s-weight","headline-s-ls",
  "quote-size","quote-lh","quote-weight","quote-ls"])
  ok(theme.includes(`--shade-${v}`), `missing type var ${v}`);
// No invented type values in CSS.
ok(!/font-weight:\s*(600|700)\b/.test(css + settings), "hardcoded font-weight in CSS");
ok(!css.includes("letter-spacing: -0.02em") && !settings.includes("letter-spacing: 0.04em"),
   "invented letter-spacing in CSS");
// Exact Inter feature settings from Theme.tsx GlobalStyles.
for (const cv of ["cv01","cv02","cv03","cv04","cv05","cv06","cv11","cv12","cv13"])
  ok(css.includes(`"${cv}" 1`), `Inter ${cv} missing`);
// Expressive fonts actually loaded (Bebas Neue Display/Headline, Cause Quote).
ok(index.includes("Bebas+Neue"), "Bebas Neue not loaded");
ok(index.includes("family=Cause"), "Cause not loaded");
// Select chevron must adapt to theme (mask + token color, no dark-only hex).
ok(css.includes("%23AAAAAA") && css.includes("%23555555") && css.includes('[data-shade-theme="light"] select'),
   "select chevron not exact Content 2 in both themes");
// Light semantic Content exact from Shade-DS 1ff5878 (WCAG 4.5 on Surface:
// Success 5.24, Warning 5.73); old #1E8E3E/#E67C00 must never return.
// design-lint semantic-contrast + explicit src/theme.ts root guard it too.
ok(theme.includes('Success: { Surface: { 1: "#E6F4EA" }, Content: { 1: "#137333" } }'),
   "light Success Content not exact Shade-DS #137333");
ok(theme.includes('Warning: { Surface: { 1: "#FFF8E1" }, Content: { 1: "#935200" } }'),
   "light Warning Content not exact Shade-DS #935200");
ok(!theme.includes("#1E8E3E") && !theme.includes("#E67C00"),
   "pre-contrast light semantic Content returned");
ok(JSON.parse(read("design-lint.config.json")).roots.includes("src/designTokens.js"),
   "design-lint roots lost explicit src/theme.ts (semantic-contrast unscanned)");
// Mask fade stops from Space tokens, not invented px.
ok(!css.includes("#000 18px") && !css.includes("100% - 14px"), "mask stops invented px");
if (bad) { console.error(`test-shade-exact: ${bad} failure(s)`); process.exit(1); }
console.log("test-shade-exact: ok (Theme.tsx exact)");
