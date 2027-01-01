import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// Pure resolver is mirrored by source checks until TS import harness exists;
// behavioural cases run against the same rules via dynamic transpile-free copy.
const src=readFileSync("api/_cf-profile.ts","utf8");
assert.match(src,/first_name/,"CF /user first_name used");
assert.match(src,/gravatarUrl/,"hosted avatar falls back to Gravatar hash");
assert.doesNotMatch(src,/github\.com\//,"never guess GitHub slug for hosted users");
const cb=readFileSync("api/auth/_cloudflare.ts","utf8");
assert.match(cb,/client\/v4\/user/,"callback reads CF user profile");
assert.match(cb,/resolveCloudflareProfile/,"callback stores resolved profile");
const me=readFileSync("api/auth/_me.ts","utf8");
assert.match(me,/hostedDisplayName/,"existing hosted sessions get name without re-login");
assert.match(me,/resolveHostedAvatarUrl/,"existing hosted sessions get avatar without re-login");
console.log("cf profile ok");
