// Shade-DS Design System Linter:
// Enforces Theme.tsx token discipline across src/:
//   1. No hardcoded colors (hex #RGB/#RGBA/#RRGGBB/#RRGGBBAA, rgb/rgba/hsl/hsla)
//   2. No plain CSS borders (border / border-top|right|bottom|left except none/0)
//   3. No undefined var(--shade-*) references (verified against src/theme.ts)
//   4. No non-token box-shadow (zero idle drop shadows; none or var(--shade-*) only)
//   5. No raw px border-radius in CSS (use var(--shade-radius-*), 0, 50%, or 999px)
//   6. No raw font-family in CSS (use var(--shade-font-*) or inherit)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ALLOW = new Set([
  "src/theme.ts",
  "src/components/core/sub-components/theme-shim.ts",
  "src/attachments.ts", // canvas matte for image downscale, not UI color
  "src/components/core/Border1px.tsx", // Shade-DS custom 1px border engine
  "src/components/core/Button.tsx", // Shade-DS verbatim Button clone
]);

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

// Collect all valid --shade-* CSS variables defined in src/theme.ts
const themeSource = readFileSync("src/theme.ts", "utf8");
const definedShadeVars = new Set(
  Array.from(themeSource.matchAll(/["'](--shade-[a-z0-9-]+)["']\s*:/g), (m) => m[1]),
);
if (definedShadeVars.size === 0) {
  console.error("check-tokens: could not parse --shade-* tokens from src/theme.ts");
  process.exit(1);
}

const stripComments = (raw, state) => {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    if (state.inBlock) {
      const end = raw.indexOf("*/", i);
      if (end === -1) return out;
      state.inBlock = false;
      i = end + 2;
      continue;
    }
    const blockStart = raw.indexOf("/*", i);
    const lineStart = raw.indexOf("//", i);
    if (blockStart !== -1 && (lineStart === -1 || blockStart < lineStart)) {
      out += raw.slice(i, blockStart);
      const end = raw.indexOf("*/", blockStart + 2);
      if (end === -1) {
        state.inBlock = true;
        return out;
      }
      i = end + 2;
      continue;
    }
    if (lineStart !== -1) {
      // Ignore URLs like https:// inside strings
      const prev = lineStart > 0 ? raw[lineStart - 1] : "";
      if (prev !== ":") {
        out += raw.slice(i, lineStart);
        return out;
      }
      out += raw.slice(i, lineStart + 2);
      i = lineStart + 2;
      continue;
    }
    out += raw.slice(i);
    break;
  }
  return out;
};

let bad = 0;
const report = (file, lineNum, rule, snippet) => {
  console.error(`${file}:${lineNum} [${rule}] ${snippet.trim()}`);
  bad++;
};

for (const file of walk("src")) {
  if (!/\.(ts|tsx|css)$/.test(file) || ALLOW.has(file)) continue;
  const isCss = file.endsWith(".css");
  const text = readFileSync(file, "utf8");
  const commentState = { inBlock: false };

  for (const [idx, raw] of text.split("\n").entries()) {
    const lineNum = idx + 1;
    const line = stripComments(raw, commentState);
    if (!line.trim()) continue;

    // 1. Undefined --shade-* CSS variables
    for (const m of line.matchAll(/var\(\s*(--shade-[a-z0-9-]+)/g)) {
      const varName = m[1];
      if (!definedShadeVars.has(varName)) {
        report(file, lineNum, "unknown-token", `${varName} is not defined in src/theme.ts`);
      }
    }

    // 2. Hardcoded colors (3/4/6/8-digit hex or rgb/rgba/hsl/hsla)
    // Ignore HTML entity/fragment anchors in URLs or regexes; check CSS color contexts
    const hexMatch = line.match(/(?<![\w-])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/);
    if (hexMatch && !line.includes("var(--") && !/https?:\/\//.test(line) && !/RegExp|\/#/.test(line) && !/mask-image\s*:/.test(line)) {
      report(file, lineNum, "hardcoded-color", `use a Shade-DS token instead of ${hexMatch[0]}: ${line}`);
    }
    const fnColorMatch = line.match(/\b(?:rgba?|hsla?)\s*\(/i);
    if (fnColorMatch && !line.includes("var(--")) {
      report(file, lineNum, "hardcoded-color", `use a Shade-DS token instead of ${fnColorMatch[0]}): ${line}`);
    }

    // 3. Plain CSS borders (CSS & inline style objects)
    const cssBorderMatch = line.match(
      /^\s*(?:border(?:-(?:top|right|bottom|left))?|border(?:Top|Right|Bottom|Left)?)\s*:\s*["']?([^;"',}]+)/,
    );
    if (cssBorderMatch) {
      const val = cssBorderMatch[1].trim().toLowerCase();
      const allowedBorder = val === "none" || val === "0" || val === "0px" || val === "inherit" || val === "unset";
      if (!allowedBorder && !val.startsWith("var(--shade-")) {
        report(file, lineNum, "plain-border", `use getBorder1px technique instead of plain border: ${line}`);
      }
    }

    // 4. Non-token box-shadow (zero idle drop shadows)
    const shadowMatch = line.match(/^\s*(?:box-shadow|boxShadow)\s*:\s*["']?([^;"',}]+)/);
    if (shadowMatch) {
      const val = shadowMatch[1].trim().toLowerCase();
      if (val !== "none" && val !== "inherit" && !val.includes("var(--shade-")) {
        report(file, lineNum, "box-shadow", `use Shade-DS surface contrast or token instead of drop shadow: ${line}`);
      }
    }

    // 5. CSS-only checks for raw border-radius and raw font-family
    if (isCss) {
      const radiusMatch = line.match(/^\s*border-radius\s*:\s*([^;]+)/);
      if (radiusMatch) {
        const val = radiusMatch[1].trim();
        const isTokenOrStandard =
          val.includes("var(--shade-radius-")
          || /^(?:0|50%|999px|9999px|inherit|unset|initial)$/.test(val);
        if (!isTokenOrStandard) {
          report(file, lineNum, "raw-radius", `use var(--shade-radius-*) instead of "${val}": ${line}`);
        }
      }

      const fontMatch = line.match(/^\s*font-family\s*:\s*([^;]+)/);
      if (fontMatch) {
        const val = fontMatch[1].trim();
        if (!val.includes("var(--shade-font-") && !/^(?:inherit|unset|initial)$/.test(val)) {
          report(file, lineNum, "raw-font", `use var(--shade-font-*) instead of "${val}": ${line}`);
        }
      }
    }
  }
}

if (bad) {
  console.error(`check-tokens: ${bad} Shade-DS violation(s)`);
  process.exit(1);
}
console.log(`check-tokens: clean (${definedShadeVars.size} Shade-DS tokens verified across src/)`);
