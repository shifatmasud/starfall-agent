// Design-system lint (hardcoded purge Shifat 2026-12-23; extended
// 2026-12-24): ALL values live in the one standalone src/designTokens.js
// (theme.ts/motion.ts/tokens.ts are thin re-exports) and UI is built from Shade-DS components. Fails CI
// (`npm run check`, part of `npm run verify`) on, outside token/theme
// files:
// - hardcoded colors: hex, rgb()/hsl(), CSS named colors
// - hardcoded spacing/size: px and rem literals, numeric JSX style
//   spacing/size/fontSize/borderRadius values (zero is not a value;
//   em stays allowed — it scales with the type token, e.g. logo lockup)
// - plain CSS borders in any form (border, border-top, borderWidth,
//   borderColor, outline, ...): use getBorder1px/getOutline2px
//   (border:none / outline:none resets and var(--shade-*) allowed)
// - hardcoded eases/durations: cubic-bezier, CSS ms/s, numeric
//   motion duration outside motion.ts
// - hardcoded font-family literals
// - raw <button>/<select> outside core/**: pill actions use core
//   Button, row/disclosure triggers use primitives RowButton
// Documented exemptions, each with a reason that cannot be tokenized:
// - src/theme.ts + theme-shim: the token source itself.
// - src/motion.ts: spring/ease token source (duration rule only).
// - src/components/core/**: exact Shade-DS clones; upstream px/border
//   values are the component spec (colors still checked).
// - src/components/PageRipple.tsx: exact reference-effect parameters
//   (px rule only, as before).
// - src/components/primitives.tsx: RowButton is the one reusable
//   raw-button primitive (raw-button rule only).
// - @media / matchMedia breakpoints: CSS cannot use var() there.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const COLOR_ALLOW = new Set(["src/designTokens.js"]);
const PX_ALLOW = new Set([...COLOR_ALLOW, "src/components/PageRipple.tsx"]);
const RAW_BUTTON_ALLOW = new Set(["src/components/primitives.tsx"]);
const NAMED_COLORS =
  "black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|cyan|magenta|lime|olive|maroon|navy|teal|aqua|fuchsia|silver|gold|beige|ivory|coral|salmon|khaki|lavender|violet|indigo|crimson|tomato|turquoise|plum|orchid|slateblue|darkgray|darkgrey|lightgray|lightgrey|dimgray|dimgrey|hotpink|deeppink|skyblue|steelblue|seagreen|forestgreen|royalblue|midnightblue|rebeccapurple";
const SPACING_PROPS =
  "padding|paddingTop|paddingBottom|paddingLeft|paddingRight|paddingInline|paddingBlock|margin|marginTop|marginBottom|marginLeft|marginRight|marginInline|marginBlock|gap|rowGap|columnGap|fontSize|borderRadius|borderTopLeftRadius|borderTopRightRadius|borderBottomLeftRadius|borderBottomRightRadius|width|height|minWidth|minHeight|maxWidth|maxHeight|top|left|right|bottom|inset";
const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

let bad = 0;
const fail = (file, i, what, line) => {
  console.error(`${file}:${i + 1} ${what}: ${line.trim()}`);
  bad++;
};
for (const file of walk("src")) {
  if (!/\.(ts|tsx|css)$/.test(file)) continue;
  const inCore = file.startsWith("src/components/core/");
  const text = readFileSync(file, "utf8");
  let inBlockComment = false;
  for (const [i, raw] of text.split("\n").entries()) {
    if (inBlockComment) {
      if (raw.includes("*/")) inBlockComment = false;
      continue;
    }
    if (raw.includes("/*") && !raw.includes("*/")) inBlockComment = true;
    const line = raw.replace(/\/\*.*$/, "").replace(/^\s*\/\/.*$/, "");
    if (!COLOR_ALLOW.has(file)) {
      if (/#[0-9a-fA-F]{3,8}\b/.test(line) && !line.includes("var(--")) {
        fail(file, i, "hardcoded hex — use a Shade-DS token", line);
      }
      if (/\b(?:rgb|rgba|hsl|hsla)\(\s*\d/.test(line)) {
        fail(file, i, "hardcoded rgb/hsl — use a Shade-DS token", line);
      }
      // Named colors as a whole declaration value (transparent,
      // currentColor, inherit, var(--*) stay allowed).
      if (
        new RegExp(
          `\\b(?:color|background|backgroundColor|fill|stroke|borderColor)\\s*:\\s*["']?(?:${NAMED_COLORS})["']?\\s*[,;}]`,
          "i",
        ).test(line)
      ) {
        fail(file, i, "hardcoded named color — use a Shade-DS token", line);
      }
    }
    const pxExempt =
      PX_ALLOW.has(file) || inCore || /@media|matchMedia/.test(line);
    if (!pxExempt) {
      const stripped = line.replace(/var\(--[\w-]+\)/g, "");
      const px = stripped.match(/\b(\d+(?:\.\d+)?)px\b/g) ?? [];
      if (px.some((v) => Number.parseFloat(v) !== 0)) {
        fail(file, i, "hardcoded px — use a Shade-DS/layout token", line);
      }
      if (/\b\d+(?:\.\d+)?rem\b/.test(stripped)) {
        fail(file, i, "hardcoded rem — use a Shade-DS/layout token", line);
      }
      // Numeric JSX style spacing/size (React turns these into px).
      // CSS needs a unit, so px/rem above cover it; %/em/dvh are
      // relative layout, not hardcoded design values.
      const num = file.endsWith(".css") ? null : line.match(
        new RegExp(`\\b(?:${SPACING_PROPS})\\s*:\\s*(-?\\d+(?:\\.\\d+)?)\\b`),
      );
      if (num && Number.parseFloat(num[1]) !== 0) {
        fail(file, i, "hardcoded numeric spacing/size — use a Shade-DS token", line);
      }
    }
    if (file.endsWith(".css") && /cubic-bezier\(/.test(line)) {
      fail(file, i, "hardcoded ease — use var(--ease-*) token", line);
    }
    if (
      file.endsWith(".css") &&
      /\b(?:transition|animation)(?:-[\w-]+)?\s*:[^;]*\b\d+(?:\.\d+)?(?:ms|s)\b/.test(line)
    ) {
      fail(file, i, "hardcoded duration — use var(--shade-time-*) token", line);
    }
    if (
      !inCore &&
      file !== "src/motion.ts" &&
      !COLOR_ALLOW.has(file) &&
      /\bduration\s*:\s*(\d+(?:\.\d+)?)\b/.test(line) &&
      Number.parseFloat(line.match(/\bduration\s*:\s*(\d+(?:\.\d+)?)\b/)[1]) !== 0
    ) {
      fail(file, i, "hardcoded duration — use a designTokens.js token", line);
    }
    if (
      !inCore &&
      !COLOR_ALLOW.has(file) &&
      /\bfont-?[Ff]amily\s*:\s*["']?(?!var\(|inherit\b)[A-Za-z]/.test(line)
    ) {
      fail(file, i, "hardcoded font-family — use a Shade-DS font token", line);
    }
    // Plain borders/outlines in any form, anywhere on the line, core
    // included (Shifat 2026-12-30: never CSS border, Theme custom
    // getBorder1px/getOutline2px only — core is where borders live).
    // border-radius / borderRadius and none/var resets stay allowed.
    if (!COLOR_ALLOW.has(file)) {
      const borderDecl = line.match(
        /\b(border(?:-(?:top|bottom|left|right|width|style|color|inline|block)(?:-(?:width|style|color))?)?|border(?:Top|Bottom|Left|Right|Width|Style|Color|Inline|Block)(?:Width|Style|Color)?|outline(?:-(?:width|style|color|offset))?|outline(?:Width|Style|Color|Offset)?)\s*:\s*["']?([^"',;}]+)/,
      );
      if (borderDecl) {
        const value = borderDecl[2].trim();
        if (!/^(none|0|0px)$/.test(value) && !value.startsWith("var(--shade-border") && !value.startsWith("var(--shade-outline")) {
          fail(file, i, "plain CSS border/outline — use getBorder1px/getOutline2px technique", line);
        }
      }
    }
    // Border via assignment / setProperty / hand-rolled inset ring
    // outside the token source is still a plain CSS border.
    if (!COLOR_ALLOW.has(file) && (/\.style\.border\w*\s*=/.test(line) || /setProperty\(\s*['"]border/.test(line) || /inset 0 0 0 1px/.test(line))) {
      fail(file, i, "plain CSS border — use getBorder1px/getOutline2px technique", line);
    }
    // One standalone designTokens.js (Shifat 2026-12-30): raw spring/ease
    // literals anywhere else (core included) fail — import Spring/ease tokens.
    if (/\b(stiffness|damping)\s*:\s*\d/.test(line) || /\bease\s*:\s*\[/.test(line)) {
      fail(file, i, "raw spring/ease — use Spring/ease token from designTokens.js", line);
    }
    if (
      /\bduration\s*:\s*(\d+(?:\.\d+)?)\b/.test(line) &&
      Number.parseFloat(line.match(/\bduration\s*:\s*(\d+(?:\.\d+)?)\b/)[1]) !== 0
    ) {
      fail(file, i, "hardcoded duration — use transition token from designTokens.js", line);
    }
    // Zero Button overrides (Shifat 2026-12-30): configure props only.
    if (file.endsWith(".tsx") && /\b(customRadius|customFill|customColor)=/.test(line)) {
      fail(file, i, "Button override prop — configure variant/size/tone/selected/fullWidth only", line);
    }
    // Raw interactive elements: reuse Shade-DS components.
    if (
      file.endsWith(".tsx") &&
      !inCore &&
      !RAW_BUTTON_ALLOW.has(file) &&
      /<(button|select)\b/.test(line)
    ) {
      fail(file, i, "raw <button>/<select> — use core Button/Select or primitives RowButton", line);
    }
  }
}
/* Text swap masked slide up + chat delete no second confirmation
   (Shifat 2026-12-30): SwapText is the one swap primitive, wired
   into Button/LabelSlot/SwitchRow/Toast; the chat confirm row
   must never return (trash deletes, Undo toast is the net).
   Real repo only — ds-lint self-test fixtures have no App.tsx. */
if (existsSync("src/App.tsx")) {
  const read = (f) => { try { return readFileSync(f, "utf8"); } catch { return ""; } };
  const swap = read("src/components/core/SwapText.tsx");
  if (!swap.includes('overflow: "hidden"') || !swap.includes('y: "110%"') || !swap.includes('y: "-110%"') || !swap.includes("opacity: 1")) {
    fail("src/components/core/SwapText.tsx", 0, "SwapText must mask-slide up at constant opacity", "mask/y/opacity marker missing");
  }
  for (const f of ["src/components/core/Button.tsx", "src/components/primitives.tsx", "src/components/ToastStack.tsx"]) {
    if (!read(f).includes("SwapText")) fail(f, 0, "text swap must use SwapText masked slide", "SwapText missing");
  }
  const styles = read("src/styles.css");
  if (!/\.toast \{[^}]*border-radius:\s*var\(--shade-radius-full\); \/\* design-lint-ignore: toast pill exception/.test(styles)) {
    fail("src/styles.css", 0, "toasts must be pill Radius.Full (Shifat 2026-12-30)", "toast pill marker missing");
  }
  const app = read("src/App.tsx");
  if (app.includes("Delete this chat?") || app.includes("onfirmDeleteChatId")) {
    fail("src/App.tsx", 0, "chat thread: no second delete confirmation", "confirm row returned");
  }
}
if (bad) {
  console.error(`check-tokens: ${bad} violation(s)`);
  process.exit(1);
}
console.log("check-tokens: clean (design-system lint: no hardcoded color/spacing/border/ease/font, no raw button/select outside token source + core)");
