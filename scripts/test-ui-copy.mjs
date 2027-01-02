// UI copy audit guards (2026-12-22 screenshot sweep): no literal
// quotes in JSX text, no duplicate sign-in, no stale provider/voice copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const settings = readFileSync(new URL("../src/components/SettingsView.tsx", import.meta.url), "utf8");
assert.doesNotMatch(app, /^\s*"Private · Free"\s*$/m);
assert.doesNotMatch(app, /^\s*"Computer workspace[^"]*"\s*$/m);
assert.equal((app.match(/>\s*Sign in with Cloudflare\s*</g) || []).length, 1, "one sign-in button label");
assert.doesNotMatch(app, /voice is ready/);
assert.doesNotMatch(app, /GitHub profile|GitHub avatar/);
assert.doesNotMatch(settings, /Shade-DS (light|dark) palette/);
assert.doesNotMatch(settings, /<h3 className="settings-card-title">Upsy<\/h3>/);
assert.match(app, /github\?\.user[\s\S]{0,200}Saved encrypted in your cloud/);
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
assert.match(css, /text-wrap:\s*balance/, "headings balance (optical hierarchy)");
assert.match(css, /text-wrap:\s*pretty/, "body copy pretty wrap (no orphans)");
assert.match(css, /@media \(pointer:\s*coarse\)/, "coarse-pointer targets (Fitts)");
assert.match(css, /touch-action:\s*manipulation/, "no tap delay (Doherty/feedback)");
const stateLayer = readFileSync(new URL("../src/components/core/sub-components/StateLayer.tsx", import.meta.url), "utf8");
// Hover StateLayer: shared motion.ts transition, ease-out grow /
// ease-in shrink, both exactly Shade-DS Time["3x"] = 300ms.
assert.match(stateLayer, /active \? stateLayerGrowTransition : stateLayerShrinkTransition/);
assert.doesNotMatch(stateLayer, /duration: 0\.3|stiffness:/);
// Gentle motion audit: no snappy 100/150ms app transitions.
for (const f of ["../src/styles.css", "../src/styles.settings.css"]) {
  const css = readFileSync(new URL(f, import.meta.url), "utf8");
  assert.doesNotMatch(css, /transition:[^;]*--shade-time-(1x|subtle-1)/, f);
}
const motion = readFileSync(new URL("../src/designTokens.js", import.meta.url), "utf8");
assert.match(motion, /departTransition = \{ duration: shadeTokens\.Time\.Subtle\[2\]/);
assert.match(motion, /accordionOpenTransition = \{ height: \{ duration: shadeTokens\.Time\["3x"\]/);
// Settings simplify 2026-12-22: cloud defaults on, toggle wall gone.
for (const gone of ["Always-on schedules\"","Use your AI key overnight","Automatic (when","label=\"Cloud sync\"","label=\"Auto-remember\""]) assert.ok(!app.includes(gone), gone+" removed");
assert.match(app,/label="Pause all schedules"/); assert.match(app,/label="Notifications"/);
assert.ok(!settings.includes('openDetail("appearance")') && !settings.includes('openDetail("activity")'),"list essential only");
// Bare-minimum everywhere (2026-12-22): sidebar matches Settings list —
// no Appearance (Theme lives in Account Preferences), no Activity page.
assert.doesNotMatch(app,/href="#\/settings\/(appearance|activity)"/,"sidebar bare-minimum");
assert.doesNotMatch(app,/<span className="rail-label">(Appearance|Activity)<\/span>/,"sidebar labels bare-minimum");
assert.doesNotMatch(settings,/\| "(appearance|activity)"/,"no appearance/activity detail ids");
const routeSrc=readFileSync(new URL("../src/route.ts",import.meta.url),"utf8");
assert.doesNotMatch(routeSrc,/SETTINGS_SECTIONS[^\]]*"(appearance|activity)"/,"routes bare-minimum");
for (const keep of ["Connectors","Memory","Schedules","AI key"]) assert.match(app,new RegExp(`<motion\\.span layout="position" className="rail-label">${keep}</motion\\.span>`),keep+" sidebar kept");
console.log("test-sidebar-bare: ok");
const mem=readFileSync(new URL("../src/memory.ts",import.meta.url),"utf8");
assert.match(mem,/cloudKeyVault: true/);
console.log("test-ui-copy: ok");
// 0 guest (Shifat 2026-12-22): sign-in gate before App mounts.
const main=readFileSync(new URL("../src/main.tsx",import.meta.url),"utf8");
assert.match(main,/AuthGate/,"auth gate mounts before app");
const gate=readFileSync(new URL("../src/components/AuthGate.tsx",import.meta.url),"utf8");
assert.match(gate,/\/api\/auth\/me/); assert.match(gate,/Sign in with Cloudflare/);
// Sign-in check deadline (audit 2027-01-02): hung /api/auth/me must
// fail honest to Try again, never trap the loader forever.
assert.match(gate,/fetchWithTimeout\("\/api\/auth\/me"/,"auth gate check has a deadline");
assert.doesNotMatch(gate,/(?<!WithTimeout\()fetch\("\/api\/auth\/me"/,"no unbounded auth check in gate");
assert.doesNotMatch(app,/(?<!WithTimeout\()fetch\("\/api\/auth\/me"/,"no unbounded auth check in app");
assert.match(gate,/if \(user && pageLoaded\) return <>\{children\}<\/>/,"signed-in + page loaded renders app, loader until then");
assert.doesNotMatch(gate,/guest|Continue as|demo/i);
// Button hierarchy (Shifat 2026-12-22): Primary one main, Secondary
// supporting, Tertiary quiet/text, Destructive danger. No outline drift.
assert.doesNotMatch(app, /variant="outline"/, "no outline actions");
assert.doesNotMatch(app, /"outline"\}/, "no outline toggle states");
assert.match(app, /variant="tertiary"[^>]*onClick=\{cancelPending\}>Cancel/);
assert.match(app, /variant="destructive"[\s\S]{0,400}Remove saved key/);
assert.match(app, /variant="destructive"[\s\S]{0,500}Forget everything/);
console.log("test-button-hierarchy: ok");
// Action order (Shifat 2026-12-22): Primary top/left first, then
// Secondary, Tertiary, Destructive last in every action group.
const before=(a,b,msg)=>assert.ok(app.indexOf(a)>-1&&app.indexOf(a)<app.indexOf(b),msg);
// Chat thread only: no second delete confirmation (Shifat 2026-12-30).
// Trash deletes immediately; Undo toast is the safety net. Account and
// forget-all Keep-before-destructive order below stays.
assert.doesNotMatch(app,/Delete this chat\?|onfirmDeleteChatId/,"no chat delete confirm row");
assert.match(app,/onClick=\{\(\) => deleteChat\(chat\.id\)\}/,"trash deletes chat directly");
assert.match(app,/actionLabel: "Undo"/,"chat delete Undo toast");
before('onClick={() => setConfirmForgetAll(false)}','Yes, forget all','forget Keep before destructive');
before('onClick={() => setConfirmDeleteAccount(false)}','Yes, delete','account Keep before destructive');
assert.match(app,/variant="primary"[\s\S]{0,900}LabelSlot active=\{keyBusy[\s\S]{0,500}variant="secondary"[\s\S]{0,500}Get free key/,'AI key Save primary first, Get secondary');
// Composer exception (Shifat 2026-12-25): primary pinned flush right, tertiary mic left in reserved slot, button never moves between states.
before('tone="muted" onClick={startTalking}','<MagneticGlowButton','composer tertiary mic left of pinned primary');
console.log("test-action-order: ok");
// Account preferences (Shifat 2026-12-22): Sound + Theme only, cloud
// saved via prefs; name prefilled from signed-in name, never empty.
assert.match(app,/label="Sound"/,"Sound preference");
assert.match(app,/aria-label="Theme"/,"Theme preference");
assert.doesNotMatch(app,/<HoverPillRows className="settings-row-list" role="group" aria-label="Preferences">\s*<\/HoverPillRows>/,"Preferences not empty");
assert.match(app,/deriveFirstName\(\{ name: github/,"name prefill from account");
console.log("test-account-preferences: ok");
assert.doesNotMatch(app,/Your name \(for Hello\)/,"name field removed");
assert.match(app,/lh3\.googleusercontent\.com/,"Google avatar allowed");
assert.match(app,/avatarInitials/,"avatar fallback");
console.log("test-avatar: ok");
// Logo lockup (Shifat exact): logo 1.5 : text 1, text box trimmed to
// cap-height top + baseline bottom, center-center alignment, scalable em.
// Inter cap = 0.7275em; visible star = 1.5 x cap = 1.091em; SVG path is
// inset 8% each side (visible = 0.84 x box), so box = 1.3em.
assert.match(css,/\.logo \{[^}]*font-size: var\(--shade-label-l-size\)/,"logo em base = Label.L");
assert.match(css,/\.brand-name \{[^}]*font-size: var\(--shade-title-m-size\)/,"logo text size = Title.M");
assert.match(css,/\.brand-name \{[^}]*line-height: var\(--shade-title-m-lh\)/,"logo text line-height = Title.M");
assert.match(css,/\.brand-name \{[^}]*font-weight: var\(--shade-title-m-weight\)/,"logo text weight = Title.M");
assert.match(css,/\.brand-name \{[^}]*letter-spacing: var\(--shade-label-l-ls\)/,"logo text letter-spacing = Label.L");
assert.match(css,/\.brand-star \{[^}]*width: 1\.3em/,"logo 1.5 vs text 1 (cap-trimmed)");
assert.match(css,/\.brand-name \{[^}]*text-box-trim: trim-both/,"text box trimmed");
assert.match(css,/\.brand-name \{[^}]*text-box-edge: cap alphabetic/,"cap top baseline bottom");
assert.match(css,/@supports \(text-box-trim: trim-both\)[\s\S]{0,200}\.brand-star \{ transform: none; \}/,"center-center when trimmed");
assert.match(app,/<motion\.span layout="position" className="brand-name">Starfall<\/motion\.span>/,"wordmark is Starfall only");
assert.doesNotMatch(app,/className="brand-name">Starfall Agent</,"Agent removed from wordmark");
assert.match(app,/<h1 className="sr-only">Starfall<\/h1>/,"accessible heading matches wordmark");
console.log("test-logo-alignment: ok");

// IA: Settings keeps SETTINGS_GROUPS headings; rail is one clean
// list with no group labels (Shifat 2026-12-29);
// account row inside the rail HoverPillRows (one shared StateLayer);
// no browser tap flash anywhere.
assert.equal((app.match(/rail-nav-label/g) || []).length, 0, "rail has no group labels — one clean list");
assert.equal((settings.match(/settings-group-heading">\{SETTINGS_GROUPS\[\d\]\.label\}/g) || []).length, 3, "settings group headings from shared taxonomy");
assert.ok(!settings.includes(">Preferences</h3>"), "Memory/Schedules are not Preferences");
assert.ok(app.indexOf('className="rail-bottom"') < app.indexOf("</HoverPillRows>", app.indexOf('className="rail-nav"')), "account inside rail StateLayer rows");
assert.match(css, /-webkit-tap-highlight-color:\s*transparent/, "no tap color");
console.log("test-ia-taxonomy: ok");

// Forget-all honesty (audit 2027-01-02): forgetEverything only writes
// local tombstones; sync to other devices is queued async and can fail
// (proved: PUT 500, server records still live while toast claimed
// synced devices forgotten). Claim only this device as done; synced
// devices forget when sync finishes.
assert.doesNotMatch(app, /Forgot everything on this device and your synced devices/, "no synced-done claim before sync lands");
assert.doesNotMatch(app, /Forgot everything across your devices/, "voice path makes no across-devices claim before sync lands");
assert.match(app, /Forgot everything on this device\. Your synced devices forget it when sync finishes\./, "forget-all claim is honest about pending sync");
console.log("test-forget-all-honesty: ok");
