import assert from "node:assert";
import { readFileSync } from "node:fs";
// Regression STARFALL-1: b64 spread overflowed stack on >~200KB account saves.
for (const f of ["api/_cloud.ts", "src/memory.ts"]) {
  const src = readFileSync(new URL("../" + f, import.meta.url), "utf8");
  assert(!src.includes("btoa(String.fromCharCode(...bytes))"), f + " still spreads whole bytes");
  assert(src.includes("bytes.subarray(i, i + 8192)"), f + " missing chunked b64");
}
const b64 = (bytes) => { let bin=""; for(let i=0;i<bytes.length;i+=8192) bin+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(bin); };
for (const n of [0, 3, 100000, 200000, 500000]) {
  const bytes = new Uint8Array(n).map((_, i) => i % 251);
  const back = Uint8Array.from(atob(b64(bytes)), c => c.charCodeAt(0));
  assert.deepEqual(back, bytes, "roundtrip " + n);
}
console.log("b64 chunked ok");
