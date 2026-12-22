// Token guard: design values live in src/theme.ts (+ motion.ts springs).
// Fails on hardcoded hex colors or plain CSS borders elsewhere in src/.
// border:none resets are allowed (Shade-DS custom 1px technique only).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ALLOW = new Set([
  "src/theme.ts",
  "src/components/core/sub-components/theme-shim.ts",
  "src/attachments.ts", // canvas matte for image downscale, not UI color
]);
const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

let bad = 0;
for (const file of walk("src")) {
  if (!/\.(ts|tsx|css)$/.test(file) || ALLOW.has(file)) continue;
  const text = readFileSync(file, "utf8");
  let inBlockComment = false;
  for (const [i, raw] of text.split("\n").entries()) {
    // Comments may cite hex values / contrast ratios.
    if (inBlockComment) {
      if (raw.includes("*/")) inBlockComment = false;
      continue;
    }
    if (raw.includes("/*") && !raw.includes("*/")) inBlockComment = true;
    const line = raw.replace(/\/\*.*$/, "").replace(/^\s*\/\/.*$/, "");
    if (/#[0-9a-fA-F]{6}\b/.test(line) && !line.includes("var(--")) {
      console.error(`${file}:${i + 1} hardcoded hex — use a Shade-DS token: ${line.trim()}`);
      bad++;
    }
    const borderVal = line.match(/^\s*border\s*:\s*["']?([a-z]+)/)?.[1];
    if (borderVal && borderVal !== "none") {
      console.error(`${file}:${i + 1} plain CSS border — use getBorder1px technique: ${line.trim()}`);
      bad++;
    }
  }
}
if (bad) {
  console.error(`check-tokens: ${bad} violation(s)`);
  process.exit(1);
}
console.log("check-tokens: clean (tokens centralized in src/theme.ts)");
