// Layout morph suite (Shifat 2026-12-29, corrected 2026-12-30):
// layout changes morph, no jumpcuts, via native Framer Motion
// propagation — layout="position" on parents/siblings/items by
// default (plain size layout scale-distorts text/icons), size
// layout ONLY at Accordion, inputs, and where size genuinely
// matters (allowlist check below), layoutId shared elements,
// AnimatePresence mount/unmount, LayoutGroup nested groups. Children
// morph with parents and ancestors morph when a child changes.
// Zero fade/opacity animation; no hand-rolled FLIP.
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const primitives = read("src/components/primitives.tsx");
const settingsView = read("src/components/SettingsView.tsx");
const hoverRows = read("src/components/core/HoverPillRows.tsx");
const accordion = read("src/components/core/Accordion.tsx");
const button = read("src/components/core/Button.tsx");
const segmented = read("src/components/core/SegmentedTab.tsx");
const select = read("src/components/core/Select.tsx");
const toast = read("src/components/ToastStack.tsx");
const styles = read("src/styles.css");
const motion = read("src/designTokens.js");

let n = 0;
const check = (name, fn) => { fn(); n++; console.log(`ok ${n} - ${name}`); };

check("shared morph primitives exist and are height-in-flow, zero fade", () => {
  for (const name of ["MorphPresence", "MorphSwap", "useMorphItemProps", "AccordionBody"]) {
    assert.match(primitives, new RegExp(`export function ${name}`), `${name} missing`);
  }
  assert.match(primitives, /mode="popLayout"/, "list items must popLayout so siblings glide");
  assert.match(primitives, /mode="wait"/, "swaps must collapse then expand, no overlap");
  assert.match(primitives, /height: "auto"/, "panels morph height in flow");
  assert.ok(!/(initial|animate|exit)=\{\{[^}]*\bopacity\s*:/.test(primitives), "zero fade: primitives must not animate opacity");
});

check("no hand-rolled FLIP remains; native propagation only", () => {
  assert.ok(!app.includes("animateLayout"), "hand-rolled animateLayout FLIP returned");
  assert.ok(!app.includes("flushSync"), "flushSync FLIP scaffolding returned");
  assert.match(app, /<LayoutGroup id="starfall">/, "root LayoutGroup missing");
  assert.match(settingsView, /<LayoutGroup id="settings">/, "nested settings LayoutGroup missing");
  assert.ok(!motion.includes("layoutTransition"), "stale layoutTransition token must not return (animation cleanup 2026-12-30)");
});

check("accordion expand morphs ancestors/siblings (nested propagation)", () => {
  assert.match(accordion, /<motion\.div layout data-hover-row data-hover-card style=\{containerStyle\}>/, "accordion container must carry layout + full-area card hover");
  assert.match(primitives, /<motion\.div layout=\{!reduced\} data-morph-page=\{pageKey\} style=\{\{ marginBottom: -gap, \.\.\.fillStyle \}\}>/, "accordion body outer must carry layout (static gap margin, height-only morph)");
  assert.match(app, /<AccordionBody open=\{isExpanded\}/, "connector accordion body kept");
  assert.match(app, /<AccordionBody open=\{moreConnectorsOpen\} id="custom-connectors-body" collapseGap=/, "custom connectors gap-compensated");
});

check("rail: search, chat list, install, account morph", () => {
  assert.match(app, /<MorphPresence open=\{chatSearchOpen\} id="rail-chat-search">/, "search open must height-morph, list shifts smoothly");
  assert.match(app, /<motion\.div \{\.\.\.morph\} key=\{chat\.id\} role="listitem" data-chat-row=\{chat\.id\}>/, "chat rows must be morph items");
  assert.doesNotMatch(app, /Delete this chat\?|onfirmDeleteChatId/, "chat delete: no second confirmation (Shifat 2026-12-30)");
  assert.match(app, /<motion\.a \{\.\.\.morph\}/, "install nav row must morph in/out");
  assert.match(app, /layoutId="rail-active-bg"/, "rail active pill shared-element morph kept");
});

check("thread/composer: messages, streaming, confirm, attachments, mic morph", () => {
  assert.match(app, /<motion\.div \{\.\.\.morph\} key=\{m\.id\} className=\{`msg \$\{m\.role\}`\}>/, "messages must be morph items");
  assert.match(app, /key="user-stream"/, "streaming user bubble morph missing");
  assert.match(app, /key="agent-stream"/, "streaming agent bubble morph missing");
  assert.match(app, /<MorphPresence open=\{Boolean\(pending\)\} className="confirm-bar"/, "confirm bar must height-morph");
  // Attach strip stays mounted with popLayout chips: its MorphPresence
  // exit never unmounted the last chip (ghost chip, 2026-12-30 audit);
  // composer layout-glides as strip height changes instead.
  assert.match(app, /<motion\.div layout="position" className="attach-strip"/, "attach strip must position-morph, always mounted");
  assert.match(app, /<motion\.span key="mic" \{\.\.\.morph\}/, "secondary mic must morph in reserved slot");
  assert.match(styles, /\.composer textarea \{[^}]*transition: height var\(--shade-time-3x\) var\(--ease-out-back-soft\)/s,
    "composer textarea height must morph with Shade tokens");
  assert.ok(!styles.includes("@keyframes chip-enter"), "CSS chip-enter keyframes fight Framer layout transform");
});

check("page switches instant jump cut, no page morphs (Shifat 2026-12-30)", () => {
  // No page-transition layout morph (Shifat 2026-12-30): page shells
  // are plain elements; component morphs inside pages stay.
  for (const shell of [/className=\{`app /, /className="topbar"/, /className=\{`main-stage /, /className=\{`stage-canvas /, /className=\{`thread-area /, /className="thread"/, /className="composer-wrap"/]) {
    const tag = app.match(new RegExp(`<[^>]*${shell.source}[^>]*>`))?.[0] ?? "";
    assert.ok(tag && !tag.startsWith("<motion.") && !/\blayout\b/.test(tag),
      `page shell ${shell} must be plain, no layout morph: ${tag}`);
  }
  assert.ok(!/<motion\.div key=\{detail\} layout className="settings-detail-stack"/.test(settingsView),
    "settings detail page shell must not layout-morph");
  assert.match(app, /<div key="settings" className="page-stage">/, "settings page stage instant");
  assert.doesNotMatch(styles, /::view-transition/, "no view-transition page morph");
  assert.match(app, /<HomeGreeting key="greeting"/, "greeting swap morph missing");
  // Page-swap double-page fix (2026-12-29): exactly one page mounted.
  // popLayout/sync keep both pages fully opaque passing through each
  // other under zero fade; PageSwap is a plain instant jump cut.
  assert.match(primitives, /export function PageSwap/, "PageSwap primitive missing");
  assert.match(app, /<PageSwap fill activeKey=\{isSettings \? "settings" : "main"\}>/, "main<->settings must use PageSwap");
  assert.match(app, /<PageSwap activeKey=\{hasThread \? "thread" : "greeting"\}>/, "greeting<->thread must use PageSwap");
  // No fill here (2027-01-02 audit): flex:1 stage shrank under long pages
  // and swallowed the scroll-end toast reserve; content-sized stage instead.
  assert.match(settingsView, /<PageSwap activeKey=\{detail \?\? "list"\}>/, "settings list<->detail must use PageSwap");
  assert.doesNotMatch(settingsView, /<PageSwap fill activeKey=\{detail/, "settings PageSwap fill returns (toast reserve swallowed)");
  assert.ok(!/mode="popLayout">\s*\{!isSettings/.test(app), "page swap must not popLayout (double opaque pages)");
  assert.ok(!/mode="sync"/.test(app + settingsView + primitives), "page swap must not sync (double opaque pages)");
  assert.doesNotMatch(settingsView, /settings-icon-|settings-label-/, "no shared-element page morph into header");
  assert.ok(!settingsView.includes("SwapText"), "settings page title must swap instantly, no slide transition");
});

check("settings lists/panels/swaps morph at every section", () => {
  for (const [name, re] of [
    ["connector rows", /\{primaryServers\.map\(renderConnectorItem\)\}/],
    ["builder rows", /\{builderServers\.map\(renderConnectorItem\)\}/],
    ["memory records", /visibleRecords\(memory\.records\)\.map/],
    ["schedule rows", /memory\.schedules\.filter\(\(x\) => !x\.deleted\)\.map/],
    ["cloud queue", /<MorphPresence open=\{cloudQueue\.length > 0\}/],
    ["cloud history", /<MorphPresence open=\{cloudHistory\.length > 0\}/],
    ["mcp keys", /\{mcpKeys\.map/],
    ["key swap", /activeKey=\{keyReady \? "ready" : "paste"\}/],
    ["chatgpt swap", /activeKey=\{chatgpt\?\.connected \? "connected" : "connect"\}/],
    ["account swap", /activeKey=\{github\?\.user \? "user"/],
    ["install swap", /activeKey=\{!installed && installEvent \? "install"/],
    ["upsy swap", /activeKey=\{upsyStatus === "connected" \? "connected"/],
  ]) assert.match(app + settingsView, re, `${name} morph missing`);
  assert.ok((app.match(/AnimatePresence initial=\{false\} mode="popLayout"/g) ?? []).length >= 10,
    "lists must use popLayout presence so siblings glide");
});

check("shared components morph size/position (button, tabs, select, rows, toast)", () => {
  assert.match(button, /layout\n/, "Button must layout-morph unconditionally (zero overrides)");
  assert.match(segmented, /<motion\.div layout role="group"/, "SegmentedTab container must morph");
  assert.match(segmented, /layoutId=\{pillLayoutId\}/, "segmented pill shared morph kept (per-instance namespaced)");
  assert.match(select, /<motion\.div layout ref=\{containerRef\}/, "Select container must morph");
  assert.match(hoverRows, /layout: "position"/, "HoverPillRows container must position-morph (rows glide, no scale)");
  assert.match(toast, /<motion\.div layout="position" className=\{`toast-stack/, "toast stack must position-morph");
});

check("zero fade: no opacity animation in morph surfaces", () => {
  for (const [name, src] of [["App", app], ["SettingsView", settingsView], ["primitives", primitives]]) {
    assert.ok(!/(initial|animate|exit)=\{\{[^}]*\bopacity\s*:/.test(src), `${name} animates opacity (zero fade)`);
  }
});

check("panel scrim: instant uniform dim, no animation, never opacity fade", () => {
  // Superseded 2026-12-30 23:10: scaleX wipe looked off (band beside
  // drawer, bright exposed page, feather sweep). See check 18.
  const scrim = styles.slice(styles.indexOf(".panel-scrim {"), styles.indexOf("/* Drawer"));
  assert.match(scrim, /background: var\(--shade-scrim\);/, "scrim dim must stay the Shade token, uniform");
  assert.ok(!/opacity|transition|transform|gradient/.test(scrim), "scrim must not animate (zero fade, no wipe)");
});

check("full width equal gaps: no width pin on page wrapper, no scrollbar-gutter reserve", () => {
  const swap = primitives.slice(primitives.indexOf("export function PageSwap"));
  assert.ok(!/width:\s*"100%"/.test(swap), "PageSwap width:100% breaks settings bleed compensation (right gap)");
  assert.ok(!/scrollbar-gutter:\s*stable/.test(styles), "scrollbar-gutter reserve steals right-edge width (unequal gaps)");
});

check("closed panels unmount: HeightMorph signals safeToRemove on close token", () => {
  // 2026-12-30 audit: height collapsed to 0 but presence removal
  // never arrived — search/confirm/paste ghosts stayed focusable
  // at +4000ms and mode="wait" swaps never mounted the next panel.
  assert.match(primitives, /const \[isPresent, safeToRemove\] = usePresence\(\);/,
    "HeightMorph must take safeToRemove from usePresence");
  assert.match(primitives, /if \(isPresent\) return;\s*const t = setTimeout\(safeToRemove, reduced \? 0 : shadeTokens\.Time\.Subtle\[2\]\);/,
    "removal must land on the Subtle[2] close token, instant when reduced");
});

check("size layout ONLY at Accordion, inputs, size-matters (Shifat 2026-12-30)", () => {
  // Plain `layout` / layout="size" / layout={true} animates size via
  // transform scaleX/scaleY and distorts text/icons/borders (composer
  // measured scaleY 1.256, +25.6% stretch, while typing 2026-12-30).
  // Default everywhere is layout="position". Exceptions, named:
  const allow = new Map([
    ["src/components/core/Accordion.tsx", "Accordion: card height size morph, header/body children layout=position"],
    ["src/components/core/Input.tsx", "input: field wrapper size morph"],
    ["src/components/core/TextArea.tsx", "input: textarea size morph"],
    ["src/components/core/Select.tsx", "input: select container/options size morph, label layout=position"],
    ["src/components/core/Toggle.tsx", "input: switch track/thumb size morph"],
    ["src/components/core/Button.tsx", "size matters: pill width morph on label change, content layout=position"],
    ["src/components/core/SegmentedTab.tsx", "size matters: segmented track/tab/pill size morph, label layout=position"],
  ]);
  const bare = /<motion\.[A-Za-z]+[^>]*?(?<![-\w])layout(?=\s+(?:className|key|data-|role|ref|style|initial|layoutId|aria-)|\s*\/?>)|^\s+layout\s*$|layout="size"|layout=\{!\w+\}|layout:\s*(?:true|!\w+)/gm;
  const walk = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".tsx") ? [`${dir}/${e.name}`] : []);
  for (const file of walk("src")) {
    const src = read(file);
    const hits = [...src.matchAll(bare)];
    if (allow.has(file)) continue;
    if (file === "src/components/primitives.tsx") {
      // HeightMorph is the Accordion body primitive: exactly one size
      // layout, on the outer height-clip wrapper only.
      assert.equal(hits.length, 1, `primitives size layout must be HeightMorph only, found ${hits.length}`);
      assert.match(src, /<motion\.div layout=\{!reduced\} data-morph-page=/, "HeightMorph outer is the one Accordion size exception");
      continue;
    }
    assert.equal(hits.length, 0,
      `${file} has plain/size layout (scale distortion) — use layout="position" or allowlist with a named size reason`);
  }
});

check("NO page transition: no ease/spring on page swap (Shifat 2026-12-30 22:33)", () => {
  // PageSwap is plain: no motion/AnimatePresence/transition/spring/ease.
  const swap = primitives.slice(primitives.indexOf("export function PageSwap"), primitives.indexOf("// Nested connector disclosure"));
  assert.ok(!/motion\.|AnimatePresence|transition|spring|ease|initial=|animate=|exit=/.test(swap),
    "PageSwap must be a plain instant jump cut, no ease/spring");
  assert.ok(!(app + settingsView + primitives).includes("MorphPageSwap"), "MorphPageSwap name must not return");
  // Page content switches instant; rail tab pill glides in parallel
  // (Shifat 2027-01-01: do not wait tab anim, content immediate).
  const pills = app.match(/layoutId="rail-active-bg"[^>]*>/g) ?? [];
  assert.ok(pills.length >= 5 && pills.every((t) => t.includes("transition={Spring.Segmented}")),
    "rail-active-bg must glide with Spring.Segmented in parallel with instant content");
  // During the swap frame: MotionConfig duration 0 + CSS transition none,
  // so drawer/scrim/layout glides cannot ride the page change. In-page
  // component motion (StateLayer/accordion/input) is untouched after.
  assert.match(app, /<MotionConfig reducedMotion="user" transition=\{pageJump \? \{ duration: 0 \} : undefined\}>/,
    "pageJump must zero Framer transitions for the swap frame");
  assert.match(app, /is-page-jump/, "shell must carry is-page-jump during page swap");
  assert.match(styles, /\.shell\.is-page-jump \*:not\(\.rail, \.rail \*, \.panel-scrim\)[\s\S]*?transition: none !important;/,
    "is-page-jump kills page CSS transitions but never rail/drawer tab motion");
  assert.doesNotMatch(styles, /::view-transition/, "no view-transition page animation");
  // Greeting page carries no enter/exit page morph props.
  const greeting = read("src/components/HomeGreeting.tsx");
  assert.ok(!/exit=|animate=/.test(greeting), "HomeGreeting must not page-morph enter/exit");
});

check("no stale/unnecessary animations (Shifat 2026-12-30 22:45)", () => {
  // Whole-pill scale springs duplicated StateLayer (hover) + RippleLayer
  // (press) and distorted label/icon: whileTap is banned everywhere,
  // whileHover may only paint the Select trigger border, never scale.
  const files = [];
  const walk = (d) => { for (const e of readdirSync(new URL(`../${d}`, import.meta.url), { withFileTypes: true })) {
    if (e.isDirectory()) walk(`${d}/${e.name}`); else if (/\.tsx$/.test(e.name)) files.push(`${d}/${e.name}`); } };
  walk("src");
  for (const f of files) {
    // core/Button is shared with the composer Talk button: hard-excluded
    // from this cleanup (Shifat 2026-12-30 22:49, do not touch chat
    // prompt input or its animations), so its scale spring stays.
    if (f === "src/components/core/Button.tsx") continue;
    const src = read(f);
    assert.ok(!src.includes("whileTap"), `${f}: whileTap scale spring is unnecessary (StateLayer+Ripple carry press)`);
    assert.ok(!/whileHover=\{\{[^}]*scale/.test(src), `${f}: whileHover scale lift is unnecessary (StateLayer carries hover)`);
  }
  // Every CSS @keyframes must be referenced by an animation: declaration,
  // and every animation: name must have its keyframes (no dead/stale pair).
  const settingsCss = read("src/styles.settings.css");
  const css = styles + settingsCss;
  const defined = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]);
  const used = [...css.matchAll(/animation:\s*([\w-]+)/g)].map((m) => m[1]).filter((x) => x !== "none");
  for (const name of defined) assert.ok(used.includes(name), `@keyframes ${name} is dead (never animated)`);
  for (const name of used) assert.ok(defined.includes(name), `animation ${name} has no @keyframes`);
  // Stale motion tokens/vars removed in the cleanup must not return.
  for (const dead of ["layoutTransition", "--layout-chip-enter-y", "--motion-chip-enter-scale"])
    assert.ok(!(motion + styles + settingsCss).includes(dead), `stale motion token ${dead} returned`);
});

check("no unnecessary sidebar/settings states (Shifat 2026-12-30 22:49)", () => {
  // Setter-only useState (value never read) in sidebar/settings scope:
  // removed otherDevice/otherApps/automatic/keyMsg/syncBusy/cloud24Busy.
  // Allowlist = out-of-scope voice/engine counters, untouched this slice.
  const allow = new Set(["setLiveAuth", "setUsageTokens", "setCycles"]);
  for (const [name, src] of [["App", app], ["SettingsView", settingsView]]) {
    for (const m of src.matchAll(/const \[\s*,\s*(\w+)\] = useState/g))
      assert.ok(allow.has(m[1]), `${name}: setter-only state ${m[1]} is unnecessary (value never read)`);
  }
  assert.ok(!app.includes("setRailSection"), "railSection must stay derived from route, not state");
  assert.ok(!/const \[connectStarted\] = useState/.test(app), "connectStarted is a constant, not state");
});

check("no text animations in sidebar/settings (Shifat 2026-12-30 22:53)", () => {
  // Sidebar + settings subtrees are wrapped in <InstantText>: every
  // SwapText label/status swap inside renders instant plain text
  // (zero transform/clip slide), SuccessLayer label appears with no
  // clip reveal, segmented/select label color swaps instantly.
  // Composer/chat prompt is never wrapped — its text animation and
  // Talk/Send swap stay untouched.
  const swapText = read("src/components/core/SwapText.tsx");
  const success = read("src/components/core/sub-components/SuccessLayer.tsx");
  assert.match(swapText, /export function InstantText/, "InstantText provider missing");
  assert.match(swapText, /data-instant-text="true"/, "instant plain-text render missing");
  assert.equal((app.match(/<InstantText>/g) ?? []).length, 2,
    "exactly sidebar + settings wrapped in InstantText");
  const aside = app.slice(app.indexOf('aria-label="Sidebar"'), app.indexOf("</aside>"));
  assert.ok(aside.includes("<InstantText>"), "sidebar must be inside InstantText");
  const settings = app.slice(app.indexOf('<div key="settings"'));
  assert.ok(settings.includes("<InstantText>"), "settings must be inside InstantText");
  const main = app.slice(app.indexOf('<div key="main"'), app.indexOf('<div key="settings"'));
  assert.ok(!main.includes("InstantText"), "composer/chat must NOT be wrapped (untouched)");
  assert.match(success, /useInstantText/, "SuccessLayer must honor InstantText");
  assert.match(success, /instantText \? \{ duration: 0 \}/, "success label reveal must be instant in sidebar/settings");
  assert.ok(!segmented.includes("transition: `color"), "segmented label color must swap instantly, no text color animation");
  assert.ok(!/animate=\{\{ color:/.test(select), "select option text color must swap instantly");
  assert.ok(!settingsView.includes("SwapText"), "settings title stays instant plain text");
});

check("sidebar scrim instant uniform, drawer no overshoot (Shifat 2026-12-30 23:10)", () => {
  // Old scaleX wipe could never match the drawer (408px layer vs
  // 295px rail, same ease): visible dim band 26->92->65px, up to
  // 267px exposed page bright, feather sweeping on close. Zero fade
  // forbids opacity ramp, so scrim is instant uniform dim, no
  // animation at all; drawer ease-out, no back overshoot past edge.
  const scrim = styles.match(/\.panel-scrim \{[^}]*\}/)?.[0] ?? "";
  assert.match(scrim, /inset: 0;/, "scrim must cover viewport uniformly");
  assert.match(scrim, /background: var\(--shade-scrim\);/, "scrim uniform token dim");
  assert.ok(!/transition|transform|gradient|scaleX|will-change/.test(scrim),
    `scrim must not animate (wipe/gradient/transform): ${scrim}`);
  const scrimOpen = styles.match(/\.panel-scrim\.is-open \{[^}]*\}/)?.[0] ?? "";
  assert.ok(!/transition|transform/.test(scrimOpen), "open scrim must not animate");
  const rail = styles.match(/\.rail \{[^}]*\}/)?.[0] ?? "";
  const railOpen = styles.match(/\.rail\.is-open \{[^}]*\}/)?.[0] ?? "";
  assert.match(rail, /var\(--ease-out\)/, "drawer close plain ease-out");
  assert.match(railOpen, /var\(--ease-out\)/, "drawer open plain ease-out");
  assert.ok(!/ease-(in|out)-back/.test((rail + railOpen).replace(/\/\*[\s\S]*?\*\//g, "")),
    "drawer must not back-overshoot past its edge / move right on close");
});

check("scrollbar right-edged, content column unchanged (Shifat 2026-12-30 23:13)", () => {
  // Settings scroller widened by full page gutter (was Space M,
  // scrollbar 12px inside 360px viewport); thread scroller bleeds
  // full gutter (was Space L, 8px inside). Rail list already spans
  // rail edge to edge via Space S bleed. Content padding = gutter,
  // so column edges stay put; only scrollbar/clip move to edge.
  const settings = styles.match(/\.settings-page \{[^}]*\}/)?.[0] ?? "";
  assert.match(settings, /width: calc\(100% \+ 2 \* var\(--page-gutter\)\);/,
    "settings scroller must span to viewport edge");
  assert.match(settings, /padding-inline: var\(--page-gutter\);/,
    "settings content column must keep gutter padding");
  const thread = styles.match(/\.thread-area\.has-thread \{[^}]*\}/)?.[0] ?? "";
  assert.match(thread, /margin-inline: calc\(-1 \* var\(--page-gutter\)\);/,
    "thread scroller must bleed to viewport edge");
  assert.match(thread, /padding-inline: var\(--page-gutter\);/,
    "thread content must keep gutter padding");
  const railList = styles.match(/\.rail-chat-list \{[^}]*\}/)?.[0] ?? "";
  assert.match(railList, /margin-inline: calc\(-1 \* var\(--shade-space-s\)\);/,
    "rail list scrollbar stays at rail right edge");
});

check("scroll thumb smaller cozy, sidebar/settings only (Shifat 2026-12-30 23:31)", () => {
  // Painted pill 3px (Space.XS - Space.2XS/2) inside the unchanged
  // Space.XS right-edge thumb box, Space.2XS end breathing room,
  // round caps, Space.7XL min-height floor; hover/drag paint grows
  // to full width. Scoped to settings + rail list: composer/thread
  // thumbs keep the global full-paint rule.
  const cozy = styles.match(/\.settings-page::-webkit-scrollbar-thumb,\s*\.rail-chat-list::-webkit-scrollbar-thumb \{[^}]*\}/)?.[0] ?? "";
  assert.match(cozy, /--cozy-thumb-w: calc\(var\(--shade-space-xs\) - var\(--shade-space-2xs\) \/ 2\);/,
    "cozy thumb paint must be 1px narrower than the Space.XS box");
  assert.match(cozy, /min-height: var\(--shade-space-7xl\);/,
    "cozy thumb needs the Space.7XL min-height floor, never a tiny nub");
  assert.match(cozy, /radial-gradient\(circle/, "cozy thumb caps must be round");
  assert.match(cozy, /right 0 top var\(--shade-space-2xs\)/,
    "cozy thumb keeps Space.2XS end breathing room, right edge gap 0");
  const hover = styles.match(/\.settings-page::-webkit-scrollbar-thumb:hover,[\s\S]*?background-position: right 0 top 0;\s*\}/)?.[0] ?? "";
  assert.match(hover, /background-size: 100% 100%;/,
    "hover/drag thumb paint must grow back to full width");
  assert.ok(!/\.thread-area[^{]*::-webkit-scrollbar-thumb|\.composer[^{]*::-webkit-scrollbar-thumb|textarea[^{]*::-webkit-scrollbar-thumb/.test(styles),
    "composer/thread thumb must stay untouched by the cozy rule");
});

console.log(`morph-layout: ${n} checks passed`);
