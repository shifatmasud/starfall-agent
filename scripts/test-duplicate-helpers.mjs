// Duplicate-helper guard: SSRF + hash helpers live once, canonical.
import assert from "node:assert";
import { readFileSync } from "node:fs";
const { isPrivateHost } = await import("../api/_cloud.ts");
for (const h of ["localhost","x.local","metadata.google.internal","10.0.0.1","172.16.0.1","192.168.1.1","169.254.169.254","100.64.0.1","::1"])
  assert.equal(isPrivateHost(h), true, h);
for (const h of ["example.com","8.8.8.8","172.32.0.1","100.128.0.1"])
  assert.equal(isPrivateHost(h), false, h);
for (const f of ["api/mcp.ts","api/connector.ts"])
  assert.ok(!readFileSync(f,"utf8").includes("function isPrivateHost"), f+" redefines isPrivateHost");
assert.ok(!readFileSync("api/memory.ts","utf8").includes("function sha256Hex"), "api/memory redefines sha256Hex");
console.log("duplicate-helpers ok");
