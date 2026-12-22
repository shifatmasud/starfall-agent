import assert from "node:assert";
const { resolveAvatarUrl, gravatarUrl } = await import("../api/_avatar.ts");
// existing picture wins, no fetch
assert.equal(await resolveAvatarUrl({avatar:"https://lh3.googleusercontent.com/a/x",email:"a@b.c"}, async()=>{throw new Error("no fetch")}), "https://lh3.googleusercontent.com/a/x");
// GitHub public avatar by email local-part, redirect to avatars host
let calls=[];
const ghFetch=async(url,opts)=>{calls.push(url); return {status:302,headers:{get:(h)=>h==="location"?"https://avatars.githubusercontent.com/u/127550479?v=4":null}}};
assert.equal(await resolveAvatarUrl({avatar:"",email:"shifatmasud@gmail.com"}, ghFetch), "https://avatars.githubusercontent.com/u/127550479?v=4&s=128");
assert.match(calls[0],/github\.com\/shifatmasud\.png/);
// cached second call no fetch
assert.equal(await resolveAvatarUrl({avatar:"",email:"shifatmasud@gmail.com"}, async()=>{throw new Error("cached")}), "https://avatars.githubusercontent.com/u/127550479?v=4&s=128");
// Gravatar fallback when GitHub misses (d=404 probe)
const gravFetch=async(url)=> url.includes("github.com")?{status:404,headers:{get:()=>null}}:{status:200,headers:{get:()=>null}};
const g=await resolveAvatarUrl({avatar:"",email:"someone@example.com"}, gravFetch);
assert.match(g,/^https:\/\/www\.gravatar\.com\/avatar\/[a-f0-9]{64}\?s=128&d=404$/);
assert.equal(g, await gravatarUrl(" Someone@Example.com "));
// nothing found -> empty (initials fallback), bad email safe
assert.equal(await resolveAvatarUrl({avatar:"",email:"nope"}, gravFetch), "");
console.log("test-avatar-resolve: ok");
