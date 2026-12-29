// Design-system lint self-test: check-tokens.mjs must FAIL on each
// hardcoded/raw violation class and PASS on token/component code.
// Runs the real lint in a temp tree (it scans ./src from cwd).
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const lint = fileURLToPath(new URL("./check-tokens.mjs", import.meta.url));
const run = (files) => {
  const dir = mkdtempSync(join(tmpdir(), "ds-lint-"));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  try {
    execFileSync(process.execPath, [lint], { cwd: dir, encoding: "utf8", stdio: "pipe" });
    return { ok: true, out: "" };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
};

const violations = {
  "hardcoded hex": { "src/a.tsx": `export const a = <div style={{ color: "#ff0000" }} />;` },
  "hardcoded rgb": { "src/a.css": `.a { color: rgb(255, 0, 0); }` },
  "named color": { "src/a.css": `.a { background: red; }` },
  "hardcoded px": { "src/a.css": `.a { padding: 13px; }` },
  "hardcoded rem": { "src/a.css": `.a { padding: 1rem; }` },
  "numeric spacing": { "src/a.tsx": `export const a = <div style={{ padding: 13 }} />;` },
  "plain border": { "src/a.css": `.a { border: 1px solid var(--shade-base-surface-3); }` },
  "border variant": { "src/a.tsx": `export const a = <div style={{ borderTop: "1px solid red" }} />;` },
  "outline": { "src/a.css": `.a { outline: 2px solid var(--shade-focus-content-1); }` },
  "hardcoded ease": { "src/a.css": `.a { transition: opacity var(--shade-time-3x) cubic-bezier(0.2, 0, 0, 1); }` },
  "hardcoded duration": { "src/a.tsx": `export const a = { transition: { duration: 0.3 } };` },
  "hardcoded font": { "src/a.css": `.a { font-family: Arial, sans-serif; }` },
  "raw button": { "src/a.tsx": `export const a = <button type="button">Go</button>;` },
  "raw select": { "src/a.tsx": `export const a = <select />;` },
};
for (const [name, files] of Object.entries(violations)) {
  const r = run(files);
  assert.ok(!r.ok, `lint must fail on ${name}`);
  assert.match(r.out, /violation/, `lint must report ${name}`);
}

const clean = run({
  "src/a.tsx": `
    import { Button } from "./components/core/Button";
    import { RowButton } from "./components/primitives";
    export const a = <div style={{ padding: "var(--shade-space-m)", border: "none", width: "100%", minWidth: 0 }}>
      <Button>Go</Button><RowButton className="settings-row-btn">Row</RowButton>
    </div>;`,
  "src/a.css": `.a { color: var(--shade-base-content-1); background: transparent; border: none; outline: var(--shade-outline-2px-focus); width: 100%; height: 100dvh; gap: 0.2em; font-family: var(--shade-font-readable); transition: opacity var(--shade-time-3x) var(--ease-out); }`,
  "src/designTokens.js": `export const c = "#FFFFFF"; export const b = { border: "none", outline: "2px solid #000000" };`,
  "src/components/core/Button.tsx": `export const a = <button style={{ padding: 12, border: "none" }} />;`,
  "src/components/primitives.tsx": `export const RowButton = () => <button type="button" />;`,
});
assert.ok(clean.ok, `lint must pass token/component code: ${clean.out}`);
console.log(`test-ds-lint: ${Object.keys(violations).length} violation classes fail, token/component code passes`);
