// Pure route/label mock tests (modular DX refactor 2026-12-21).
import assert from "node:assert/strict";
import { parseRoute, routeHash, routesEqual } from "../src/route.ts";
import { plainServerStatus, plainScopeLabel, needsServerAuth } from "../src/labels.ts";
assert.deepEqual(parseRoute(""), { page: "main" });
assert.deepEqual(parseRoute("#/settings"), { page: "settings", section: null });
assert.deepEqual(parseRoute("#/settings/connectors"), { page: "settings", section: "connectors" });
assert.deepEqual(parseRoute("#/settings/hands"), { page: "settings", section: "connectors" });
assert.deepEqual(parseRoute("#/settings/nope"), { page: "main" });
// Removed clutter pages redirect calmly: Appearance -> Account (Theme
// preference), Activity -> Settings list. Never a dead/blank page.
assert.deepEqual(parseRoute("#/settings/appearance"), { page: "settings", section: "account" });
assert.deepEqual(parseRoute("#/settings/activity"), { page: "settings", section: null });
assert.equal(routeHash({ page: "main" }), "#/");
assert.equal(routeHash({ page: "settings", section: "upsy" }), "#/settings/upsy");
assert.equal(routesEqual(parseRoute("#/settings/upsy"), parseRoute("#/settings/upsy")), true);
assert.equal(routesEqual(parseRoute("#/"), parseRoute("#/settings")), false);
assert.equal(plainServerStatus({ paused: true, status: "connected" }), "Paused");
assert.equal(plainServerStatus({ paused: false, status: "connected" }), "Connected");
assert.equal(plainScopeLabel("delete"), "Delete");
assert.equal(needsServerAuth({ status: "unreachable", note: "401 unauthorized" }), true);
assert.equal(needsServerAuth({ status: "connected", note: "401" }), false);
console.log("route/label mock tests passed (14)");
