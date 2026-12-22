import assert from "node:assert/strict";
import { mergeCloudPrefs, sanitizeCloudPrefs } from "../src/cloud-prefs.ts";
import { sanitizeAccountInput, defaultAccount } from "../api/_account.ts";

const local = sanitizeCloudPrefs({ preferredName:"Shifat", themeMode:"dark", voice:"Nika", thinking:"LOW", sounds:false, updatedAt:200 });
assert.equal(local.themeMode,"dark");
assert.equal(sanitizeCloudPrefs({themeMode:"evil",thinking:"HUGE",voice:"x".repeat(99)}).themeMode,"system");
assert.equal(mergeCloudPrefs(local,{...local,themeMode:"light",updatedAt:100}).themeMode,"dark");
assert.equal(mergeCloudPrefs(local,{...local,themeMode:"light",updatedAt:300}).themeMode,"light");
const saved = sanitizeAccountInput({settings:{prefs:local}}, defaultAccount(1));
assert.deepEqual(saved.settings.prefs, local);
console.log("cloud prefs ok");
