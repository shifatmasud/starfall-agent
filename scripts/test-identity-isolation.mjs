import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const app=readFileSync("src/App.tsx","utf8");
assert.match(app,/identityMatches\(cachedGreeting\?\.login, github\?\.user\?\.login\)/,"greeting cache must match signed-in account");
assert.doesNotMatch(app,/github\.com\/\$\{l\}\.png/,"no avatar guess from email local-part");
assert.doesNotMatch(app,/github\.com\/\$\{slug\}\.png/,"no avatar guess from name slug");
assert.match(app,/setCloudAvatar\(prefs\.avatarUrl\)/,"empty cloud avatar must clear local owner avatar");
console.log("identity isolation ok");
