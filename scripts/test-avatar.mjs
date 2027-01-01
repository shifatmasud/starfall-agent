import assert from "node:assert";
const { resolveAvatarUrl, gravatarUrl, avatarLoginCandidates } = await import("../api/_avatar.ts");
// existing picture wins, no fetch
assert.equal(await resolveAvatarUrl({avatar:"https://lh3.googleusercontent.com/a/x",email:"a@b.c"}, async()=>{throw new Error("no fetch")}), "https://lh3.googleusercontent.com/a/x");
// GitHub public avatar by email local-part, redirect to avatars host
let calls=[];
const ghFetch=async(url,opts)=>{calls.push(url); return {status:302,headers:{get:(h)=>h==="location"?"https://avatars.githubusercontent.com/u/127550479?v=4":null}}};
assert.equal(await resolveAvatarUrl({avatar:"",email:"shifatmasud@gmail.com"}, ghFetch), "https://avatars.githubusercontent.com/u/127550479?v=4&s=256");
assert.match(calls[0],/github\.com\/shifatmasud\.png/);
// cached second call no fetch
assert.equal(await resolveAvatarUrl({avatar:"",email:"shifatmasud@gmail.com"}, async()=>{throw new Error("cached")}), "https://avatars.githubusercontent.com/u/127550479?v=4&s=256");
// Gravatar fallback when GitHub misses (d=404 probe)
const gravFetch=async(url)=> url.includes("github.com")?{status:404,headers:{get:()=>null}}:{status:200,headers:{get:()=>null}};
const g=await resolveAvatarUrl({avatar:"",email:"someone@example.com"}, gravFetch);
assert.match(g,/^https:\/\/www\.gravatar\.com\/avatar\/[a-f0-9]{64}\?s=256&d=404$/);
assert.equal(g, await gravatarUrl(" Someone@Example.com "));
// nothing found -> empty (initials fallback), bad email safe
assert.equal(await resolveAvatarUrl({avatar:"",email:"nope"}, gravFetch), "");
// Cloudflare email != GitHub login: name slug candidate finds full image
assert.deepEqual(avatarLoginCandidates({email:"shadexiix@gmail.com",name:"Shifat Masud"}),["shadexiix","shifatmasud","shifat-masud"]);
const slugFetch=async(url)=> url.includes("github.com/shifatmasud.png")
  ? {ok:true,status:200,url:"https://avatars.githubusercontent.com/u/127550479?v=4",headers:{get:()=>null},body:{cancel:async()=>{}}}
  : {ok:false,status:404,url,headers:{get:()=>null},json:async()=>({})};
assert.equal(await resolveAvatarUrl({avatar:"",email:"shadexiix@gmail.com",name:"Shifat Masud"}, slugFetch),
  "https://avatars.githubusercontent.com/u/127550479?v=4&s=256");
// explicit owner GitHub login wins first
assert.equal(avatarLoginCandidates({email:"x@y.z",githubLogin:"shifatmasud"})[0],"shifatmasud");
console.log("test-avatar-resolve: ok");
// Regression 2027-01-01: hosted identicon stored in owner session must
// not shadow owner's real GitHub avatar.
assert.equal(await resolveAvatarUrl({avatar:"https://www.gravatar.com/avatar/abc?s=256&d=identicon",email:"owner2@example.com",name:"Shifat Masud",githubLogin:"shifatmasud"}, slugFetch),
  "https://avatars.githubusercontent.com/u/127550479?v=4&s=256");
console.log("test-avatar-owner-identicon: ok");
