// Token guard (hardcoded purge, Shifat 2026-12-23): design values live
// in src/theme.ts (+ motion.ts springs). Fails on hardcoded hex/rgb/hsl
// colors, px literals, cubic-bezier eases, or plain CSS borders in src/.
// Documented exemptions, each with a reason that cannot be tokenized:
// - src/theme.ts + theme-shim: the token source itself.
// - src/components/core/**: exact Shade-DS clones; upstream px values are
//   the component spec (colors still checked).
// - src/components/PageRipple.tsx: exact reference-effect parameters.
// - @media / matchMedia breakpoints: CSS cannot use var() there.
// - 0px: zero is not a design value. border:none resets allowed.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const COLOR_ALLOW = new Set([
  "src/theme.ts",
  "src/components/core/sub-components/theme-shim.ts",
]);
const PX_ALLOW = new Set([...COLOR_ALLOW, "src/components/PageRipple.tsx"]);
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
    }
    const pxExempt =
      PX_ALLOW.has(file) ||
      file.startsWith("src/components/core/") ||
      /@media|matchMedia/.test(line);
    if (!pxExempt) {
      const stripped = line.replace(/var\(--[\w-]+\)/g, "");
      const px = stripped.match(/\b(\d+(?:\.\d+)?)px\b/g) ?? [];
      if (px.some((v) => Number.parseFloat(v) !== 0)) {
        fail(file, i, "hardcoded px — use a Shade-DS/layout token", line);
      }
    }
    if (file.endsWith(".css") && /cubic-bezier\(/.test(line)) {
      fail(file, i, "hardcoded ease — use var(--ease-*) token", line);
    }
    const borderVal = COLOR_ALLOW.has(file) ? null : line.match(/^\s*border\s*:\s*["']?([a-z]+)/)?.[1];
    if (borderVal && borderVal !== "none") {
      fail(file, i, "plain CSS border — use getBorder1px technique", line);
    }
  }
}
if (bad) {
  console.error(`check-tokens: ${bad} violation(s)`);
  process.exit(1);
}
console.log("check-tokens: clean (no hardcoded color/px/ease outside token source)");
