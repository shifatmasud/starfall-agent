// Regression guard for the live 2026-12-22 /api/connector 500:
// ERR_MODULE_NOT_FOUND /var/task/src/mcp-headers.ts imported from
// api/connector.js. Vercel compiles api/*.ts to .js and preserves
// import specifiers, and does not package src/ into functions.
// Law: api/ never imports from src/, and api/ relative specifiers
// use ".js" (NodeNext) so they resolve to the compiled output.
// Shared pure helpers live canonically in api/_*.ts; src/*.ts files
// of the same name are re-exports only, so browser and server share
// one implementation with no drift.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);

const apiFiles = walk(join(root, "api")).filter((f) => f.endsWith(".ts"));
assert.ok(apiFiles.length > 10, "api files found");
for (const file of apiFiles) {
  const text = readFileSync(file, "utf8");
  assert.ok(!/from\s+["'][^"']*\/src\//.test(text), `${file} imports from src/`);
  assert.ok(!/from\s+["']\.[^"']*\.ts["']/.test(text), `${file} uses a .ts specifier`);
  assert.ok(!/import\(["']\.[^"']*\.ts["']\)/.test(text), `${file} dynamic-imports .ts`);
}

const shared = ["context-assembly", "mcp-headers", "tool-router", "tool-args",
  "upsy-apps", "tool-candidates", "pool", "tool-index"];
for (const name of shared) {
  const shim = readFileSync(join(root, "src", `${name}.ts`), "utf8");
  assert.ok(shim.includes(`export * from "../api/_${name}.ts"`),
    `src/${name}.ts must re-export api/_${name}.ts`);
  assert.ok(!/export (function|const|class|interface|type) /.test(shim),
    `src/${name}.ts must not carry its own implementation`);
}

// Compile the api tree the way Vercel does (ts -> js, specifiers
// preserved) and import the compiled connector/gemini functions:
// any missing packaged module fails here, not in production.
// Compile inside the repo so node_modules resolves like production.
const out = mkdtempSync(join(root, ".tmp-api-packaging-"));
try {
  execFileSync(join(root, "node_modules/.bin/tsc"), [
    ...apiFiles, "--outDir", out, "--rootDir", root,
    "--module", "nodenext", "--moduleResolution", "nodenext",
    "--target", "es2022", "--skipLibCheck", "--esModuleInterop",
    "--allowImportingTsExtensions", "--noEmitOnError", "false",
  ], { cwd: root, stdio: "pipe" });
} catch { /* type errors elsewhere must not mask the import check */ }
try {
  for (const entry of ["api/connector.js", "api/gemini.js", "api/upsy.js"]) {
    const mod = await import(pathToFileURL(join(out, entry)).href);
    assert.ok(Object.keys(mod).length > 0, `${entry} exports handlers`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
console.log("api packaging ok: no src/ imports, compiled functions import clean");
