// Unified connectors: only Upsy + pods by default, custom feature kept.
// Upsy is ONE server-side connector (Shifat 2026-12-21 22:37 Dhaka):
// "It should be same server. No need extra cloud. No need client side."
// One Connect -> server OAuth; token lives only on Starfall's server,
// never in the browser, no "Turn on cloud" second step, no API-key paste.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  DEFAULT_CONNECTORS, POD_PRESETS, unifyServers, catalogForServer,
  cloudLabel, isCloudUploadable, upsyState, needsKeyBeforeConnect,
  UPSY_MCP_URL, UPSY_CONNECT_PATH, zeroToolsNote,
} from "../src/connectors.ts";

// Default list = Upsy + 3 pods, each with instructions + links. Nothing else.
assert.deepEqual(DEFAULT_CONNECTORS.map((c) => c.id),
  ["upsy", "instabox", "droidpod", "winpod", "browserpod"]);
for (const c of DEFAULT_CONNECTORS) {
  assert.ok(c.instructions.length >= 2, `${c.id} instructions`);
  assert.ok(c.links.length >= 1 && c.links.every((l) => l.url.startsWith("https://")), `${c.id} links`);
}
assert.equal(DEFAULT_CONNECTORS[0].cloud, "cloud");
assert.equal(DEFAULT_CONNECTORS[1].cloud, "cloud");
assert.ok(DEFAULT_CONNECTORS.slice(2).every((c) => c.cloud === "device"));
assert.deepEqual(POD_PRESETS.map((p) => p.name),
  ["InstaBox (cloud computer)", "DroidPod (phone)", "WinPod (computer)", "BrowserPod (browser)"]);

// InstaBox free plan usable now: hosted MCP prefilled, Bearer API key, honest limits.
const instabox = DEFAULT_CONNECTORS.find((c) => c.id === "instabox");
assert.equal(instabox.url, "https://api.instabox.sh/mcp");
assert.equal(POD_PRESETS[0].url, "https://api.instabox.sh/mcp");
assert.match(instabox.instructions.join(" "), /free.*1 machine|1 machine.*free/i);
assert.match(instabox.instructions.join(" "), /API key/i);
assert.match(instabox.instructions.join(" "), /Authorization: Bearer|Bearer field/i);
assert.match(instabox.instructions.join(" "), /pauses after 30 minutes/i);
assert.ok(instabox.links.some((l) => l.url === "https://instabox.sh/docs/mcp.md"));
assert.ok(!/partnership|credits/i.test(instabox.instructions.join(" ")));
assert.match(cloudLabel({ id: "i", name: "InstaBox (cloud computer)" }), /cloud/i);

assert.equal(needsKeyBeforeConnect({ name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp" }), true);
assert.equal(needsKeyBeforeConnect({ name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", token: "k" }), false);
assert.equal(needsKeyBeforeConnect({ name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", serverSide: true }), false);
assert.equal(needsKeyBeforeConnect({ name: "WinPod (computer)", url: "https://x.example/mcp" }), false);

// Upsy instructions: one connect, server-side, no key paste, no cloud toggle.
const upsyCopy = DEFAULT_CONNECTORS[0].instructions.join(" ");
assert.match(upsyCopy, /connect upsy once/i);
assert.ok(!/api key|paste|turn on cloud|cloud off/i.test(upsyCopy), upsyCopy);

// Same server: browser talks to Starfall's own /api/upsy, never holds a token.
assert.equal(UPSY_MCP_URL, "/api/upsy");
assert.equal(UPSY_CONNECT_PATH, "/api/upsy?action=start");

// Unify: empty legacy presets dropped, pod presets ensured once,
// user customs + connected legacy kept; legacy client-side Upsy entry is
// rewritten to the server endpoint with NO token (migration, not data loss).
const legacy = [
  { id: "a", name: "Phone", url: "", note: "Paste link from phone app." },
  { id: "b", name: "Other app", url: "", note: "Paste any connector link." },
  { id: "c", name: "Web automation (builders)", url: "", note: "x" },
  { id: "d", name: "Files, read-only (builders)", url: "", note: "x" },
  { id: "e", name: "Computer", url: "https://win.example/mcp", note: "" },
  { id: "f", name: "My custom", url: "https://custom.example/mcp", note: "" },
  { id: "upsy-mcp", name: "Upsy", url: "https://upsy.ai/connect", token: "client-token", note: "" },
];
const unified = unifyServers(legacy);
const names = unified.map((s) => s.name);
assert.ok(!names.includes("Other app") && !names.some((n) => n.includes("builders")));
assert.ok(names.includes("My custom") && names.includes("Upsy"));
assert.ok(names.includes("Computer")); // connected legacy kept, never delete user data
for (const p of POD_PRESETS) assert.equal(names.filter((n) => n === p.name).length, 1, p.name);
const migratedUpsy = unified.find((s) => s.id === "upsy-mcp");
assert.equal(migratedUpsy.url, "/api/upsy");
assert.equal(migratedUpsy.token ?? "", "");
// Idempotent.
assert.deepEqual(unifyServers(unified).map((s) => s.id), unified.map((s) => s.id));

// Regression 2026-12-25: screenshot showed InstaBox 4x. Seeded presets
// get fresh ids each mount and merge appends them, so saved duplicates
// must collapse to ONE catalog row — keeping the connected/keyed copy.
const dupes = unifyServers([
  { id: "i1", name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", note: "" },
  { id: "i2", name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", note: "" },
  { id: "i3", name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", token: "k", note: "" },
  { id: "i4", name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", note: "" },
  { id: "c1", name: "My custom", url: "https://custom.example/mcp", note: "" },
  { id: "c2", name: "My custom", url: "https://custom.example/mcp", note: "" },
  { id: "c3", name: "My custom", url: "https://other.example/mcp", note: "" },
]);
assert.equal(dupes.filter((s) => s.name === "InstaBox (cloud computer)").length, 1, "InstaBox once");
assert.equal(dupes.find((s) => s.name === "InstaBox (cloud computer)").id, "i3", "keyed copy kept");
assert.equal(dupes.filter((s) => s.name === "My custom").length, 2, "exact dup dropped, distinct kept");
assert.deepEqual(unifyServers(dupes).map((s) => s.id), dupes.map((s) => s.id), "dedupe idempotent");

// Regression 2026-12-26: InstaBox "connected, 0 tools". A bare copy
// with stale connected status must not shadow the keyed/server-side
// copy, and the 0-actions note must name the key-scope fix.
const shadowed = unifyServers([
  { id: "bare", name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", status: "connected", tools: [], note: "" },
  { id: "keyed", name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp", serverSide: true, tools: [], note: "" },
]);
assert.equal(shadowed.find((s) => s.name === "InstaBox (cloud computer)").id, "keyed",
  "keyed copy beats bare connected-0 copy");
assert.match(zeroToolsNote({ name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp" }),
  /0 actions.*Full access.*machines:read/s);
assert.match(instabox.instructions.join(" "), /Full access/);
assert.match(instabox.instructions.join(" "), /machines:read \+ machines:write \+ images:read/);

// Catalog matching for instructions in the row body.
assert.equal(catalogForServer({ name: "WinPod (computer)" })?.id, "winpod");
assert.equal(catalogForServer({ name: "Computer" })?.id, "winpod");
assert.equal(catalogForServer({ name: "My custom" }), null);

// Labels: Upsy always server/cloud, pods need machine on. No second state.
assert.match(cloudLabel({ id: "upsy-mcp", name: "Upsy" }), /cloud.*machine is off/i);
assert.match(cloudLabel({ id: "x", name: "WinPod (computer)" }), /machine on/i);
assert.match(cloudLabel({ id: "y", name: "My custom", url: "https://c.example/mcp" }), /cloud/i);

// Nothing Upsy-shaped is ever uploaded from the client: server already has it.
assert.equal(isCloudUploadable({ id: "upsy-mcp", url: "/api/upsy", token: "" }), false);
assert.equal(isCloudUploadable({ id: "upsy-mcp", url: "https://upsy.ai/connect", token: "upsy_sk_abc" }), false);
assert.equal(isCloudUploadable({ id: "p", url: "https://pod.example/mcp", token: "t" }), true);
assert.equal(isCloudUploadable({ id: "p", url: "", token: "" }), false);

// ONE state: connected or not. No cloud-off / turn-on-cloud anywhere.
assert.deepEqual(upsyState(false), { pill: "Not connected", action: "connect" });
assert.deepEqual(upsyState(true), { pill: "Connected", action: "none" });

// Source guard: the two-step client+cloud design is gone for good.
assert.equal(existsSync(new URL("../api/upsy-cloud.ts", import.meta.url)), false,
  "api/upsy-cloud.ts must be replaced by same-server api/upsy.ts");
assert.equal(existsSync(new URL("../api/upsy.ts", import.meta.url)), true);
for (const file of ["../src/App.tsx", "../src/components/SettingsView.tsx", "../src/connectors.ts"]) {
  const src = readFileSync(new URL(file, import.meta.url), "utf8");
  assert.ok(!/turn on cloud|cloud off|upsy-cloud|Upsy for cloud/i.test(src), file);
  assert.ok(!/UPSY_API_KEY_SECRET|UPSY_OAUTH_TOKEN_SECRET/.test(src), `${file} holds no client Upsy secret`);
}

// Functional guard (2027-01-02): connector save/remove/clear and
// sign-out must carry deadlines and fail honestly — never hang a
// button forever, never claim a saved key is gone when it is not.
{
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(!/await fetch\("\/api\/connector/.test(app), "connector actions use fetchWithTimeout");
  assert.ok(!/void fetch\("\/api\/connector/.test(app), "connector fire-and-forget uses fetchWithTimeout");
  assert.ok(!/fetch\("\/api\/auth\/logout"/.test(app), "sign-out uses fetchWithTimeout");
  assert.match(app, /Could not remove the saved key/);
  assert.match(app, /Could not sign out\. Check your connection and try again\./);
  // Upsy status/disconnect same hang class (2027-01-02): every Upsy
  // fetch carries a deadline, never bare fetch(UPSY_...).
  const settings = readFileSync(new URL("../src/components/SettingsView.tsx", import.meta.url), "utf8");
  assert.ok(!/fetch\(UPSY_/.test(app), "App Upsy fetches use fetchWithTimeout");
  assert.ok(!/fetch\(UPSY_/.test(settings), "Settings Upsy fetches use fetchWithTimeout");
  assert.match(settings, /Could not disconnect Upsy\. It is still connected; try again in a moment\./);
  // Failed disconnect stays connected (2027-01-02): the generic error
  // state flipped the card to Connect Upsy only, losing Disconnect
  // after the toast faded while the grant was still live server-side.
  const disconnectFn = settings.slice(settings.indexOf("handleDisconnectUpsy"));
  assert.match(disconnectFn, /catch \{[\s\S]*?setUpsyStatus\("connected"\)/,
    "failed disconnect returns to the connected card");
  assert.match(settings, /connectedLike = upsyStatus === "connected" \|\| upsyStatus === "disconnecting"/,
    "disconnecting keeps connected actions, no Connect flash");
  // Signed-in dispatch/sandbox/computer same hang class (2027-01-02):
  // no raw fetch( may remain in App.tsx at all — every request carries
  // a deadline, and a stall/reject answers honestly without claiming
  // nothing ran (the request may have reached the server).
  assert.ok(!/(?<![A-Za-z])fetch\(/.test(app), "App.tsx has no raw fetch without deadline");
  assert.match(app, /could not confirm whether it ran\. Check before trying again\./);
  // Custom-connector Disconnect (2027-01-02): the row vanished and
  // "disconnected" was claimed before the server removal landed, and
  // its failure was swallowed — the encrypted key stayed in the
  // server profile, still dispatchable, with no row left to retry
  // from. Removal must answer, and the claim must wait for it.
  assert.match(app, /const removeConnectorFromServer = useCallback\(async \(id: string\): Promise<boolean>/,
    "server removal reports success or failure");
  assert.ok(!/(?<!await )removeConnectorFromServer\(server\.id\);/.test(app),
    "no fire-and-forget server removal at call sites");
  assert.match(app, /Could not disconnect \$\{server\.name\}\. It is still connected; try again in a moment\./,
    "failed disconnect says it is still connected");
  assert.match(app, /const disconnectConnector = useCallback\(async \(server: McpServerConfig\): Promise<boolean>/,
    "one shared honest disconnect for settings and voice");
  const disconnectFn2 = app.slice(app.indexOf("const disconnectConnector"));
  assert.ok(disconnectFn2.indexOf("await removeConnectorFromServer")
    < disconnectFn2.indexOf("list.filter((x) => x.id !== server.id)"),
    "row is removed only after the server confirms");
  assert.match(app, /onClick=\{\(\) => \{ void disconnectConnector\(server\)/,
    "settings Disconnect uses the honest path");
  // Connector-list on-device save (2027-01-02): the debounced
  // saveSecret was fire-and-forget — a full/busy device threw an
  // unhandled QuotaExceededError and connector changes silently
  // reverted on reopen. Failure must be caught and said once.
  assert.ok(!/void saveSecret\("mcp-servers"[^)]*\);\s*\n/.test(app),
    "connector save is never fire-and-forget");
  assert.match(app, /could not save your connectors on this device just now/,
    "failed connector save says so plainly");
  assert.match(app, /serversSaveFailedRef/,
    "connector save failure is said once until a save lands");
  // OAuth sign-in start (2027-01-02): no busy word or guard meant a
  // second tap on a slow phone started a second sign-in — burning
  // dynamic-registration quota and overwriting the single pending
  // state/verifier, so the first return landed as a state mismatch.
  // One start at a time, ref-guarded, busy word shown; the failed
  // start's note reads error, not calm helper grey.
  assert.match(app, /oauthStartingRef/,
    "OAuth start is ref-guarded against double dispatch");
  assert.match(app, /if \(oauthStartingRef\.current\) return;/,
    "second OAuth tap is refused while one start runs");
  assert.match(app, /oauthStartingId === server\.id \? "Starting…"/,
    "OAuth button shows its busy word while starting");
  assert.match(app, /setOauthFailedNote\(\{ id: server\.id, note: msg \}\)/,
    "failed OAuth start marks its note as the error");
  assert.match(app, /oauthFailedNote\?\.id === server\.id && oauthFailedNote\.note === server\.note/,
    "failed OAuth note reads error only while it is on screen");
  // MCP key create/revoke (2027-01-02): busy was state-only, so a
  // same-tick double tap could create two keys and the shown-once
  // secret of the first was overwritten — an orphan live credential.
  // Ref-guarded like ChatGPT, busy word names the running action,
  // and a 200 {ok:false} revoke (key already gone server-side) must
  // not read as a fresh success without checking the body.
  assert.match(app, /mcpKeyBusyRef/,
    "MCP key actions are ref-guarded against double dispatch");
  assert.equal((app.match(/if \(mcpKeyBusyRef\.current\) return;/g) ?? []).length, 2,
    "both create and revoke refuse a second same-tick tap");
  assert.match(app, /mcpKeyBusy === "create" \? "Creating…" : "Create API key"/,
    "Create shows its busy word while creating");
  assert.match(app, /mcpKeyBusy === k\.id \? "Revoking…" : "Revoke"/,
    "only the revoking key's button shows its busy word");
  assert.match(app, /if \(!r\.ok \|\| j\?\.ok === false\) throw new Error\("revoke failed"\)/,
    "revoke checks the body, not only HTTP status");
  const mcpAuth = readFileSync(new URL("../api/_mcp-auth.ts", import.meta.url), "utf8");
  const revokeFn = mcpAuth.slice(mcpAuth.indexOf("export async function revokeApiKey"));
  assert.ok(revokeFn.indexOf("mcp-auth/revoked/") < revokeFn.indexOf("listApiKeys"),
    "server saves the deny record even when the key is missing from the index");
}

console.log("test-connectors: ok");
