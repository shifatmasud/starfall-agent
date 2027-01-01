// Precomputed release for quota-split provisioning: bundled worker +
// asset manifest (hashes computed here, never on the entry Worker).
// Entry serves dist/release/{worker.js,manifest.json}; assets are the
// entry's own static files, streamed to the user's account at provision.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dist = join(root, "dist");
const out = join(dist, "release");
mkdirSync(out, { recursive: true });
execFileSync(join(root, "node_modules/.bin/esbuild"), [
  join(root, "cloudflare/worker.ts"), "--bundle", "--format=esm",
  "--platform=node", "--target=es2022", "--external:node:*", `--outfile=${join(out, "worker.js")}`,
], { stdio: "inherit" });

const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain" };
function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (path === out) return [];
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const assets = walk(dist).map(path => {
  const body = readFileSync(path);
  const ext = extname(path);
  // Wrangler asset hash: sha256(content + extension), 32 hex chars.
  const hash = createHash("sha256").update(body).update(ext.slice(1)).digest("hex").slice(0, 32);
  const assetPath = "/" + relative(dist, path);
  // _headers/_redirects are Cloudflare config: uploaded to the user's
  // assets they apply, but the entry never serves them back, so the
  // provisioner cannot fetch them. Inline their (tiny) content.
  const inline = assetPath === "/_headers" || assetPath === "/_redirects";
  return { path: assetPath, hash, size: body.length, type: TYPES[ext] ?? "application/octet-stream",
    ...(inline ? { base64: body.toString("base64") } : {}) };
}).sort((a, b) => a.path.localeCompare(b.path));
const worker = readFileSync(join(out, "worker.js"));
const version = createHash("sha256").update(worker).update(JSON.stringify(assets)).digest("hex").slice(0, 12);
writeFileSync(join(out, "manifest.json"), JSON.stringify({ version, assets }, null, 1));
console.log(`release ${version}: worker ${worker.length}B, ${assets.length} assets`);
