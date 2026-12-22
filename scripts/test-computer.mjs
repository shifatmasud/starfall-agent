// Starfall Computer v1 mocks (Shifat 2026-12-22): persistent per-account
// cloud workspace, built-in internal hand, internet on but private
// networks blocked, no secrets, spoken-yes for destructive actions.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  CHROMIUM_LITE, COMPUTER_LIMITS, COMPUTER_NETWORK_POLICY,
  applyComputerRunResult, chromiumLiteReadyScript, chromiumLiteSeedScript,
  computerStatus, deleteComputerFile, exportComputer, listComputerFiles,
  readComputerFile, resetComputer, restoreComputerSnapshot,
  sanitizeComputerPath, sanitizeComputerWorkspace, seedComputerWorkspace,
  snapshotComputer,
  validateBrowserUrl, browserRisk, writeComputerFile,
} from "../server/computer.ts";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// Seeded identity: instructions + notes, feels owned from minute one.
let ws = seedComputerWorkspace(1000);
const seeded = listComputerFiles(ws).map((f) => f.path);
assert.ok(seeded.includes("README.md"), seeded.join(","));
assert.ok(seeded.includes("notes/memory.md"));
assert.match(readComputerFile(ws, "README.md").text, /Starfall Computer/);
assert.equal(computerStatus(ws).files, seeded.length);

// Path safety: traversal, absolute, backslash, secret files refused.
for (const bad of ["../etc/passwd", "/etc/passwd", "a\\b", "a/../../b", ".env", "keys/id_rsa", "cert.pem", "", ".git/config", "node_modules/x.js"]) {
  assert.equal(sanitizeComputerPath(bad), null, bad);
}
assert.equal(sanitizeComputerPath("src/app.js"), "src/app.js");
assert.equal(sanitizeComputerPath("./src//app.js"), "src/app.js");

// Write/read round-trip; secret-looking content refused, normal code ok.
let r = writeComputerFile(ws, "src/app.js", "console.log('hi')\n", 2000);
assert.equal(r.ok, true); ws = r.workspace;
assert.equal(readComputerFile(ws, "src/app.js").text, "console.log('hi')\n");
r = writeComputerFile(ws, "leak.txt", "key is " + "AI" + "zaSyD1234567890abcdefghijklmnopqrstuv", 2000);
assert.equal(r.ok, false);
r = writeComputerFile(ws, "ok.js", "const token = readToken();\n", 2000);
assert.equal(r.ok, true); ws = r.workspace;
// Caps: oversized file refused.
r = writeComputerFile(ws, "big.txt", "x".repeat(COMPUTER_LIMITS.maxFileBytes + 1), 2000);
assert.equal(r.ok, false);

// Snapshot -> change -> restore brings files back; snapshots capped.
r = snapshotComputer(ws, "before", 3000); assert.equal(r.ok, true); ws = r.workspace;
const snapId = ws.snapshots[0].id;
ws = writeComputerFile(ws, "src/app.js", "changed\n", 4000).workspace;
r = restoreComputerSnapshot(ws, snapId, 5000); assert.equal(r.ok, true); ws = r.workspace;
assert.equal(readComputerFile(ws, "src/app.js").text, "console.log('hi')\n");
for (let i = 0; i < COMPUTER_LIMITS.maxSnapshots + 3; i++) {
  ws = snapshotComputer(ws, `s${i}`, 6000 + i).workspace;
}
assert.equal(ws.snapshots.length, COMPUTER_LIMITS.maxSnapshots);

// Run result: sandbox files saved back, junk/secret paths dropped, caps held.
const b64 = (s) => Buffer.from(s).toString("base64");
r = applyComputerRunResult(ws, [
  { path: "out/result.txt", contentB64: b64("done\n") },
  { path: "node_modules/pkg/index.js", contentB64: b64("junk") },
  { path: ".env", contentB64: b64("SECRET=1") },
  { path: "../escape.txt", contentB64: b64("no") },
], { command: "node src/app.js", exitCode: 0, at: 7000 });
assert.equal(r.ok, true); ws = r.workspace;
assert.equal(readComputerFile(ws, "out/result.txt").text, "done\n");
assert.equal(readComputerFile(ws, ".env"), null);
assert.equal(computerStatus(ws).lastRun.exitCode, 0);

// Export carries files, never snapshots' duplicates or secrets.
const exp = exportComputer(ws, 8000);
assert.ok(exp.files.some((f) => f.path === "out/result.txt"));
assert.ok(!JSON.stringify(exp).includes("SECRET=1"));

// Delete + reset are plain workspace ops (confirm enforced by API/client).
ws = deleteComputerFile(ws, "out/result.txt", 9000).workspace;
assert.equal(readComputerFile(ws, "out/result.txt"), null);
ws = resetComputer(ws, 10000).workspace;
assert.deepEqual(listComputerFiles(ws).map((f) => f.path), seeded);

// Internet ON, private networks OFF (Shifat 2026-12-22 01:19 Dhaka).
assert.deepEqual(COMPUTER_NETWORK_POLICY.allow, ["*"]);
for (const cidr of ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12",
  "192.168.0.0/16", "169.254.0.0/16", "100.64.0.0/10", "0.0.0.0/8"]) {
  assert.ok(COMPUTER_NETWORK_POLICY.subnets.deny.includes(cidr), cidr);
}

// Cloudflare Free endpoint: workspace + Browser Run, no shell by design.
assert.equal(existsSync(new URL("../api/computer.ts", import.meta.url)), true);
const api = read("../api/computer.ts");
assert.match(api, /Browser Run/);
assert.match(api, /No shell here by design/);
assert.match(api, /InstaBox free cloud computer is a default connector/);
assert.doesNotMatch(api, /@vercel\/sandbox|Sandbox\.fork|chromiumLiteSeedScript/);
assert.doesNotMatch(read("../wrangler.jsonc"), /r2_buckets/);
assert.match(read("../wrangler.jsonc"), /new_sqlite_classes/);
console.log("computer tests passed");
