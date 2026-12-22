// Header-auth custom MCP: prefilled Authorization: Bearer + arbitrary
// custom headers, OAuth kept. Secrets never logged/indexed/returned.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseCustomHeaders, buildMcpHeaders, validateCustomHeaders,
  BEARER_HEADER_LABEL, stripBearerPrefix,
} from "../src/mcp-headers.ts";

// Prefill contract: the field IS Authorization: Bearer, person pastes key only.
assert.equal(BEARER_HEADER_LABEL, "Authorization: Bearer");
assert.equal(stripBearerPrefix("Bearer abc123"), "abc123");
assert.equal(stripBearerPrefix("abc123"), "abc123");

// Token field -> Authorization: Bearer <key>, no OAuth needed.
assert.deepEqual(buildMcpHeaders("key-1", ""), { Authorization: "Bearer key-1" });
// Pasted full header value is not double-prefixed.
assert.deepEqual(buildMcpHeaders("Bearer key-1", ""), { Authorization: "Bearer key-1" });
// Arbitrary headers, one per line, values may contain colons.
assert.deepEqual(
  buildMcpHeaders("", "x-api-key: k2\nX-Workspace: a:b\nAccept: application/json"),
  { "x-api-key": "k2", "X-Workspace": "a:b", Accept: "application/json" });
// Explicit Authorization header wins over the token field (one truth).
assert.deepEqual(
  buildMcpHeaders("old", "Authorization: Bearer new"),
  { Authorization: "Bearer new" });
// Case-insensitive dedupe: last wins, one entry.
assert.deepEqual(parseCustomHeaders("X-Key: 1\nx-key: 2"), { "x-key": "2" });
// Blank lines / comments ignored.
assert.deepEqual(parseCustomHeaders("\n# note\nX-A: 1\n"), { "X-A": "1" });

// Validation: plain errors, hop-by-hop + host headers refused, caps.
assert.match(validateCustomHeaders("Host: evil.example") ?? "", /not allowed/i);
assert.match(validateCustomHeaders("Content-Length: 5") ?? "", /not allowed/i);
assert.match(validateCustomHeaders("no colon here") ?? "", /Name: value/);
assert.match(validateCustomHeaders("Bad Name: x") ?? "", /not a valid header/i);
assert.equal(validateCustomHeaders("x-api-key: k\nAuthorization: Bearer k"), null);
assert.match(validateCustomHeaders(Array.from({ length: 30 }, (_, i) => `X-H${i}: v`).join("\n")) ?? "", /too many/i);

// UI: visible prefilled Bearer field + custom headers + OAuth kept, one card.
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(app, /Authorization: Bearer/, "prefilled Bearer header label in UI");
assert.match(app, /Paste your key only/, "key-only helper copy");
assert.match(app, /Custom headers/, "arbitrary headers field labelled plainly");
assert.match(app, /Sign in with OAuth/, "OAuth kept as quiet choice");
assert.ok(!/Extra settings \(optional, builders\)/.test(app), "vague extra-settings label gone");
assert.ok(!/Access code \(if needed\)/.test(app), "vague access-code label gone");

// Server: headers encrypted, preserved across account sync, clearable.
const account = readFileSync(new URL("../api/_account.ts", import.meta.url), "utf8");
assert.match(account, /existing\?\.headersEnc|prior\?\.headersEnc|headersEnc:.*existing/,
  "account sync preserves stored headersEnc when browser sends empty");
assert.match(account, /serverSide: Boolean\(c\.serverSide\)/,
  "serverSide survives account sync sanitize");
const connector = readFileSync(new URL("../api/connector.ts", import.meta.url), "utf8");
assert.match(connector, /clearHeaders|clearAuth/, "saved headers can be removed explicitly");
assert.match(connector, /validateCustomHeaders/, "server validates headers before storing");
assert.ok(!/console\.log/.test(connector), "connector handler never logs secrets");

// Index/log safety: tool index carries no header/token material.
const index = readFileSync(new URL("../src/tool-index.ts", import.meta.url), "utf8");
assert.ok(!/headers|Authorization|Bearer/.test(index.replace(/\/\/.*$/gm, "")),
  "tool index never carries headers");

// Remote-only law: localhost/private/http rejected plainly.
const { remoteMcpUrlError } = await import("../src/connectors.ts");
assert.match(remoteMcpUrlError("http://localhost:3000/mcp") ?? "", /Remote MCP servers only/);
assert.match(remoteMcpUrlError("https://127.0.0.1/mcp") ?? "", /Remote MCP servers only/);
assert.match(remoteMcpUrlError("https://192.168.1.5/mcp") ?? "", /Remote MCP servers only/);
assert.equal(remoteMcpUrlError("https://mcp.example.com/mcp"), null);

console.log("header-auth: all passed");
