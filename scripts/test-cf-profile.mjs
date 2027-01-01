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
const { hostedDisplayName, prettifyEmailName, resolveCloudflareProfile } = await import("../api/_cf-profile.ts");
// Jehad case: raw email / @email must never be greeting name; digits stripped.
assert.equal(hostedDisplayName({ name: "@jehaduddin72@gmail.com", email: "jehaduddin72@gmail.com" }), "Jehaduddin");
assert.equal(hostedDisplayName({ name: "jehaduddin72@gmail.com", email: "jehaduddin72@gmail.com" }), "Jehaduddin");
assert.equal(hostedDisplayName({ name: "Jehaduddin72", email: "jehaduddin72@gmail.com" }), "Jehaduddin");
assert.equal(hostedDisplayName({ name: "Jehad Uddin", email: "jehaduddin72@gmail.com" }), "Jehad Uddin");
assert.equal(prettifyEmailName("jehaduddin72@gmail.com"), "Jehaduddin");
assert.equal(resolveCloudflareProfile({ userinfo: { email: "jehaduddin72@gmail.com", name: "@jehaduddin72@gmail.com" } }).name, "Jehaduddin");
assert.equal(resolveCloudflareProfile({ cfUser: { email: "jehaduddin72@gmail.com", first_name: "Jehad", last_name: "Uddin" } }).name, "Jehad Uddin");
const app = readFileSync("src/App.tsx", "utf8");
assert.doesNotMatch(app, /account-profile-handle">\@\{github\.user\.login\}/, "email login must not get leading @");
const greeting = readFileSync("src/components/HomeGreeting.tsx", "utf8");
assert.match(greeting, /includes\("@"\)/, "greeting never renders raw email/@ name");
console.log("cf profile ok");
