import assert from "node:assert/strict";
import { parseMcpHttpResponse } from "../api/_mcp-call.ts";
assert.throws(() => parseMcpHttpResponse(401, "not json", 2), /needs a key/);
assert.throws(() => parseMcpHttpResponse(403, '{"id":2}', 2), /needs a key/);
const sse = 'data: {"id":1,"result":{"x":1}}\n\ndata: {"id":2,"result":{"x":2}}\n';
assert.equal(parseMcpHttpResponse(200, sse, 2).result.x, 2);
assert.equal(parseMcpHttpResponse(200, '{"id":2,"result":3}', 2).result, 3);
assert.throws(() => parseMcpHttpResponse(500, "boom", 2), /500/);
console.log("test-mcp-parse ok");
