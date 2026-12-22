// Upsy never connects (Shifat 2026-12-22): two deterministic killers.
// 1) Account auto-sync rewrote the executor profile without the Upsy
//    grant, so a just-connected (or just-started) Upsy vanished.
// 2) Every Connect tap dynamic-registered a fresh OAuth client from
//    Vercel's shared egress IP; Upsy allows 30 registrations/hour/IP.
// Fix contract: grant survives every profile rewrite, and Starfall
// identifies itself with a Client ID Metadata Document (CIMD) — no
// registration call on the connect path at all.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const account = read("../api/_account.ts");
const upsy = read("../api/upsy.ts");
const upsyLib = read("../api/_upsy.ts");

// 1) syncAutomationFromAccount must preserve the one server grant,
//    its executor server entry, and the overnight-key choice.
assert.match(account, /upsy:\s*existing\?\.upsy/,
  "account sync must preserve the Upsy grant (incl. pending OAuth)");
assert.match(account, /keyOvernight:\s*existing\?\.keyOvernight/,
  "account sync must preserve keyOvernight");
assert.match(account, /UPSY_SERVER_ID/,
  "account sync must keep the Upsy executor server entry");
assert.match(account, /migrateUpsy\(existing\)/,
  "account sync must migrate a legacy grant before preserving it");

// 2) Connect path: CIMD, zero dynamic registration.
assert.ok(!upsy.includes("UPSY_REGISTER"),
  "connect must not dynamic-register a client on every tap");
assert.match(upsyLib, /clientMetadata/,
  "Upsy lib must expose the client metadata document");
assert.match(upsy, /client-metadata/,
  "metadata document must be served same-server");
assert.match(upsy, /client_id:\s*clientId/,
  "authorize/token must use the metadata URL as client_id");

console.log("test-upsy-connect: ok");
