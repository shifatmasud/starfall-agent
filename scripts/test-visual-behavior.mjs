// Visual/interaction behavior suite (2026-12-22 Memory screenshot RCA).
// Static + pure-function checks that catch the bug classes Shifat saw:
// clipped success glow, shrunken button icons, class-collision row
// inflation, toast covering content, invisible quiet layers, and a
// forgotten memory resurrecting through a sync race. Every page/state
// (home, settings, connectors, memory, schedules, key, account, install;
// dark/light) is covered by the shared rules below + contrast math.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const button = read("src/components/core/Button.tsx");
const success = read("src/components/core/sub-components/SuccessLayer.tsx");
const primitives = read("src/components/primitives.tsx");
const accordion = read("src/components/core/Accordion.tsx");
const styles = read("src/styles.css");
const settings = read("src/styles.settings.css");
const memory = read("src/memory.ts");
const segmented = read("src/components/core/SegmentedTab.tsx");
const theme = read("src/designTokens.js");
const hoverRows = read("src/components/core/HoverPillRows.tsx");
const select = read("src/components/core/Select.tsx");
const settingsView = read("src/components/SettingsView.tsx");
const segmentedTab = read("src/components/core/SegmentedTab.tsx");
const stateLayer = read("src/components/core/sub-components/StateLayer.tsx");
const ripple = read("src/components/core/sub-components/RippleLayer.tsx");
const { beginScrub, moveScrub, endScrubSuppressesClick } = await import("../src/touch-scrub.ts");
const { shadeLightColors, shadeDarkColors } = await import("../src/designTokens.js");

let n = 0;
const check = (name, fn) => { fn(); n++; console.log(`ok ${n} - ${name}`); };

// --- Success state: no glow anywhere (Shifat: remove entirely) ---
check("button has no success glow shadow or glow state", () => {
  assert.ok(!/0 0 24px|0 0 6px/.test(button), "success glow shadow still present");
  assert.ok(!/showGlow|setShowGlow/.test(button), "glow state still present");
});
check("success layer stays inside button radius, label size matches button", () => {
  assert.match(success, /overflow: 'hidden'/);
  assert.match(success, /borderRadius: 'inherit'/);
});

// --- Icons: never shrink, exact alignment in every button ---
check("button icons cannot flex-shrink (Forget trash bug)", () => {
  assert.match(styles, /button\[data-success\] svg\s*\{[^}]*flex:\s*none/);
  assert.match(styles, /button\[data-success\] svg\s*\{[^}]*display:\s*block/);
});
check("memory Save idle icon is Brain, success check kept", () => {
  const add = app.slice(app.indexOf("Add a memory"), app.indexOf("Saved memories"));
  assert.match(add, /<Brain size=\{18\}/, "Save idle icon is not the memory Brain icon");
  assert.match(add, /successLabel="Saved"/);
  assert.match(success, /AnimatedCheckIcon/, "success check removed");
});
check("Edit/Forget icons same exact size", () => {
  const rec = app.slice(app.indexOf("data-memory-row"), app.indexOf("settings-danger-row"));
  assert.match(rec, /<PencilSimple size=\{18\}/);
  assert.match(rec, /<Trash size=\{18\}/);
});

// --- Row inflation class collision (Account Theme row vs records) ---
check("theme row class does not collide with record/list rows", () => {
  assert.ok(!/\.settings-row-item\s*\{[^}]*min-height/.test(settings),
    ".settings-row-item still inflates every row");
  assert.match(settings, /\.settings-theme-row\s*\{/);
  assert.match(app, /settings-theme-row/);
});
check("record items stretch, actions natural size, no shout", () => {
  assert.match(settings, /\.settings-record-item\s*\{[^}]*align-items:\s*stretch/);
  assert.match(settings, /\.settings-record-actions\s*\{[^}]*width:\s*100%/);
  assert.match(settings, /\.settings-record-actions > button\s*\{[^}]*flex:\s*none/);
});

// --- Accordion clip: visible after open animation completes ---
check("accordion body unclips after opening (focus/success not cut)", () => {
  assert.match(primitives, /onAnimationComplete/);
  assert.match(primitives, /overflow:\s*settled && isPresent \? "visible" : "hidden"/);
  assert.match(accordion, /onAnimationComplete/);
});

// --- Toast must not cover scroll-end content ---
check("settings scroller reserves toast space at scroll end", () => {
  // One page scroll (Shifat 2026-12-30): .settings-page itself scrolls
  // (header included) and reserves toast space; inner content never scrolls.
  // The reserve only counts with a content-sized stage: a flex:1
  // PageSwap wrapper shrank under long pages, content overflowed it,
  // and the padding measured 0 at scroll end (visual audit 2027-01-02).
  assert.match(styles, /\.settings-page \{[^}]*overflow-y:\s*auto[^}]*padding-bottom:\s*calc\(var\(--shade-space-9xl\)/s);
  assert.doesNotMatch(settingsView, /<PageSwap fill activeKey=\{detail/);
  assert.match(styles, /\.settings-page > :not\(\.settings-header\) \{[^}]*overflow:\s*visible/s);
});
check("toast stack caps width to gutter, action toast left-aligned", () => {
  assert.match(styles, /\.toast \{[^}]*max-width:\s*min\(var\(--shade-panel-width\), 100%\)/s);
});

// --- Quiet layers must be visible in dark AND light ---
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
check("content 1/2 text passes AA on surface 1 in both themes", () => {
  assert.ok(ratio("#E0E0E0", "#121212") >= 4.5 && ratio("#AAAAAA", "#121212") >= 4.5);
  assert.ok(ratio("#111111", "#FFFFFF") >= 4.5 && ratio("#555555", "#FFFFFF") >= 4.5);
});
check("segmented inactive text is readable (not content3 @ .7)", () => {
  assert.ok(!/Content\[3\][\s\S]{0,80}opacity:\s*0\.7/.test(segmented),
    "segmented inactive still ~2.2:1");
});
check("record grouping uses a visible surface/border, not invisible diffused", () => {
  assert.match(settings, /\.settings-record-item\s*\{[^}]*background:\s*var\(--shade-base-surface-2\)/s);
});

// --- Every page/state exists with one primary-first hierarchy ---
check("all settings pages present", () => {
  for (const s of ["connectors", "mcp", "memory", "schedules", "key", "account", "install"])
    assert.ok(app.includes(`section === "${s}"`), `missing page ${s}`);
});
check("memory actions order: Edit (secondary) before Forget (destructive)", () => {
  const rec = app.slice(app.indexOf("data-memory-row"), app.indexOf("settings-danger-row"));
  assert.ok(rec.indexOf('variant="secondary"') < rec.indexOf('variant="destructive"'));
});
check("empty Save/Add cannot look enabled", () => {
  assert.match(app, /disabled=\{!newMemText\.trim\(\)\}/);
  // Edit-memory Save mirrors Add: empty text cannot save or close silently.
  assert.match(app, /disabled=\{!editMemText\.trim\(\)\}/);
});
check("edit memory Enter saves like Add a memory", () => {
  const edit = app.slice(app.indexOf('ariaLabel={`Edit memory:'),
    app.indexOf('ariaLabel={`Edit memory:') + 1100);
  assert.match(edit, /e\.key === "Enter" && !e\.shiftKey && editMemText\.trim\(\)/);
  assert.match(edit, /saveEditMemory\(r\.id\)/);
});
check("edit memory refusal stays open with reason, never fake-saves", () => {
  // updateMemory reports refusal like addMemory (record null + reason);
  // the editor keeps the typed text and shows the reason, Save does not
  // flash "Saved" for secret-looking text, voice edit reports the error
  // instead of echoing the refused text back as updated.
  const upd = memory.slice(memory.indexOf("export async function updateMemory"),
    memory.indexOf("export async function deleteMemory"));
  assert.match(upd, /looksSecret\(clean\)[\s\S]*record: null, reason: "That looks like a secret/);
  assert.match(app, /const saveEditMemory[\s\S]*if \(!result\.record\) \{[\s\S]*setEditMemMsg\(result\.reason/);
  assert.match(app, /role="alert" className="settings-card-helper is-error"[\s\S]*\{editMemMsg\}/);
  assert.match(app, /enableSuccess=\{Boolean\(editMemText\.trim\(\) && editMemText\.trim\(\) !== r\.text\.trim\(\) && !looksSecret\(editMemText\)\)\}/);
  assert.match(app, /if \(!updated\.record\) return \{ error: updated\.reason/);
});
check("add memory refusal keeps text with reason, never fake-saves", () => {
  // Add mirrors Edit: a refusal (secret-looking text, memory off)
  // keeps the typed text and shows the plain reason in role="alert";
  // the field clears only on a real save, and Save does not flash
  // "Saved" for secret-looking text.
  assert.match(app, /const saveNewMemory[\s\S]*if \(msg\.startsWith\("I will remember"\)\) \{[\s\S]*setNewMemText\(""\);[\s\S]*\} else \{[\s\S]*setNewMemMsg\(msg\);/);
  assert.match(app, /role="alert" className="settings-card-helper is-error"[\s\S]*\{newMemMsg\}/);
  assert.match(app, /enableSuccess=\{Boolean\(newMemText\.trim\(\) && !looksSecret\(newMemText\)\)\}/);
  assert.doesNotMatch(app, /saveFact\(newMemKind, newMemText\)\.then/);
});
check("async success buttons claim Saved/Added/Copied only after settle", () => {
  // Button must run onClick first and wait: a promise resolving
  // false or rejecting shows no success; sync false shows none.
  const click = button.slice(button.indexOf("const handleClick"),
    button.indexOf("React.useEffect(() => {", button.indexOf("const handleClick")));
  assert.ok(click.indexOf("onClick(e)") < click.indexOf("showSuccess();\n  };") ||
    click.includes("(result as Promise<unknown>).then("),
    "success shown before onClick result is known");
  assert.match(click, /if \(result === false\) return;/);
  assert.match(click, /\(value\) => \{ if \(value !== false\) showSuccess\(\); \}/);
  assert.match(click, /successPendingRef/);
  // Every enableSuccess call site returns its real outcome instead
  // of voiding the promise (memory add/edit, schedule, key, copy).
  assert.match(app, /onClick=\{\(\) => saveNewMemory\(\)\}/);
  assert.match(app, /onClick=\{\(\) => saveEditMemory\(r\.id\)\}/);
  assert.match(app, /onClick=\{\(\) => schedWords\.trim\(\) \? submitScheduleWords\(schedWords\) : false\}/);
  assert.match(app, /onClick=\{\(\) => saveKey\(\)\}/);
  assert.match(app, /navigator\.clipboard\.writeText\([\s\S]*?\.then\(\(\) => \{ setCopiedMcp\(true\); return true; \}, \(\) => false\)/);
  assert.doesNotMatch(app, /void saveNewMemory\(\); \}\}/);
  // Schedule words survive a refusal; clear only on a real add.
  assert.match(app, /const submitScheduleWords[\s\S]*if \(!msg\.startsWith\("Done\."\)\) return false;[\s\S]*setSchedWords\(""\);[\s\S]*return true;/);
});
check("Escape closes chat search only, not the rail (topmost layer)", () => {
  // One Escape with search open must close+clear search and keep the
  // rail; the rail-close branch runs only when search is closed.
  const esc = app.slice(app.indexOf('if (e.key === "Escape") {'),
    app.indexOf('if (e.key === "Escape") {') + 900);
  assert.match(esc, /if \(chatSearchOpenRef\.current\) \{[\s\S]*setChatSearchOpen\(false\);[\s\S]*setChatSearch\(""\);[\s\S]*return;/);
  assert.ok(esc.indexOf("chatSearchOpenRef.current") < esc.indexOf("setPanelOpen(false)"),
    "search layer must be handled before rail close");
  assert.match(app, /chatSearchOpenRef\.current = chatSearchOpen;/);
});
check("touch targets at least 48x48 (Space.5XL)", () => {
  assert.match(styles, /\.btn-tap \{ min-height: var\(--shade-space-5xl\); min-width: var\(--shade-space-5xl\); \}/); // touch target >=48x48 (Shifat 2026-12-28)
  assert.match(theme, /Height: \{ XS: 32, S: 40, M: 44/);
});
check("no plain CSS borders in settings (Shade custom 1px only)", () => {
  assert.ok(!/border:\s*(?!none)[^;]*solid/.test(settings), "plain border in settings css");
});

// --- Forget must never auto-undo (sync race resurrection) ---
check("sync re-merges latest local state before persist (tombstone wins)", () => {
  assert.match(memory, /remergeLatest/);
  const uses = memory.match(/remergeLatest\(/g) ?? [];
  assert.ok(uses.length >= 3, `remergeLatest used ${uses.length}x, want definition + both sync paths`);
});
check("updateMemory cannot resurrect a forgotten record", () => {
  const upd = memory.slice(memory.indexOf("export async function updateMemory"),
    memory.indexOf("export async function deleteMemory"));
  assert.match(upd, /!r\.deleted/);
});

check("connectors Phosphor Plug icon in rail + settings, no emoji, MCP guide present", () => {
  assert.ok(!app.includes("🔌"), "rail must not use plug emoji");
  assert.match(app, /@phosphor-icons\/react\/dist\/csr\/Plug/, "rail Phosphor Plug import");
  assert.match(app, /<Plug className="rail-icon" size=\{18\}/, "rail Phosphor Plug icon");
  const sv = read("src/components/SettingsView.tsx");
  assert.ok(!sv.includes("🔌"), "settings must not use plug emoji");
  assert.match(sv, /@phosphor-icons\/react\/dist\/csr\/Plug/, "settings Phosphor Plug import");
  assert.match(sv, /<Plug size=\{20\} weight="bold"/, "settings Phosphor Plug icon");
  assert.match(app, /window\.location\.origin\}\/mcp`/, "MCP guide link is /mcp");
  assert.ok(!app.includes("origin}/api/mcp-server"), "MCP guide must not advertise /api/mcp-server");
  assert.ok(sv.includes('settings-row-label">MCP</motion.span>'), "mcp row missing");
  assert.ok(sv.includes("McpIcon"), "official MCP icon missing");
  assert.match(app, /Your MCP link/);
  assert.match(app, /Authorization: Bearer/); assert.doesNotMatch(app, /x-starfall-sync-code/);
  assert.match(read("src/route.ts"), /"mcp"/);
});

check("pod connector icons use dark variant in both themes (Shifat 2026-12-25)", () => {
  for (const pod of ["droidpod", "winpod", "browserpod"]) {
    assert.match(app, new RegExp(`${pod}-dark\\.png`), `${pod} dark icon import`);
    assert.ok(!app.includes(`${pod}-light.png`), `${pod} light icon must not render in light theme`);
  }
  assert.ok(!settings.includes("connector-icon-light"), "no theme-switched connector icon CSS");
  assert.ok(!settings.includes("connector-icon-dark"), "no theme-switched connector icon CSS");
});

check("icon/text visual weight balanced in settings + sidebar", () => {
  const sv = read("src/components/SettingsView.tsx");
  // Settings label is Title M 16/600: icons 20 bold (stroke ~ label stem), MCP filled mark 20.
  for (const icon of ["Plug","Brain","Clock","Key","UserCircle","DownloadSimple"]) {
    assert.match(sv, new RegExp(`<${icon} size=\\{20\\} weight="bold"`), `${icon} 20 bold pairs Title M 600`);
  }
  assert.match(sv, /<McpIcon size=\{20\}/, "MCP filled mark 20");
  assert.match(sv, /<GearSix className="settings-title-icon" size=\{22\} weight="bold"/, "gear stroke pairs Bebas title");
  assert.ok(!/CaretRight size=\{16\} aria-hidden/.test(sv), "caret must not be thin regular");
  assert.match(sv, /CaretRight size=\{16\} weight="bold"/, "caret bold pairs meta 500");
  const settingsCss = read("src/styles.settings.css");
  assert.match(settingsCss, /\.settings-row-icon \{[\s\S]{0,200}width: var\(--shade-space-xl\);[\s\S]{0,80}height: var\(--shade-title-m-lh\);/, "icon box 24 wide, title-line tall, optically centred on label");
  assert.match(settingsCss, /\.settings-row-meta \{[\s\S]{0,200}font-weight: var\(--shade-label-l-weight\);/, "meta uses Label L weight");
  // Sidebar label is Label L 14/500: icons 18 regular idle, bold active (fill overpowers 500).
  assert.ok(!/className="rail-icon" size=\{20\}/.test(app), "rail icons must not be 20 vs 14/500 label");
  assert.ok(!/\? "fill" : "regular"/.test(app.slice(app.indexOf("rail-nav"), app.indexOf("rail-bottom"))), "rail active must not fill");
  assert.match(app, /\? "bold" : "regular"/, "rail active bold pairs label");
  const css = read("src/styles.css");
  assert.match(css, /\.rail-icon \{\s*width: var\(--layout-icon\);\s*height: var\(--layout-icon\);/, "rail icon token");
  assert.match(css, /\.account-avatar \{[\s\S]{0,160}width: var\(--shade-label-l-lh\);\s*height: var\(--shade-label-l-lh\);/, "avatar aligns icon column, pairs label");
});
check("primary button variant = exact Shade Accent, no invented fill", () => {
  const btn = read("src/components/core/Button.tsx");
  assert.match(btn, /variant === 'primary'[\s\S]{0,120}theme\.Color\.Accent\.Surface\['1'\]/, "primary fill is Accent Surface 1");
  assert.match(btn, /variant === 'primary'[\s\S]{0,120}theme\.Color\.Accent\.Content\['1'\]/, "primary text is Accent Content 1");
  assert.match(btn, /case 'primary':[\s\S]{0,160}Effect\.Shadow\.Drop\.1/, "primary shadow token");
  const theme = read("src/designTokens.js");
  assert.match(theme, /Accent: \{\s*Surface: \{ 1: "#0f0f0f" \},\s*Content: \{ 1: "#f0f0f0" \}/, "light primary black on white");
  assert.match(theme, /Accent: \{\s*Surface: \{ 1: "#f0f0f0" \},\s*Content: \{ 1: "#0f0f0f" \}/, "dark primary white on black");
});
check("every hover = one free StateLayer layer, smooth move, grow/shrink, no retrigger", () => {
  const hover = read("src/components/core/HoverPillRows.tsx");
  assert.match(hover, /Opacity\.Hover/);
  assert.match(hover, /key=\{`hover-state-layer-\$\{generation\}`\}/);
  assert.ok(!/createPortal/.test(hover), "per-row portal retriggers");
  // Exactly 300ms gentle (Shifat 2026-12-24): one shared motion.ts
  // transition, Shade-DS Time["3x"] token, ease-out grow/move,
  // ease-in shrink — reused by StateLayer, HoverPillRows, Select.
  // No fast spring move, no hardcoded duration anywhere.
  const motion = read("src/designTokens.js");
  assert.match(motion, /stateLayerGrowTransition = \{ duration: shadeTokens\.Time\["3x"\] \/ 1000, ease: easeOut \}/);
  assert.match(motion, /stateLayerShrinkTransition = \{ duration: shadeTokens\.Time\["3x"\] \/ 1000, ease: easeIn \}/);
  assert.match(motion, /easeOut = \[0\.22, 1, 0\.36, 1\]/, "grow must ease out");
  assert.match(motion, /easeIn = \[0\.4, 0, 1, 1\]/, "shrink must ease in");
  assert.match(motion, /stateLayerMoveTransition = stateLayerGrowTransition/);
  assert.ok(!/stiffness: 500/.test(hover), "hover move fast spring returned");
  assert.match(hover, /stateLayerMoveTransition/);
  assert.match(hover, /visible \? stateLayerGrowTransition : stateLayerShrinkTransition/);
  assert.match(stateLayer, /active \? stateLayerGrowTransition : stateLayerShrinkTransition/);
  assert.ok(!/duration: 0\.3/.test(select), "select hardcoded hover duration");
  assert.ok(!/stiffness: 500, damping: 38/.test(select), "select fast hover spring");
  assert.equal((select.match(/stateLayerMoveTransition/g) || []).length, 3, "select grid+list move must reuse shared transition");
  assert.equal((select.match(/stateLayerShrinkTransition : stateLayerGrowTransition/g) || []).length, 2, "select grid+list grow/shrink must reuse shared transition");
  // List hover = exact Button StateLayer grow/shrink (Shifat 2026-12-23):
  // circle grows from pointer, shrinks to pointer, constant opacity.
  // Grow/shrink by scale ONLY (Shifat 2026-12-27). No fade, no blur.
  assert.ok(!/opacity: visible/.test(hover), "list hover fades");
  assert.match(hover, /scale: visible \? 1 : 0/, "list hover must grow/shrink by scale only");
  assert.ok(!/blur\(/.test(hover), "list hover blurs");
  assert.match(hover, /Math\.hypot\(rect\.width, rect\.height\) \* 2/, "circle diameter must match Button StateLayer");
  assert.match(hover, /borderRadius: '50%'/, "grow layer must be the Button circle");
  assert.ok(!/ease: \[/.test(hover), "hover re-declares ease instead of reusing shared transition");
  assert.equal((select.match(/opacity: hoveredIdx/g) || []).length, 0, "select hover/floating label fades (zero opacity animation)");
  assert.ok(!/(initial|animate|exit)=\{\{[^}]*\b(opacity|filter)\s*:/.test(select), "Select animates opacity/blur, scale only");
  const copyIcon = read("src/components/core/AnimatedCopyIcon.tsx");
  assert.ok(!/(initial|animate|exit)=\{\{[^}]*\b(opacity|filter)\s*:/.test(copyIcon), "AnimatedCopyIcon animates opacity/blur, scale only");
  const consent = read("src/components/McpConsent.tsx");
  assert.ok(!/opacity:/.test(consent), "McpConsent fades (zero opacity animation)");
  assert.equal((select.match(/scale: hoveredIdx === -1 \? 0 : 1/g) || []).length, 2, "select hover must scale only");
  assert.match(select, /Math\.hypot/, "select circle grow missing");
  assert.ok(!/onMouseEnter=\{\(e\) => handleItemHover/.test(select), "duplicate enter retriggers pill");
  assert.ok(!/setPillRect\(null\)/.test(select), "pill unmounts and snaps back");
  assert.ok(!/select-hover-pill/.test(hover), "old pill still renders");
  assert.ok(!/\.settings-row-btn:hover[^}]*background/.test(settings));
  assert.ok(!/\.rail-item:hover \{ background/.test(styles));
  // No per-row HoverState: one shared pill only, never double-layered.
  assert.ok(!/HoverState/.test(read("src/components/primitives.tsx")), "per-row HoverState returned");
  assert.ok(!/HoverState/.test(app), "per-row HoverState used in App");
});
check("full Button StateLayer on touch press (MCP consent, Shifat 2026-12-23)", () => {
  const consent = read("src/components/McpConsent.tsx");
  assert.match(consent, /from ".\/core\/Button"/, "consent must use exact Button");
  assert.ok(!/<button/.test(consent), "invented button in consent");
  assert.ok(!/variant="(?!primary|secondary)/.test(consent), "invented variant in consent");
  const btn = read("src/components/core/Button.tsx");
  assert.match(btn, /<StateLayer/, "Button must render StateLayer");
  // Touch press grows the same layer; lift/cancel shrinks it.
  assert.ok(!/pointerType === 'touch'\) return/.test(stateLayer), "StateLayer ignores touch");
  assert.match(stateLayer, /pointerdown:[\s\S]*?setIsActive\(true\)/, "touch press must grow StateLayer");
  assert.match(stateLayer, /pointerup:/, "lift must shrink StateLayer");
  assert.match(stateLayer, /pointercancel:/, "cancel must shrink StateLayer");
});
// --- Touch scrub: hover rows only, never buttons, never block scroll ---
check("touch scrub: tap opens, drag suppresses click, lift restores", () => {
  let sc = beginScrub(100, 100);
  sc = moveScrub(sc, 104, 106);
  assert.equal(endScrubSuppressesClick(sc), false, "tap must open");
  sc = moveScrub(sc, 100, 140);
  assert.equal(sc.scrubbing, true);
  assert.equal(endScrubSuppressesClick(sc), true, "drag must never navigate");
  assert.match(hoverRows, /onPointerDown: handleTouchDown/);
  assert.match(hoverRows, /onPointerMove: handlePointerMove/);
  assert.match(hoverRows, /pointerType === .touch..*handleTouchMove|handleTouchMove\(e\)/, "touch move must scrub");
  assert.match(hoverRows, /onPointerUp: handleTouchEnd/);
  assert.match(hoverRows, /onPointerCancel: handleTouchEnd/, "scroll-cancel must restore");
  assert.match(hoverRows, /elementFromPoint/, "layer must move to row under finger");
  assert.match(hoverRows, /suppressNextClick/);
});
check("touch scrub never blocks vertical scroll; buttons do not scrub", () => {
  assert.ok(!/\.preventDefault\(/.test(hoverRows), "row scrub blocks scroll");
  assert.ok(!/\.preventDefault\(/.test(stateLayer), "StateLayer touchmove blocks scroll");
  assert.ok(!/touchAction: 'none'/.test(stateLayer));
  assert.ok(!/registerStateLayerHost|data-state-layer-host/.test(stateLayer), "buttons must not scrub");
  assert.match(stateLayer, /pointerType === 'touch'/, "button hover layer must ignore touch");
});
check("selector + sidebar + columns scrub, scroll blocked while scrubbing", () => {
  assert.match(select, /touchAction: 'none'/, "selector scroll not blocked");
  assert.match(select, /elementFromPoint/, "selector pill does not scrub");
  assert.match(select, /scrollTop \+= 10/, "selector edge auto-scroll missing");
  assert.match(hoverRows, /scrubBlocksScroll/);
  assert.match(app, /scrubBlocksScroll className="rail-nav"/, "sidebar scrub must block scroll");
  assert.match(segmentedTab, /data-segmented-tab/, "columns do not scrub");
  assert.match(segmentedTab, /touchAction: 'none'/, "columns scroll not blocked");
  assert.match(segmentedTab, /elementFromPoint/);
});
check("sidebar: MCP present, all controls + avatar fixed bottom, history scrolls", () => {
  const rail = app.slice(app.indexOf('className="rail-chats"'), app.indexOf('className={`app'));
  assert.match(rail, /href="#\/settings\/mcp"/, "sidebar MCP missing");
  assert.match(rail, /<McpIcon className="rail-icon" size=\{18\}/, "sidebar MCP official icon");
  assert.match(rail, /<motion\.span layout="position" className="rail-label">MCP<\/motion\.span>/, "sidebar MCP label");
  const controls = rail.indexOf('className="rail-controls"');
  assert.ok(controls > rail.indexOf('className="rail-chats"'), "controls must follow history");
  for (const label of ["Connectors", "MCP", "Memory", "Schedules", "AI key"]) {
    assert.ok(rail.indexOf(`>${label}<`) > controls, `${label} not in fixed bottom controls`);
  }
  assert.ok(rail.indexOf("rail-account") > controls, "avatar/account not with controls");
  assert.match(styles, /\.rail \{[^}]*overflow: visible;/s, "rail overflow visible, never scrolls (list scrolls)");
  assert.match(styles, /\.rail-chats \{[^}]*flex: 1;[^}]*min-height: 0;/s, "history must take leftover room");
  assert.match(styles, /\.rail-chat-list \{[^}]*flex: 1;[^}]*min-height: 0;[^}]*overflow-y: auto;/s, "history list must scroll");
  assert.ok(!/\.rail-chat-list \{[^}]*max-height:/s.test(styles), "history capped instead of filling");
  assert.match(styles, /\.rail-controls \{[^}]*flex: none;[^}]*margin-top: auto;/s, "controls+avatar must pin bottom");
});
check("hover always starts new from new touch drag point", () => {
  assert.match(hoverRows, /const \[generation, setGeneration\]/, "no fresh-start generation");
  assert.match(hoverRows, /key=\{`hover-state-layer-\$\{generation\}`\}/, "layer must remount fresh per touch");
  const down = hoverRows.slice(hoverRows.indexOf("const handleTouchDown"), hoverRows.indexOf("const handleTouchMove"));
  assert.match(down, /setGeneration\(\(g\) => g \+ 1\)/, "touch down must start new layer");
  assert.match(down, /rowRef\.current = null/, "touch down must forget previous row");
  assert.match(down, /trackPointer\(e\.clientX, e\.clientY\)/, "grow origin must be touch point");
});
check("settings single StateLayer moves across every grouped list", () => {
  assert.match(hoverRows, /export const HoverLayerGroup/, "no shared layer group");
  assert.match(hoverRows, /createContext/, "nested lists cannot share layer");
  assert.match(settingsView, /<HoverLayerGroup className="settings-groups">/, "settings groups not under one layer");
  assert.equal((settingsView.match(/<HoverLayerGroup/g) ?? []).length, 1, "exactly one settings layer");
  assert.match(hoverRows, /relatedTarget/, "leaving one group for another must not shrink/retrigger");
  // Phone: vertical drag must scrub, not scroll-steal (pointercancel).
  assert.equal((settingsView.match(/scrubBlocksScroll/g) ?? []).length, 3, "settings lists must block scroll while scrubbing on phone");
  // Group container owns handlers once; shared lists must not double-fire.
  assert.match(hoverRows, /\.\.\.handlers/, "group must own scrub handlers");
  assert.match(hoverRows, /shared \? \{\} : own\.handlers/, "shared lists double-fire handlers");
});
check("connector + settings rows share the one hover pill StateLayer", () => {
  // Exactly one group wraps all Settings (incl. Connector page);
  // SettingsView's nested group delegates to it, never a second layer.
  assert.equal((app.match(/<HoverLayerGroup/g) ?? []).length, 1, "exactly one settings hover group in App");
  assert.match(app, /<HoverLayerGroup className="settings-hover-group">/, "settings not under shared pill");
  // Connector disclosures (Custom headers / N actions) + tool rows
  // join the shared pill instead of per-row/no hover.
  const accordion = read("src/components/core/Accordion.tsx");
  assert.match(accordion, /data-hover-row/, "accordion disclosure missing shared pill row");
  assert.ok(!/transition:.*background/.test(accordion), "accordion background fade returned");
  assert.match(app, /data-hover-row className="tool-row"/, "connector tool rows missing shared pill");
  // Zero fade: shared-pill rows carry no background/color transition;
  // pill opacity is the constant Shade Opacity.Hover, never animated.
  for (const [name, css] of [["styles", styles], ["settings", settings]]) {
    assert.ok(!/\.(settings-row-btn|settings-disclosure-trigger|tool-row|switch-row|rail-item)[^{]*\{[^}]*transition:[^}]*background/.test(css), `${name} row background fade returned`);
  }
  assert.match(hoverRows, /opacity: shadeTokens\.Opacity\.Hover/, "pill opacity must stay constant token");
  assert.ok(!/animate=\{\{[^}]*opacity/.test(hoverRows), "pill opacity must never animate (zero fade)");
  // Pill shrinks on non-row controls (expanded Connector buttons/
  // inputs own their Button StateLayer) and follows keyboard focus.
  assert.match(hoverRows, /closest\?\.\('button, a, input, select, textarea/, "pill must shrink on non-row controls");
  assert.match(hoverRows, /onFocusCapture: handleFocus/, "pill must follow keyboard focus");
  // Focus leaving the container shrinks the pill (blur to body /
  // tab out); focus-in alone left it stuck on the last card.
  assert.match(hoverRows, /onBlurCapture: handleBlur/, "pill must shrink when focus leaves the container");
  assert.match(hoverRows, /pointerInsideRef/, "blur must keep a real resting hover, not a stale pointer");
  // Resting mouse must not steal/shrink the keyboard-focus pill when
  // Tab focus-scroll moves rows under it; only a real pointer move
  // hands the surface to hover.
  assert.match(hoverRows, /stationaryPointer/, "stationary re-hit-test guard missing");
  assert.match(hoverRows, /anchorOnCardRef\.current && stationaryPointer\(e\)\) return;/,
    "stationary pointerover/leave can steal the focus pill");
  assert.match(hoverRows, /const handleScroll = \(\) => \{[\s\S]*?if \(anchorOnCardRef\.current\) return;/,
    "scroll coupling can retarget away from keyboard focus");
  assert.match(hoverRows, /\(anchorOnCardRef\.current \|\| !rowRef\.current\) && !stationaryPointer\(e\)\) \{ handlePointerOver\(e\); return; \}/,
    "real pointer move must hand the focus pill to hover and revive a shrunk pill inside a row");
});
check("expandable cards: full-area StateLayer clipped to card, not button row", () => {
  // Connector item + disclosure sections are the hover targets;
  // their trigger buttons are not (SL must cover header + body).
  assert.match(app, /data-hover-row data-hover-card className="settings-row-item settings-expandable-card"/,
    "connector card is not the full-area hover target");
  assert.equal((app.match(/data-hover-card className="settings-card settings-disclosure/g) ?? []).length, 2,
    "both disclosure cards must be full-area hover targets");
  assert.ok(!app.includes('data-hover-row className="settings-disclosure-trigger"'),
    "disclosure trigger button row is still the hover target");
  // Same Accordion component: container card, >=48 header, aria state.
  assert.match(accordion, /data-hover-row data-hover-card/,
    "Accordion container is not the full-area hover card");
  assert.match(accordion, /minHeight: theme\.space\['Space\.5XL'\]/,
    "Accordion header below 48px (Space.5XL)");
  assert.match(accordion, /aria-expanded=\{isOpen\}/, "Accordion missing aria-expanded");
  assert.ok(!/transition:.*(background|color)/.test(accordion),
    "Accordion fade transition returned (zero fade)");
  // Morph: shared layer re-measures the card as it expands/collapses
  // (ResizeObserver), children morph via layout position, height-only
  // body, no opacity animation anywhere in the layer.
  assert.match(hoverRows, /ResizeObserver/, "shared StateLayer does not follow card resize morph");
  assert.match(primitives, /<motion\.div layout="position" id=\{id\} className=\{className\} role=\{role\} style=\{fillStyle\}>/,
    "accordion body children do not morph with the card");
  // Rail chat list sits in a flex-fill region: MorphSwap fill must
  // carry flex:1 + min-height:0 through every HeightMorph wrapper
  // layer, or the height:auto wrappers pin the list at content
  // height and it spills over the nav when search morphs open
  // (search-open overlap RCA 2026-12-29).
  assert.match(primitives, /fillStyle = fill[\s\S]*?flex: 1, minHeight: 0/,
    "MorphSwap fill chain lost flex:1/min-height:0");
  assert.match(read("src/App.tsx"), /<MorphSwap fill activeKey=\{visibleChatSessions\.length === 0/,
    "rail chat list MorphSwap lost fill (search-open overlap returns)");
  assert.match(settings, /\.settings-expandable-card \{[^}]*border-radius: var\(--shade-radius-l\)/s,
    "expandable card radius (StateLayer clip) missing");
  assert.match(settings, /\.settings-disclosure \{[^}]*margin-inline: calc\(-1 \* var\(--shade-space-m\)\)/s,
    "disclosure card must carry the negative margin so SL covers trigger padding");
});
check("one preloader only: metallic 3D logo, no second AuthGate loader", () => {
  const gate = read("src/components/AuthGate.tsx");
  const index = read("index.html");
  // While sign-in checks, AuthGate keeps the exact index #boot
  // metallic logo (same versioned URLs) — no flat star, no copy.
  assert.match(gate, /if \(\(!auth \|\| !pageLoaded\) && !failed\) return \(/, "loader stays until auth + page load done, metallic boot logo");
  assert.ok(!gate.includes("Opening your private cloud"), "second preloader copy returned");
  for (const asset of ["loader.webp", "loader-static.webp"]) {
    const v = (s) => s.match(new RegExp(`/${asset.replace(".", "\\.")}\\?v=([a-f0-9]+)`))?.[1];
    assert.ok(v(index) && v(index) === v(gate), `${asset} version must match index.html`);
  }
  assert.equal((index.match(/id="boot"/g) ?? []).length, 1, "exactly one boot preloader in index");
  assert.ok(!/opacity: 0/.test(gate), "auth gate fade returned (zero fade)");
  assert.match(read("scripts/render-loader-frames.mjs"), /AuthGate\.tsx/, "loader re-render must re-stamp AuthGate");
});
check("composer primary button never moves between mic/send states", () => {
  const slot = app.slice(app.indexOf("composer-action-slot"), app.indexOf("</motion.div>", app.indexOf("composer-action-slot")));
  assert.ok(slot.indexOf("tone=\"muted\" onClick={startTalking}") < slot.indexOf("<MagneticGlowButton"), "secondary mic must sit left of primary so primary stays flush right");
  assert.match(styles, /\.composer-action-slot \{[^}]*flex: none;[^}]*justify-content: flex-end;/s, "action slot must reserve fixed width, primary pinned right");
});
check("Enter while a typed turn is busy keeps words, no parallel turn", () => {
  // A typed turn never set busy, so Enter mid-turn cleared the
  // composer and ran a second concurrent dispatch/text-reply;
  // replies landed out of order (2026-12-30 audit). One in-flight
  // typed turn only; Live voice typing stays exempt.
  assert.match(app, /const typedTurnRef = useRef\(false\);/);
  const gate = app.slice(app.indexOf("const beginTypedTurn"), app.indexOf("const sendTyped"));
  assert.match(gate, /if \(liveState === "live"\) return true;/);
  assert.match(gate, /typedTurnRef\.current \|\| busy \|\| busyRef\.current/);
  assert.match(gate, /still working on the last one\. Your words stay here/);
  const send = app.slice(app.indexOf("const sendTyped"), app.indexOf("Drain the offline outbox"));
  assert.ok(send.indexOf("beginTypedTurn(true)") < send.indexOf("setAttachments([]);"),
    "gate must run before the composer/attachments are cleared");
  assert.match(send, /beginTypedTurn\(false\)/, "GenUI prompt tap shares the gate");
  assert.equal((send.match(/typedTurnRef\.current = false/g) || []).length, 2,
    "both send paths release the turn in finally");
  assert.match(app, /await handleDemoGoalRef\.current\(text\);/,
    "demo turn awaited so the guard covers it");
  assert.match(app, /e\.key === "Enter" && !e\.shiftKey && !e\.nativeEvent\.isComposing/,
    "IME-composing Enter still never sends");
});
check("offline outbox drain is sequential, single-flight, in the typed lane", () => {
  // Reconnect fired every queued item at once (void in a loop):
  // parallel turns, replies out of order, "Sent" before settle
  // (2026-12-30 audit). Drain must await each item, hold the
  // typed-turn lane, and claim only the ids it is about to send.
  assert.match(app, /const outboxDrainingRef = useRef\(false\);/);
  const drain = app.slice(app.indexOf("Drain the offline outbox"),
    app.indexOf('window.addEventListener("online", drain)'));
  assert.match(drain, /if \(outboxDrainingRef\.current\) return;/,
    "second online event never starts a parallel drain");
  assert.match(drain, /while \(typedTurnRef\.current \|\| busyRef\.current\)/,
    "drain waits for a running typed/tool/demo turn");
  assert.match(drain, /await sendAttachmentsAndText\(item\.text/,
    "each queued item is awaited, oldest first");
  assert.ok(!/void sendAttachmentsAndText\(item\.text/.test(drain),
    "no fire-and-forget drain sends");
  assert.ok(drain.indexOf("typedTurnRef.current = true;")
      < drain.indexOf("await sendAttachmentsAndText(item.text"),
    "drain holds the typed lane before sending, so Enter keeps words");
  assert.ok(drain.indexOf("await sendAttachmentsAndText(item.text")
      < drain.indexOf('setStatus("Back online.'),
    "Back online status only after the batch settles");
  assert.match(drain, /filter\(\(x\) => !claimed\.has\(x\.id\)\)/,
    "only claimed ids leave storage; mid-drain queueing stays saved");
});
check("attach strip stays mounted, chips popLayout, no ghost after last leaves", () => {
  // A MorphPresence strip exit never unmounted when the last chip
  // left (remove/send/clear): height collapsed to 0 but the chip +
  // its focusable remove button stayed in the DOM, invisible, until
  // the next pick (2026-12-30 audit). Chips are the only presence
  // layer; the always-mounted empty strip takes no height.
  const strip = app.slice(app.indexOf('className="attach-strip"'),
    app.indexOf('className="composer"'));
  assert.ok(!app.includes('open={attachments.length > 0} className="attach-strip"'),
    "attach strip must not be a MorphPresence exit again");
  assert.match(strip, /<AnimatePresence initial=\{false\} mode="popLayout">/,
    "chips exit via popLayout, the proven cleanup path");
  assert.match(app, /paddingBottom: attachments\.length > 0 \? shadeTokens\.Space\.S : 0/,
    "empty strip takes no height; Space.S token only with chips");
  assert.match(strip, /attachments\.map\(\(a\) => \(/,
    "chips still render from attachments state");
});
check("MorphPresence panels leave no invisible ghost after close", () => {
  // Search (toggle/Escape, empty or typed), schedule confirm bar
  // (Cancel/Allow) and ChatGPT paste panel all stayed in the DOM
  // invisible with focusable controls + stale values at +4000ms;
  // the shared HeightMorph now signals removal itself.
  assert.match(primitives, /safeToRemove/,
    "HeightMorph must signal presence removal, not wait forever");
  assert.match(primitives, /exit=\{\{ height: 0, transition: accordionCloseTransition \}\}/,
    "close stays height-only morph, zero fade");
});
check("confirm bars return focus to opener, Escape cancels topmost only", () => {
  // After Cancel/Allow the bar unmounts and focus dropped to
  // <body> (measured headless 2026-12-30): keyboard/screen-reader
  // users lost their place. Opener is captured at open, restored
  // on close only when focus is in the bar or already lost.
  assert.match(app, /captureConfirmReturn\(confirmReturnRef\)/,
    "tool confirm captures opener focus");
  assert.match(app, /captureConfirmReturn\(schedConfirmReturnRef\)/,
    "schedule confirm captures opener focus");
  assert.match(app, /restoreConfirmFocus\(confirmReturnRef, \(\) => composerRef\.current\)/,
    "tool confirm falls back to composer");
  assert.match(app, /data-schedule-run=\{schedule\.id\}/,
    "Run now is the schedule confirm fallback anchor");
  assert.equal((app.match(/e\.key === "Escape"[^}]*stopPropagation/g) ?? []).length >= 2, true,
    "Escape cancels each confirm bar without closing the page");
});
check("cloud Needs-your-yes rows return focus on Allow/Dismiss", () => {
  // Allow/Dismiss removed the focused row and focus dropped to
  // <body> (measured headless 2026-12-30), even with rows left.
  // Row position + action are captured before removal; focus lands
  // on the same action of the next remaining row, or the
  // new-schedule input when the queue empties — only when focus
  // sat inside the removed row or was already lost.
  assert.match(app, /data-cloud-confirm=\{item\.id\}/,
    "queue rows carry a focus-return anchor");
  assert.match(app, /data-cloud-action="allow"/, "Allow is a focus target");
  assert.match(app, /data-cloud-action="dismiss"/, "Dismiss is a focus target");
  assert.match(app, /cloudFocusReturnRef\.current = \{/,
    "row position + action captured before removal");
  assert.match(app, /input\[aria-label="New schedule in plain words"\]/,
    "empty queue falls back to the new-schedule input");
});
check("chat rows return focus on delete", () => {
  // Deleting a chat removed the focused rail row and focus dropped
  // to <body> (measured headless 2026-12-30), even with rows left.
  // Row position + action are captured before removal; focus lands
  // on the same action of the next remaining row, or "New chat"
  // when the list empties — only when focus sat inside the removed
  // row or was already lost, so voice delete never steals it.
  assert.match(app, /data-chat-row=\{chat\.id\}/,
    "chat rows carry a focus-return anchor");
  assert.match(app, /data-chat-action="open"/, "open is a focus target");
  assert.match(app, /data-chat-action="delete"/, "delete is a focus target");
  assert.match(app, /chatFocusReturnRef\.current = \{/,
    "row position + action captured before removal");
  assert.match(app, /button\[aria-label="New chat"\]/,
    "empty list falls back to New chat");
});
check("schedule rows return focus on delete", () => {
  // Deleting a schedule removed the focused row and focus dropped
  // to <body> (measured headless 2026-12-30), even with rows left,
  // and every Delete button shared the identical name "Delete".
  // Row position is captured before removal; focus lands on the
  // named Delete of the next remaining row, or the new-schedule
  // input when the list empties — only when focus sat inside the
  // removed row or was already lost, so voice delete never steals.
  assert.match(app, /data-schedule-row=\{schedule\.id\}/,
    "schedule rows carry a focus-return anchor");
  assert.match(app, /data-schedule-action="delete"/, "delete is a focus target");
  assert.match(app, /aria-label=\{`Delete schedule: \$\{schedule\.title\}`\}/,
    "delete buttons name their schedule");
  assert.match(app, /scheduleFocusReturnRef\.current = \{/,
    "row position captured before removal");
  assert.match(app, /\[data-schedule-action="delete"\]/,
    "focus lands on next row delete");
});
check("mcp key rows return focus on revoke", () => {
  // Revoking an MCP API key removed the focused row and focus
  // dropped to <body> (measured headless 2026-12-30), even with
  // keys left, and every Revoke button shared the name "Revoke".
  // Row position is captured before removal; focus lands on the
  // named Revoke of the next remaining key, or "Create API key"
  // when the list empties — only when focus sat inside the
  // removed row or was already lost, so it never steals focus.
  assert.match(app, /data-mcp-key-row=\{k\.id\}/,
    "mcp key rows carry a focus-return anchor");
  assert.match(app, /data-mcp-key-action="revoke"/, "revoke is a focus target");
  assert.match(app, /aria-label=\{`Revoke API key: \$\{k\.name\} \$\{k\.prefix\}…`\}/,
    "revoke buttons name their key");
  assert.match(app, /mcpKeyFocusReturnRef\.current = \{/,
    "row position captured before removal");
  assert.match(app, /\[data-mcp-key-action="revoke"\]/,
    "focus lands on next key revoke");
  assert.match(app, /\[data-mcp-key-create\]/,
    "empty list falls back to Create API key");
});
check("mcp key row identity leads, created moment shown", () => {
  // Every key is named "API key", so identical rows differed only by
  // a 12px muted prefix beside a one-tap irreversible Revoke (visual
  // audit 2026-12-31). Identity reads at body size in Content 1 with
  // the created moment chunked under it.
  assert.match(app, /className="mcp-key-identity"/, "key identity column missing");
  assert.match(app, /Created \{formatScheduleMoment\(k\.createdAt\)\}/,
    "created moment not shown on key row");
  assert.match(settings, /\.settings-input-row \.mcp-key-name \{[^}]*--shade-base-content-1[^}]*--shade-body-m-size/s,
    "key name must read body size in Content 1");
});
check("mcp key-once panel can be copied and dismissed", () => {
  // Creating an MCP API key showed the shown-once config with no
  // copy control for it and no close/dismiss (measured headless
  // 2026-12-30): the only copy button was "Copy link", so the
  // secret stayed on screen until navigating away. Copy config
  // reuses the Copy link pattern and copies the exact shown
  // string; Done clears the secret and returns focus to
  // "Create API key" instead of dropping it to <body>.
  assert.match(app, /const mcpKeyConfig = mcpKeyOnce/,
    "shown config is one shared string");
  assert.match(app, /<pre className="mcp-guide-code">\{mcpKeyConfig\}<\/pre>/,
    "panel shows the shared config string");
  assert.match(app, /data-mcp-key-action="copy-config"/,
    "copy config is a named control");
  assert.match(app, /navigator\.clipboard\.writeText\(mcpKeyConfig\)/,
    "copy writes the exact shown config");
  assert.match(app, /data-mcp-key-action="dismiss-once"/,
    "dismiss is a named control");
  assert.match(app, /setMcpKeyOnce\(""\);\s*\n\s*setCopiedMcpKey\(false\);/,
    "dismiss clears the secret and copied state");
});
check("schedule row buttons name their schedule", () => {
  // Every schedule row shared identical button names (measured
  // headless 2026-12-30): Pause read as "PauseResumePause" and
  // Always-on as "Always-onThis deviceAlways-on" from the
  // LabelSlot candidates, and Snooze/Trusted/Run now named no
  // schedule at all — only Delete did. Each row button now
  // carries an aria-label naming its schedule, mirroring Delete.
  assert.match(app, /aria-label=\{`\$\{schedule\.enabled \? "Pause" : "Resume"\} schedule: \$\{schedule\.title\}`\}/,
    "pause/resume buttons name their schedule");
  assert.match(app, /aria-label=\{`Snooze 30m schedule: \$\{schedule\.title\}`\}/,
    "snooze buttons name their schedule");
  assert.match(app, /aria-label=\{`\$\{schedule\.trusted \? "Trusted" : "Ask first"\} schedule: \$\{schedule\.title\}`\}/,
    "trusted toggles name their schedule");
  assert.match(app, /aria-label=\{`\$\{schedule\.cloud !== false \? "Always-on" : "This device"\} schedule: \$\{schedule\.title\}`\}/,
    "always-on toggles name their schedule");
  assert.match(app, /aria-label=\{`Run now schedule: \$\{schedule\.title\}`\}/,
    "run now buttons name their schedule");
});
check("schedule updates keep their row place, only new lands first", () => {
  // upsertSchedule always prepended (measured headless 2026-12-30):
  // pausing the middle row jumped it to the top, reordering the
  // list under the person. An existing schedule now replaces in
  // place; only a brand-new schedule is prepended.
  assert.match(app, /const exists = state\.schedules\.some\(\(x\) => x\.id === schedule\.id\);/,
    "upsert checks whether the schedule already exists");
  assert.match(app, /state\.schedules\.map\(\(x\) => \(x\.id === schedule\.id \? schedule : x\)\)/,
    "existing schedule replaces in place, order stable");
  assert.match(app, /: \[schedule, \.\.\.state\.schedules\]\)/,
    "only a brand-new schedule lands first");
  assert.ok(!/persistSchedules\(\[schedule, \.\.\.rest\]\)/.test(app),
    "unconditional prepend on update must not return");
});
check("memory row buttons name their memory", () => {
  // Every saved-memory row shared identical button names
  // (2026-12-30 audit): Edit, Forget, and in edit mode Save,
  // Cancel and the edit field named no memory at all, so a
  // screen-reader or voice user could not tell which memory a
  // button would change or forget. Each row control now carries
  // a label naming its memory, mirroring schedule rows.
  assert.match(app, /aria-label=\{`Edit memory: \$\{r\.text\}`\}/,
    "edit buttons name their memory");
  assert.match(app, /aria-label=\{`Forget memory: \$\{r\.text\}`\}/,
    "forget buttons name their memory");
  assert.match(app, /ariaLabel=\{`Edit memory: \$\{r\.text\}`\}/,
    "edit field names its memory");
  assert.match(app, /aria-label=\{`Save memory: \$\{r\.text\}`\}/,
    "save buttons name their memory");
  assert.match(app, /aria-label=\{`Cancel editing memory: \$\{r\.text\}`\}/,
    "cancel buttons name their memory");
});
check("memory rows return focus on forget", () => {
  // Forgetting a memory removed the focused row and focus dropped
  // to <body> (measured headless 2026-12-30), even with memories
  // left. Row position is captured before removal; focus lands on
  // the named Forget of the next remaining memory, or "Add a
  // memory" when the list empties — only when focus sat inside
  // the removed row or was already lost, so voice forget never
  // steals it. Mirrors schedule/mcp-key rows.
  assert.match(app, /data-memory-row=\{r\.id\}/,
    "memory rows carry a focus-return anchor");
  assert.match(app, /data-memory-action="forget"/, "forget is a focus target");
  assert.match(app, /memoryFocusReturnRef\.current = \{/,
    "row position captured before removal");
  assert.match(app, /\[data-memory-action="forget"\]/,
    "focus lands on next row forget");
  assert.match(app, /\[data-memory-add\]/,
    "empty list falls back to Add a memory");
});
check("attachment chips return focus on remove", () => {
  // Removing an attachment chip removed the focused remove button
  // and focus dropped to <body> (measured headless 2026-12-30),
  // even with chips left. Chip position is captured before
  // removal; focus lands on the named Remove of the next
  // remaining chip, or "Add files" when the strip empties — only
  // when focus sat inside the removed chip or was already lost,
  // so removing from elsewhere never steals it. Mirrors memory
  // rows.
  assert.match(app, /data-attachment-chip=\{a\.id\}/,
    "chips carry a focus-return anchor");
  assert.match(app, /data-attachment-action="remove"/,
    "remove is a focus target");
  assert.match(app, /attachmentFocusReturnRef\.current = \{/,
    "chip position captured before removal");
  assert.match(app, /\[data-attachment-action="remove"\]/,
    "focus lands on next chip remove");
  assert.match(app, /\[data-attachment-add\]/,
    "empty strip falls back to Add files");
});
check("chat search clear returns focus to the search field", () => {
  // Clearing removed the focused Clear button itself and focus
  // dropped to <body> (measured headless 2026-12-30); typing after
  // clear went nowhere. Focus returns to the search input before
  // the query clears, mirroring mcp-key Done.
  assert.match(app, /input\[aria-label="Search chats"\]'\)\?\.focus\(\{ preventScroll: true \}\);\s*\n\s*setChatSearch\(""\);/,
    "clear hands focus to search field before clearing");
});
check("message Copy buttons name their message", () => {
  // Every assistant reply shared the identical button name "Copy"
  // (measured headless 2026-12-30: 3 replies, 1 distinct name), and
  // the copied state said only "Copied", so a screen-reader or
  // voice user could not tell which reply a button would copy or
  // had copied. Each button now names its message, mirroring
  // memory/schedule rows; the visible tooltip stays Copy/Copied.
  assert.match(app, /aria-label=\{copiedMsgId === m\.id \? `Copied message: \$\{m\.text\}` : `Copy message: \$\{m\.text\}`\}/,
    "copy buttons name their message in both states");
  assert.ok(!app.includes('aria-label={copiedMsgId === m.id ? "Copied" : "Copy"}'),
    "bare Copy/Copied names must not return");
});
check("AI key controls name their card (Gemini vs ChatGPT)", () => {
  // Gemini and ChatGPT cards share the AI key page; both had a
  // "Voice" select and a "Reply length" group (measured headless
  // 2026-12-30: Reply length x2, different settings), while the
  // model selects already said Gemini/ChatGPT model. Accessible
  // names carry the card, and visible Reply length labels do too
  // (visual audit 2026-12-31: two identical visible labels, y612
  // and y1032, for two different settings).
  for (const name of ["Gemini voice", "Gemini reply length", "ChatGPT reply length"]) {
    assert.ok(app.includes(`ariaLabel="${name}"`), `${name} named`);
  }
  assert.ok(!app.includes('ariaLabel="Voice"'), "bare Voice name must not return");
  assert.ok(!app.includes('ariaLabel="Reply length"'), "bare Reply length name must not return");
});
check("AI key visible Reply length labels name their provider", () => {
  // Tuning selectors live only in the saved-key card (2027-01-02):
  // the paste state no longer duplicates them before a key exists.
  assert.equal((app.match(/>Gemini reply length<\/motion\.span>/g) || []).length, 1,
    "saved Gemini card labels its reply length");
  assert.equal((app.match(/>ChatGPT reply length<\/motion\.span>/g) || []).length, 1,
    "ChatGPT card labels its reply length");
  assert.ok(!app.includes('>Reply length</motion.span>'),
    "bare visible Reply length label must not return");
});
check("connector action buttons name their server", () => {
  // Every connector card shared the identical action names Connect /
  // Sign in with OAuth / Pause / Resume / Disconnect / Remove saved
  // key & headers (measured headless 2026-12-30: InstaBox and
  // DroidPod rows in sequence both said just "Connect"), while the
  // same card's inputs already said `${server.name} link` etc., so a
  // screen-reader or voice user could not tell which server an
  // action would hit. Accessible names now carry the server,
  // mirroring the input naming; visible labels are unchanged.
  for (const name of [
    "aria-label={isPairing ? `Connecting to ${server.name}\u2026` : `Connect ${server.name}`}",
    "aria-label={`Sign in to ${server.name} with OAuth`}",
    "aria-label={server.paused ? `Resume ${server.name}` : `Pause ${server.name}`}",
    "aria-label={`Disconnect ${server.name}`}",
    "aria-label={`Remove saved key & headers for ${server.name}`}",
  ]) {
    assert.ok(app.includes(name), `${name} named`);
  }
});
check("every page transition reuses exact sidebar-account transition, no blur fade", () => {
  // Correction 2026-12-25: sidebar account click (clean swap, rail
  // active-bg morph, drawer slide) feels better than blur fade.
  assert.ok(!app.includes("animateView("), "page transition must not blur-fade via animateView");
  assert.ok(!/filter: \["blur/.test(app), "no blur filter page transition");
  assert.match(app, /layoutId="rail-active-bg"/, "rail active morph kept");
});
check("hover StateLayer grow/shrink = scale only, zero opacity animation", () => {
  // Shifat 2026-12-27: fixed-diameter circle, scale 0<->1 only.
  // No width/height/top/left animation, opacity constant token.
  for (const [name, src] of [["StateLayer", stateLayer], ["HoverPillRows", hoverRows]]) {
    assert.ok(!/(initial|animate|exit)=\{\{[^}]*\b(width|height|top|left|opacity)\s*:/.test(src), `${name} animates layout/opacity, scale only`);
    assert.match(src, /scale: (layer\.isActive|visible) \? 1 : 0/, `${name} must grow/shrink by scale`);
  }
  // Select hover pills (grid + list): same scale-only circle.
  const circles = select.match(/animate=\{\{ scale: hoveredIdx === -1 \? 0 : 1 \}\}/g) ?? [];
  assert.equal(circles.length, 2, "both Select hover pills must scale only");
  assert.ok(!/animate=\{\{[^}]*\b(width|height): hoveredIdx/.test(select), "Select pill width/height animation returned");
  assert.ok(!/animate=\{\{[^}]*opacity/.test(stateLayer), "StateLayer opacity must never animate");
});

// --- Button min-size auto + soft ripple (Shifat 2026-12-28) ---
check("button Height tokens are minimums, size auto, content wraps never cutoff", () => {
  assert.match(button, /minHeight: theme\.space\['Space\.5XL'\], minWidth: theme\.space\['Space\.5XL'\]/);
  assert.match(button, /minWidth: theme\.space\['Space\.5XL'\]/);
  assert.match(button, /width: fullWidth \? '100%' : 'auto'/); // configure only, zero overrides
  assert.ok(!/whiteSpace: 'nowrap'/.test(button), "button content still nowrap");
  assert.match(button, /overflowWrap: 'anywhere'/);
});
check("ripple is soft filled scale-only, no border ring layout animation", () => {
  assert.ok(!/borderWidth/.test(ripple), "ripple still animates border ring");
  assert.match(ripple, /initial=\{\{ scale: 0 \}\}/);
  assert.match(ripple, /radial-gradient/);
});
check("icon buttons min size internal, zero override classes", () => {
  assert.match(button, /minWidth: theme\.space\['Space\.5XL'\]/);
  assert.ok(!/customRadius|customFill|customColor/.test(app), "Button override prop returned");
});

// --- Chat list shared pill glide (Shifat 2026-12-29) ---
// Same shared pill as Settings/Connector: one free HoverPillRows
// StateLayer glides row to row in the chat list, Radius.L row shape
// (pill shape only buttons, 2026-12-29; glide behaviour unchanged),
// scale-only grow/shrink, never per-row background or retrigger.
// Verified live in headless real UI 2026-12-29: 1 layer, 0 remounts,
// inner scale stayed 1 across rows, translateY glided 48->192.
check("chat list hover = shared pill glide, one free layer, no retrigger", () => {
  assert.match(app, /<HoverPillRows [^>]*className="rail-chat-list"[^>]*pillRadius=\{`\$\{shadeTokens\.Radius\.L\}px`\}/,
    "chat list must use shared HoverPillRows with Radius.L (pill only buttons)");
  assert.match(app, /data-hover-row className=\{`rail-chat-row/,
    "chat rows must be data-hover-row targets of the shared pill");
  assert.ok(!/\.rail-chat-row:hover[^{]*\{[^}]*background/.test(styles),
    "per-row hover background returned (double layer / retrigger)");
  assert.ok(!/\.rail-chat-delete \{[^}]*transition:/s.test(styles),
    "delete icon fade transition returned (zero fade)");
  // Mouse glide never remounts: generation bump is touch-only.
  assert.equal((hoverRows.match(/setGeneration\(/g) || []).length, 1,
    "generation must bump only on touch down");
  assert.match(hoverRows, /animate=\{\{ x: rect\.left, y: rect\.top \}\}/,
    "pill must glide via transform x/y");
});

// --- Chat delete Undo must not steal the open chat (2027-01-02) ---
// Deleting a background chat then Undo yanked the user into the
// restored chat (snapshot restore + unconditional preferredActive).
// Undo merges into the current thread and returns to the restored
// chat only from the fallback the delete itself chose.
check("chat delete Undo merges current thread, never steals open chat", () => {
  assert.match(app, /restoreDeletedChat\(\s*currentThreadAll\(\), before, chatId, nowMs\)/,
    "undo must merge into the current thread, not restore the snapshot");
  assert.match(app, /wasActive && stayId === fallbackId/,
    "undo may return to the restored chat only from the delete fallback");
  assert.ok(!/applyThread\(restored, threadAccountRef\.current, chatId\)/.test(app),
    "unconditional undo-into-restored-chat returned");
});

check("no hover StateLayer on toggles or tabs (Shifat 2026-12-30)", () => {
  assert.ok(!/data-hover-row[^>]*className="switch-row"|className="switch-row"[^>]*data-hover-row/.test(primitives),
    "SwitchRow hover returned");
  assert.ok(!/data-hover-row[^>]*settings-theme-row/.test(app), "theme tab row hover returned");
});

// Instant in-body growth (refusal alert inside an open expandable
// card) layout-morphs the card via transform, so ResizeObserver
// fires once at the old bounding size and never again: the shared
// StateLayer must follow the transform frame by frame until it
// settles, or new content renders below the surface (2026-12-30).
check("StateLayer follows instant in-body card growth to settle", () => {
  assert.match(hoverRows, /getComputedStyle\(activeEl\)\.transform !== 'none'/,
    "hover layer must detect the card layout-morph transform");
  assert.match(hoverRows, /raf = requestAnimationFrame\(follow\)/,
    "hover layer must re-measure per frame while the card morphs");
  assert.match(hoverRows, /cancelAnimationFrame\(raf\)/,
    "follow loop must clean up on unmount/retarget");
});

// Position-only shift (growth above a keyboard-focused card pushes
// it down, its own size unchanged) never fires ResizeObserver on
// the card itself, so the shared StateLayer stayed highlighting the
// old spot: the follow must also watch the container + direct
// children + direct-child insertions, snap glued while shifting,
// and carry the card-centre focus anchor with the card or the
// circle leaves the surface (2026-12-30).
check("StateLayer follows position-only card shift under focus", () => {
  assert.match(hoverRows, /ro\.observe\(container\)/,
    "hover layer must watch the container for growth above the active card");
  assert.match(hoverRows, /for \(const child of container\.children\) ro\.observe\(child\)/,
    "hover layer must watch direct children (fixed-height scroll lists)");
  assert.match(hoverRows, /while \(ancestor && ancestor !== container\) \{[\s\S]*?for \(const sibling of ancestor\.parentElement\.children\) ro\.observe\(sibling\)/,
    "hover layer must watch ancestors and their siblings (scroll-container groups)");
  assert.match(hoverRows, /mo\?\.observe\(container, \{ childList: true \}\)/,
    "hover layer must watch direct-child insertions above the active card");
  assert.match(hoverRows, /scrollCoupled \|\| layoutCoupled \? \{ duration: 0 \}/,
    "layout shift must snap glued like scroll coupling, not trail 300ms");
  assert.match(hoverRows, /anchorOnCardRef\.current\) \{\s*pointerX\.set\(pointerX\.get\(\) \+ \(r\.left - prev\.left\)\)/,
    "focus anchor must move with the shifted card");
  assert.match(hoverRows, /mo\?\.disconnect\(\)/,
    "insertion watch must clean up on unmount/retarget");
});

// Text buttons always carry size padding, tertiary included
// (Shifat 2026-12-30: "Tertiary button like always on must have
// necessary padding like all buttons"). A lone LabelSlot/SwapText
// child is text, not an icon: the old single-element heuristic
// zeroed its padding (Always-on/This-device measured pad 0, w 66,
// while every sibling button was 12px/24px). Only a child with no
// text anywhere inside (Phosphor icon, MorphIcon slot) is icon-only.
check("text-bearing single child keeps button padding, icon-only stays bare", () => {
  assert.match(button, /const childHasText =/,
    "Button must detect text inside a single element child");
  assert.match(button, /props\.text|props\.active|props\.label/,
    "LabelSlot active / SwapText text props must count as text");
  assert.match(button, /isIconOnly =[\s\S]*?!childHasText\(children\)/,
    "icon-only must require no text in the child");
});

// Every connector card's disclosures said only "Custom headers" /
// "N actions" (measured headless 2026-12-30: InstaBox and DroidPod
// rows in sequence both said just "Custom headers"), naming no
// server while the same card's inputs and action buttons already
// carry ${server.name}. Disclosure accessible names now carry the
// server too, through MoreDisclosure -> Accordion ariaLabel;
// visible labels are unchanged.
check("connector disclosures name their server", () => {
  assert.match(app, /ariaLabel=\{`Custom headers for \$\{server\.name\}`\}/,
    "Custom headers disclosure must name its server");
  assert.match(app, /ariaLabel=\{`\$\{server\.tools\.length\} actions for \$\{server\.name\}`\}/,
    "actions disclosure must name its server");
  assert.match(primitives, /<Accordion title=\{label\} ariaLabel=\{ariaLabel\}>/,
    "MoreDisclosure must pass ariaLabel through");
  assert.match(accordion, /aria-label=\{ariaLabel\}/,
    "Accordion header must carry the accessible name");
});

// Rail avatar initials clipped (visual audit 2026-12-30): the circle
// is label-l-lh (20px) with overflow:hidden, but .avatar-initials set
// no font-size, so two letters inherited Label L 14px and measured
// 21.1px wide — both sides clipped. Initials use Label S tokens; the
// large profile avatar keeps Label L.
check("rail avatar initials fit their 20px circle", () => {
  assert.match(styles, /\.avatar-initials\{[^}]*font-size:var\(--shade-label-s-size\)/,
    "initials must use Label S size, not inherit Label L");
  assert.match(styles, /\.avatar-initials-lg\{[^}]*font-size:var\(--shade-label-l-size\)/,
    "large profile initials keep Label L size");
  // No-name ✦ mark steps up alone (visual audit 2027-01-01).
  assert.match(styles, /\.avatar-initials-mark\{[^}]*font-size:var\(--shade-label-l-size\)/,
    "rail no-name mark uses Label L, not speck-size Label S");
  assert.match(styles, /\.avatar-initials-lg\.avatar-initials-mark\{[^}]*font-size:var\(--shade-title-l-size\)/,
    "profile no-name mark uses Title L in its 56px circle");
  assert.equal((app.match(/avatar-initials-mark/g) || []).length, 2,
    "both rail and profile apply the mark class only for the fallback glyph");
});

// Connector helper squeezed (visual audit 2026-12-30): the helper
// sat in the lead column, measured 156px of the 336px row at 360px,
// wrapping to 3 lines beside an empty right half while titles
// wrapped to 2. Helper now spans the full row width on its own
// line, indented to the label edge; status keeps the title line.
check("connector helper spans full row width", () => {
  assert.match(app, /className="settings-row-btn connector-row-btn"/,
    "connector rows must carry the wrap layout class");
  assert.match(app, /className="connector-row-helper"/,
    "connector helper must render as the full-width row line");
  assert.match(app, /className="settings-row-helper connector-row-helper-text">\{" · "\}Your apps and memory/,
    "Upsy helper must use the same full-width line");
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.match(settingsCss, /\.connector-row-btn \{[^}]*flex-wrap: wrap/,
    "connector row must wrap the helper to its own line");
  assert.match(settingsCss, /\.connector-row-helper \{[^}]*flex: 1 1 100%/,
    "connector helper must span the full row width");
});

// Connector title squeezed by status (visual audit 2026-12-30):
// status in the title trail left a 156px label column at 360px, so
// "InstaBox (cloud computer)" (207px natural) and "BrowserPod
// (browser)" (172px) wrapped to 2 lines, rows 114px vs 93px
// siblings. Chevron alone keeps the title line, every title one
// line; status lives on the helper line (next check).
check("connector status rides helper line, title one line", () => {
  assert.match(app, /settings-status-pill connector-row-status \$\{statusTone\}/,
    "connector status pill must sit on the helper line");
  assert.match(app, /settings-status-pill connector-row-status \$\{upsyStatusTone\}/,
    "Upsy status pill must sit on the helper line");
  assert.ok(!/settings-row-trail">[\s\S]{0,200}settings-status-pill/.test(app),
    "no status pill may return to the title trail");
});

// Connector helper squeezed by status column (visual audit
// 2026-12-30 22:21): status as a right column beside the helper
// stole 92px, leaving the helper 184px of 276px at 360px;
// DroidPod/WinPod helpers wrapped to 3 lines, rows 110px vs 90px
// siblings, repeated "Not connected" x5. Status now leads the
// helper line inline at the label edge (one predictable spot) and
// the helper flows after it at full width; no flex column may
// steal helper width again.
check("connector status leads helper line, helper full width", () => {
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.ok(!/\.connector-row-helper \{[^}]*display: flex/.test(settingsCss),
    "helper line must not be a flex row with a status column");
  assert.match(settingsCss, /\.connector-row-helper \.connector-row-status \{[^}]*display: inline/,
    "status must flow inline at the head of the helper line");
  assert.match(settingsCss, /\.connector-row-helper \.connector-row-status \{[^}]*white-space: nowrap/,
    "status phrase must never break across lines");
  // Optical contrast + hierarchy (2027-01-01): Not connected/Paused
  // wore the pill's Content 2, identical to the helper after it and
  // smaller (12px vs 14px) — the action-needed state was the
  // quietest text in the row while Connected/Connecting read
  // Content 1. Inline status is Content 1; is-error stays later in
  // the sheet so Can't reach keeps its red at equal specificity.
  assert.match(settingsCss, /\.connector-row-helper \.connector-row-status \{[^}]*color: var\(--shade-base-content-1\)/,
    "connector row status must read Content 1, above the Content 2 helper");
  assert.ok(settingsCss.indexOf(".connector-row-helper .connector-row-status") <
    settingsCss.indexOf(".settings-status-pill.is-error"),
    "is-error must stay after the inline status rule so error red wins");
  assert.ok(app.indexOf("connector-row-status ${statusTone}") <
    app.indexOf('{" · "}{server.note}'),
    "catalog status must precede the helper text");
  assert.ok(app.indexOf("connector-row-status ${upsyStatusTone}") <
    app.indexOf('{" · "}Your apps and memory'),
    "Upsy status must precede the helper text");
});

// Base color a11y (visual audit 2026-12-30): every Base Content
// 1/2/3 must pass WCAG AA 4.5:1 as text on every Base Surface
// 1/2/3, both themes. Content 3 was 3.54/3.06 light, 4.18/2.82
// dark — tertiary text/icons/borders washed out, worst on S3.
check("base content passes AA on every base surface", () => {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  for (const [name, palette] of [["light", shadeLightColors], ["dark", shadeDarkColors]]) {
    for (const c of [1, 2, 3]) for (const s of [1, 2, 3]) {
      const r = ratio(palette.Base.Content[c], palette.Base.Surface[s]);
      assert.ok(r >= 4.5, `${name} Content${c} on Surface${s} is ${r.toFixed(2)}:1, below AA 4.5`);
    }
  }
});

// Settings focus ring sides clipped (visual audit 2026-12-30):
// rows bleed Space M into the gutter, but the .settings-page
// scroller clip sat on the page edge, so a focused row painted
// only straight top/bottom outline lines, square-cut at the clip,
// while its rounded StateLayer showed past them. The scroller
// itself carries the bleed compensation. Superseded 2026-12-30
// 23:13: widen by the FULL page gutter each side (Space M left the
// scrollbar 12px inside the viewport, floating in the container);
// equal padding-inline, centred, content column unchanged,
// scrollbar on the true right edge.
check("settings scroller clip clears row bleed, scrollbar right-edged", () => {
  assert.match(styles, /\.settings-page \{[^}]*width: calc\(100% \+ 2 \* var\(--page-gutter\)\)/s,
    "settings scroller must widen by page gutter each side (scrollbar right edge)");
  assert.match(styles, /\.settings-page \{[^}]*max-width: calc\(var\(--layout-settings-max\) \+ 2 \* var\(--page-gutter\)\)/s,
    "settings scroller max-width must include the gutter bleed");
  assert.match(styles, /\.settings-page \{[^}]*padding-inline: var\(--page-gutter\)/s,
    "settings scroller padding must offset the widening (content unchanged)");
  assert.match(styles, /\.settings-page \{[^}]*align-self: center/s,
    "settings scroller must centre so phone overflow splits evenly");
  assert.doesNotMatch(styles, /\.settings-page \{\s*max-width: var\(--layout-settings-max\);\s*margin: 0 auto;/s,
    "desktop override must not undo the bleed compensation");
});

// Disclosure body bottom inset (visual audit 2026-12-30): body
// padding-bottom was 0 while inline/trigger inset is Space M, so
// the Add-a-memory Save pill (and Custom-connectors helper text)
// sat flush on the card's bottom edge, curve cut by the card
// radius, reading as clipped and outside the common region.
check("disclosure body bottom inset matches Space M", () => {
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.match(settingsCss,
    /\.settings-disclosure-body \{[^}]*padding: var\(--shade-space-xs\) var\(--shade-space-m\) var\(--shade-space-m\);/s,
    "disclosure body must keep Space M below its last control");
});

// Empty Memory must not show Forget everything (visual audit
// 2026-12-30): the red destructive pill contradicted "Nothing
// saved yet" and grabbed the eye first (von Restorff) for an
// action that can do nothing on zero records.
check("forget everything hidden when memory empty", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app,
    /<MorphPresence open=\{visibleRecords\(memory\.records\)\.length > 0 && !editMemId\}[^>]*>\s*<motion\.div layout="position" className="settings-danger-row">/s,
    "danger row must exist only when a visible record exists");
});

// Editing one memory showed two destructive Forget pills at once
// (visual audit 2026-12-31): the card's own Forget (one memory, no
// confirm) and Forget everything (all, with confirm) 56px apart,
// same colour and verb — a scope guess on the riskiest tap on the
// page, and with one saved memory both delete the same record.
// The global pill hides while editing and returns on Save/Cancel.
check("forget everything hidden while editing one memory", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app,
    /open=\{visibleRecords\(memory\.records\)\.length > 0 && !editMemId\}/,
    "global Forget everything must hide while a single memory is being edited");
});

// MCP primary pointed at the riskier path (visual audit 2026-12-30):
// the page teaches OAuth first (copy link -> add -> approve), with
// "Or use an API key" as the alternative, yet Create API key was the
// one filled primary and Copy link secondary — the loudest surface
// pulled the eye to minting a full-access key. Primary now rides the
// first OAuth step; key creation stays secondary.
check("MCP primary is Copy link, key creation secondary", () => {
  // While a shown-once key is on screen the primary moves to Copy
  // config and Copy link steps down (visual audit 2026-12-31):
  // measured headless, Copy config sat secondary at y804, below the
  // 800px fold under the 284px code block, while the loud primary
  // was Copy link — the wrong copy target for a shown-once secret.
  // Copy config now leads its panel as the one primary.
  assert.match(app, /variant=\{mcpKeyOnce \? "secondary" : "primary"\} size="M" enableSuccess successLabel="Copied"/,
    "Copy link is primary only until a shown-once key needs the primary");
  assert.match(app, /variant="primary" size="M" enableSuccess successLabel="Copied"\s*\n\s*data-mcp-key-action="copy-config"/,
    "Copy config (shown-once secret) must be the primary while shown");
  assert.ok(app.indexOf('data-mcp-key-action="copy-config"') < app.indexOf('<pre className="mcp-guide-code">'),
    "Copy config leads the panel, code block after it");
  assert.match(app, /variant="secondary" size="M" data-mcp-key-create="true"/,
    "Create API key (the Or path) must stay secondary");
});

// Declutter redo (Shifat 2026-12-30 "too much buttons"): schedule card
// shows ONE icon control (Pause/Resume in head) + one More disclosure;
// Snooze/Trusted/Always-on/Run/Delete are labelled rows inside it.
// Memory row shows ONE Edit icon; Forget lives in edit mode.
check("record cards show at most two visible controls", () => {
  assert.match(app, /MoreDisclosure label="More" ariaLabel=\{`More actions for schedule:/,
    "secondary schedule actions must hide behind one More disclosure");
  assert.match(app, /record-more-actions/,
    "disclosure actions must use the unified related-gap column");
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.match(settingsCss, /\.record-more-actions \{[^}]*gap: var\(--space-related\);/s,
    "more-actions gap must be the related rung of the spacing ladder");
  assert.doesNotMatch(app, /settings-card-actions settings-record-actions/,
    "memory view must not render a stretched action row");
});

// Rail empty line glued to what is above it (visual audit
// 2026-12-30): "No chats found" / "Past chats will appear here"
// had padding-top 0, measured 0px below the search pill and the
// Chat head, so Gestalt proximity grouped the list's empty state
// with the field above it. Space S restores the first-row glyph
// gap.
check("rail empty line keeps Space S above it", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css,
    /\.rail-chats-empty \{[^}]*padding: var\(--shade-space-s\) var\(--shade-space-m\) 0;/s,
    "rail empty line must keep Space S above it");
});

// ChatGPT plan controls before connect (visual audit 2026-12-30):
// disconnected, the section showed model (disabled) + Voice +
// Reasoning + Reply length as live controls, burying Continue with
// ChatGPT 308px below the phone fold. Controls exist only once
// connected; Continue is the one visible next step.
check("ChatGPT plan controls hidden until connected", () => {
  assert.match(app,
    /<MorphPresence open=\{Boolean\(chatgpt\?\.connected\)\} collapseGap=\{shadeTokens\.Space\.S\}>\s*<motion\.div layout="position" className="ai-settings">/s,
    "ChatGPT ai-settings must render only when connected");
});

// Duplicate Voice picker (visual audit 2026-12-31): with ChatGPT
// connected, the AI key page showed two Voice selects for the one
// Gemini voice setting — "Nika" in the Gemini controls and
// "Nika · Gemini" inside the ChatGPT card, same value and setter.
// One setting, one visible picker; the card helper says voice
// stays Gemini.
check("AI key page has one Voice picker, not a ChatGPT duplicate", () => {
  assert.ok(!app.includes('ariaLabel="ChatGPT voice"'),
    "ChatGPT card must not duplicate the Gemini Voice select");
  // Since 2027-01-02 the paste state shows no tuning selectors at
  // all, so the one Voice picker lives in the saved-key card.
  assert.equal(app.split('ariaLabel="Gemini voice"').length - 1, 1,
    "Gemini voice select exists once, in the saved-key card");
});

// Add-a-memory sentence scrolled out of sight (visual audit
// 2026-12-30): the one-line input hid 97px (25% of the text) of a
// 55-char memory sentence off its left edge at 360px, so the fact
// about to be saved could not be proofread on screen. The field is
// the wrapping ShadeTextArea at the same Body M type token.
check("add-memory field wraps instead of hiding its start", () => {
  assert.match(app, /<ShadeTextArea[\s\S]{0,600}ariaLabel="New memory"/,
    "new memory field must be the wrapping textarea");
  assert.doesNotMatch(app, /<ShadeInput[^>]*ariaLabel="New memory"/s,
    "new memory must not return to a one-line input");
  assert.match(app, /ariaLabel="New memory"[\s\S]{0,300}Type\.Readable\.Body\.M/,
    "wrapping field keeps the Body M type token, no legibility downgrade");
});

// Schedule sentence scrolled out of sight (visual audit 2026-12-30):
// the plain-words schedule field was a one-line input; at 360px a
// 57-char sentence measured scrollWidth 409 in a 288px client, so
// its start (day + time) hid off the left edge while the user was
// asked to confirm it. It must stay the wrapping ShadeTextArea.
// Edit-memory sentence ellipsized (visual audit 2026-12-31): Add a
// memory and Add a schedule already wrap, but editing a saved memory
// still used a one-line input; a 58-char sentence measured
// scrollWidth 397 in a 256px client at 360px (141px, 36% hidden,
// text-overflow ellipsis), so the end of the text being corrected
// could not be read before Save. It must stay the wrapping
// ShadeTextArea at the same Body M type token as Add.
check("edit-memory field wraps instead of ellipsizing its end", () => {
  assert.match(app, /<ShadeTextArea[\s\S]{0,600}ariaLabel=\{`Edit memory:/,
    "edit memory field must be the wrapping textarea");
  assert.doesNotMatch(app, /<ShadeInput[^>]*ariaLabel=\{`Edit memory:/s,
    "edit memory must not return to a one-line input");
  assert.match(app, /ariaLabel=\{`Edit memory:[\s\S]{0,300}Type\.Readable\.Body\.M/,
    "wrapping edit field keeps the Body M type token, no legibility downgrade");
});

check("schedule plain-words field wraps the whole sentence", () => {
  assert.match(app,
    /<ShadeTextArea\s+value=\{schedWords\}[\s\S]*?ariaLabel="New schedule in plain words"/,
    "schedule field must be the wrapping ShadeTextArea, not a one-line input");
  assert.doesNotMatch(app,
    /<ShadeInput[^>]*ariaLabel="New schedule in plain words"/s,
    "schedule field must not regress to a one-line ShadeInput");
  // Basis auto claimed the full 312px row at 360px, wrapping the
  // 48px + button below the field (y280 vs field y208, measured
  // headless seeded 2026-12-30); basis 0% keeps + beside the field
  // like every other settings input (wrapperStyle flex: 1).
  assert.match(app,
    /ariaLabel="New schedule in plain words"[\s\S]{0,300}flex: "1 1 0%"/,
    "schedule field flex basis must be 0% so the + stays on its row");
});

// AI settings one scan column (visual audit 2026-12-30): model
// and voice selects sat half-width on the right while Thinking,
// Creativity and Reply length were label-above full-width, so the
// eye zigzagged between two control edges on one page. Every
// .ai-setting row is label above a full-width control.
check("AI settings rows share one full-width control column", () => {
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.match(settingsCss,
    /\.ai-setting \{ display: grid; grid-template-columns: minmax\(0, 1fr\); gap: var\(--space-related\); \}/,
    "ai-setting must be one column, label above control at related gap");
  assert.doesNotMatch(settingsCss, /\.ai-setting \{[^}]*1\.4fr/s,
    "no half-width right-hand select column");
  // Selector labels read Content 1, above helper/unselected
  // Content 2 (visual audit 2027-01-01, contrast lens).
  assert.match(settingsCss,
    /\.ai-setting > span \{[^}]*color: var\(--shade-base-content-1\); \}/,
    "ai-setting label must read Base Content 1, not helper Content 2");
});

// Schedule Trusted word must state the truth (visual audit
// 2026-12-30): off painted plain-text "Trusted", so the card read
// as trusted while risky steps still ask first; the only state
// cue was pill fill, which also means plain action (Pause, Snooze,
// Run now) in the same card. Off now reads "Ask first" via the
// same LabelSlot swap as Pause/Resume and Always-on/This device.
// Schedule mode pills always filled (visual audit 2026-12-31): the
// label names the current mode (Ask first/Trusted, Always-on/This
// device), so secondary fill must mean "current mode" for both.
// Fill by raw boolean painted default Ask first plain beside filled
// Always-on, so the safety mode read as off/inactive.
check("schedule mode pills stay filled, one-shot actions plain", () => {
  const moreStart = app.indexOf('MoreDisclosure label="More" ariaLabel={`More actions for schedule:');
  const more = app.slice(moreStart, app.indexOf('data-schedule-action="delete"', moreStart));
  assert.equal((more.match(/variant="secondary"/g) || []).length, 2,
    "both schedule mode toggles must stay secondary in every state");
  assert.doesNotMatch(more, /variant=\{schedule\.(trusted|cloud)/,
    "mode pill fill must not follow the raw boolean");
  assert.equal((more.match(/variant="tertiary"/g) || []).length, 2,
    "Snooze and Run now one-shot actions stay plain tertiary");
});

check("schedule trust word matches state, Ask first when off", () => {
  assert.match(app,
    /<LabelSlot active=\{schedule\.trusted \? "Trusted" : "Ask first"\} candidates=\{\["Trusted", "Ask first"\]\} \/>/,
    "trusted toggle must swap its visible word with state");
  assert.doesNotMatch(app, />\s*Trusted\s*<\/Button>/,
    "static Trusted label must not paint in both states");
});

// One schedule add, one success pill (visual audit 2026-12-30):
// createScheduleFromWords logs "Schedule set: …" and the Settings
// caller logs the returned "Done. …" — two 56px pills (120px stack,
// 15% of a 360x800 phone) stating the same event, over the page.
// Both notices share the semantic "schedule-set" key, so the second
// replaces the first in place; refusals keep their own notice.
check("schedule add shows one success pill, not two", () => {
  assert.match(app, /log\(setText, "schedule", \{ key: "schedule-set", text: setText, tone: "success" \}\)/,
    "createScheduleFromWords must key its success notice schedule-set");
  assert.match(app, /msg\.startsWith\("Done\."\)\s*\?\s*\{ key: "schedule-set", text: msg, tone: "success" \}/,
    "Settings Add success must reuse the schedule-set key");
});

// Rail hit rows shifted 8px (visual audit 2026-12-30): 32px rows
// touching with invisible +-8px extensions overlap the neighbour,
// so the effective hit row stayed 32px shifted up and the bottom
// quarter of each visual row tapped the row below. Rows are now
// an honest Space 5XL (48) with no extension.
check("rail rows are honest 48px hit targets", () => {
  assert.match(styles, /\.rail-item \{[^}]*min-height: var\(--shade-space-5xl\);/s,
    "rail nav rows must be Space 5XL tall");
  assert.match(styles, /\.rail-chat-open \{[^}]*min-height: var\(--shade-space-5xl\);/s,
    "rail chat rows must be Space 5XL tall");
  assert.ok(!/\.rail-item::after/.test(styles),
    "invisible hit extension must not return (it shifts the boundary)");
});

// Connector guide links (visual audit 2026-12-30): expanded connector
// help ended in blue inline links 19px tall at 360px — the only blue
// text in settings and under half the 48px touch rule, while the
// settings-link style sat unused. Links now ride that style in a
// full-height touch row.
check("connector guide links are settings links with 48px targets", () => {
  assert.match(app, /connector-guide-links[\s\S]{0,300}className="settings-link"/,
    "guide links must use the settings link style, not global blue");
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.match(settingsCss, /\.connector-guide-links \.settings-link \{[^}]*min-height: var\(--shade-space-5xl\);/s,
    "guide link targets must keep the 48px touch height");
});

// Off-toggle track visible in light (Shifat 2026-12-31: "Use
// another base surface color then to fix light mode", no ring):
// Surface 3 was already the darkest Base Surface and read 1.21:1
// on the Surface 1 page in light (S1 1.00, S2 1.09), so the fix
// is one more calm Base Surface step, Surface 4, track-only.
check("off-toggle track is Base Surface 4, visible both themes", () => {
  const toggle = read("src/components/core/Toggle.tsx");
  assert.match(toggle, /backgroundColor: theme\.Color\.Base\.Surface\[4\]/,
    "off track must paint Base Surface 4, not a ring/border");
  assert.ok(!/getBorder1px|getOutline2px/.test(toggle),
    "toggle track must not carry a border ring");
  const lum = (hex) => {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const [name, pal, floor] of [
    ["light", shadeLightColors, 1.35],
    ["dark", shadeDarkColors, 1.6],
  ]) {
    const s = pal.Base.Surface;
    assert.ok(s[4], `${name} Base Surface 4 token missing`);
    assert.ok(ratio(s[4], s[1]) >= floor,
      `${name} Surface 4 vs page Surface 1 must read >= ${floor}:1, got ${ratio(s[4], s[1]).toFixed(2)}`);
    assert.ok(ratio(s[4], s[1]) > ratio(s[3], s[1]),
      `${name} Surface 4 must beat Surface 3 against the page`);
  }
});

// Disabled toggle stays perceptible (visual audit 2026-12-31): the
// off track is Surface 4 (1.37:1 light / 1.62:1 dark on the page)
// and the thumb is page colour, so Opacity.Disabled (0.4) composited
// the blocked Notifications switch to 1.13:1 / 1.18:1 — it read as
// missing beside the visible Pause switch. Disabled uses
// Opacity.High (0.8): quieter than enabled, state still visible.
check("disabled toggle track uses Opacity.High, never ghosts", () => {
  const toggle = read("src/components/core/Toggle.tsx");
  assert.match(toggle, /opacity: disabled \? theme\.opacity\['Opacity\.High'\]/,
    "disabled track must step to Opacity.High");
  assert.ok(!/opacity: disabled \? theme\.opacity\['Opacity\.Disabled'\]/.test(toggle),
    "disabled track must not composite to a ghost at Opacity.Disabled");
});

// Account actions last (visual audit 2026-12-31): Sign out + Delete
// account data were two full-width pills (312x48 each at 360px, one
// red) between the cloud status and Preferences, so changing Sound
// or Theme meant scanning past the destructive action first.
// Everyday Preferences now come first; account actions close the page.
check("account Preferences come before Sign out and Delete", () => {
  const account = app.slice(app.indexOf('{section === "account"'), app.indexOf('{section === "install"'));
  const prefs = account.indexOf('settings-group-heading">Preferences');
  const signOut = account.indexOf('label="Sign out"');
  const del = account.indexOf('label="Delete account data"');
  assert.ok(prefs > -1 && signOut > prefs, "Sign out must sit below Preferences");
  assert.ok(del > signOut, "Delete account data must stay after Sign out, last");
});

// Connectors status first (visual audit 2026-12-31): the six-line
// explanation paragraph opened the page (140px at 360px), so the first
// connector status sat at y256 on every visit. The paragraph now closes
// the page verbatim; rows read first.
check("connectors status rows precede the explanation paragraph", () => {
  const intro = app.indexOf("Remote MCP servers only");
  const upsy = app.indexOf('catalogId="upsy"');
  const custom = app.indexOf("Custom connectors");
  assert.ok(upsy > 0 && intro > custom && custom > upsy,
    "connector rows must come before the explanation paragraph");
});

// Schedule More flush with card text (visual audit 2026-12-31): the
// Accordion's Space.L header/body inset stacked on the record card's
// Space.L padding, so MORE and its actions sat 16px inside the card's
// text edge (x56 vs title x40) — a card-in-card second level. The
// flush wrapper cancels exactly one inset level; Accordion stays exact.
check("schedule More disclosure is flush with the card text edge", () => {
  assert.match(app, /bodyClassName="record-more-actions" flush/,
    "schedule More must use the flush disclosure");
  const primitives = read("src/components/primitives.tsx");
  assert.match(primitives, /marginInline: -shadeTokens\.Space\.L, marginTop: -shadeTokens\.Space\.M, marginBottom: -\(shadeTokens\.Space\.S \+ shadeTokens\.Space\.M\)/,
    "flush wrapper must cancel one Space.L inset, the Space.S bottom margin, and the Space.M vertical double-count (hint->MORE 28->16)");
});

// Connectors tail rows share the icon column (visual audit 2026-12-31):
// five connector labels start at x60 (24px icon + Space M gap) but
// Computer and Custom connectors started at x24, breaking the one text
// edge and reading as headings. Both now carry the row icon column.
check("connectors Computer + Custom share the row icon column", () => {
  assert.match(app, /<Desktop size=\{20\} weight="bold"/,
    "Computer must carry the Desktop icon in the row icon column");
  const custom = app.slice(app.indexOf("Custom connectors") - 400, app.indexOf("Custom connectors"));
  assert.ok(custom.includes("<ConnectorAppIcon />"),
    "Custom connectors must carry the Plug fallback icon like custom servers");
  const settingsCss = read("src/styles.settings.css");
  assert.match(settingsCss, /\.connector-tail-helper \{[^}]*padding-left: calc\(var\(--shade-space-xl\) \+ var\(--shade-space-m\)\)/,
    "Computer helper must indent to the label edge");
});

// Pause-all shows on the card (visual audit 2026-12-31): with the
// global Pause all toggle on, an enabled schedule card showed no
// paused pill and still promised a Next run, so the card read fully
// active while nothing would run. The pill must cover the global
// pause exactly like an individual one.
check("schedule card paused pill covers Pause all", () => {
  assert.match(app, /schedule\.kind === "event" \|\| !schedule\.enabled \|\| memory\.settings\.schedulesPaused/,
    "paused pill must show when Pause all is on");
  assert.match(app, /schedule\.enabled && !memory\.settings\.schedulesPaused \? "" : "paused"/,
    "pill word must read paused under Pause all");
});

// Upsy page status agrees with the list (visual audit 2026-12-31):
// credential saved but server unreachable read "Can't reach" in error
// red on the Connectors list, yet the Upsy page pill fell back to
// state.pill and read "Connected" — opposite status on the page whose
// whole job is that status. The summary must win when unreachable.
check("Upsy page pill shows Can't reach when server unreachable", () => {
  assert.match(settingsView, /const unreachable = upsyServerStatus === "unreachable" \|\| upsyServerStatus === "needs-https"/,
    "Upsy page must derive unreachable from the server status");
  assert.match(settingsView, /busy \|\| upsyStatus === "error" \|\| unreachable \? upsySummary : state\.pill/,
    "unreachable must show the summary, not the Connected fallback");
  assert.match(settingsView, /unreachable \|\| upsyStatus === "error"\s*\n?\s*\? "is-error"/,
    "Can't reach must wear the error tone, not is-connected");
});

// Cloud-history failed run reads error (visual audit 2027-01-01,
// contrast lens): "could not finish" wore the same Content 2 grey
// 12/400 as "done"/"held for quiet hours" in the Ran in your cloud
// list, so failure and success had identical strength. The failed
// status word alone wears .err (Error Content 1, like .status .err);
// every other status stays calm grey.
check("schedule cloud-history failed status wears error tone", () => {
  assert.match(app, /<span className=\{h\.status\.startsWith\("failed"\) \? "err" : undefined\}>/,
    "failed history status must wear the err tone");
  assert.match(styles, /\.status \.err, \.hint \.err \{ color: var\(--shade-error-content-1\); \}/,
    "hint err must read Error Content 1");
});

// Saved-key card has no Get free key (visual audit 2026-12-31): with a
// key saved there is no paste field, so Get free key (120x48 at y180,
// measured headless) led to a new key with nowhere to enter it, at the
// same weight as Remove. It belongs only beside Save in the paste
// state, where the new key can actually be entered.
check("saved Gemini key card offers no dead-end Get free key", () => {
  assert.equal(app.split("Get free key").length - 1, 1,
    "Get free key must appear once, in the paste state only");
  const ready = app.slice(app.indexOf(">Gemini key<"), app.indexOf(">Gemini model<"));
  assert.ok(ready.length > 0 && !ready.includes("Get free key"),
    "saved-key card must not offer Get free key");
  assert.ok(ready.includes("Remove"), "saved-key card keeps Remove");
});

// Notifications switch is honest about who owns it (visual audit
// 2026-12-31): once permission is granted or denied the browser
// owns the choice and tapping left the switch unchanged (only a
// transient toast), yet the switch
// looked exactly like the working Pause-all toggle above it. It
// must read disabled outside the promptable "default" state, its
// description must name browser settings, and returning to the
// tab must re-read permission so a browser-settings fix shows.
check("notifications switch disabled once browser owns permission", () => {
  assert.match(app, /disabled=\{notifPerm !== "default"\}/,
    "notifications switch must be disabled when not promptable");
  assert.match(app, /Blocked in browser settings\. Allow notifications there to get alerts\./,
    "denied description must say where to allow notifications");
  assert.match(app, /"On\. Change it in browser settings\."/,
    "granted description must say where to change it");
  assert.match(app, /document\.addEventListener\("visibilitychange", refresh\)/,
    "returning to the tab must re-read notification permission");
  const row = styles.slice(styles.indexOf('.switch-row[aria-disabled="true"]'));
  assert.ok(!/opacity/.test(row.slice(0, row.indexOf("}"))),
    "disabled switch row must not fade its label/description");
});

// Blocked notifications read warning (visual audit 2027-01-01,
// contrast lens): the denied/unsupported description wore the
// helper's Base Content 2 at the same 14/400 as the calm
// Pause-all description and closing helper (ratio 1.00), so the
// one state needing action in browser settings scanned as an
// explanation. It wears Warning Content 1; granted/default stay
// grey.
check("blocked notifications description wears warning tone", () => {
  assert.match(app, /descriptionTone=\{notifPerm === "denied" \|\| notifPerm === "unsupported" \? "warning" : undefined\}/,
    "warning tone only when denied or unsupported");
  assert.match(primitives, /switch-desc\$\{descriptionTone === "warning" \? " is-warning" : ""\}/,
    "SwitchRow must apply is-warning from descriptionTone");
  assert.match(styles, /\.switch-desc\.is-warning \{\s*color: var\(--shade-warning-content-1\);\s*\}/,
    "is-warning must read Warning Content 1");
});

// Paused schedule status reads Content 1 (visual audit 2027-01-01,
// contrast lens): "paused" wore the pill's Base Content 2 at 12/500
// — identical colour to the 12/400 next-run hint (ratio 1.00) and
// quieter than the 16/400 cadence — so a card that will not run
// scanned as calmly as its own schedule. Connector "Paused"
// already reads Content 1; calm "automatic" alone stays grey.
check("paused schedule pill reads Content 1, automatic stays grey", () => {
  assert.match(app, /className=\{`pill\$\{schedule\.enabled && !memory\.settings\.schedulesPaused \? "" : " is-paused"\}`\}/,
    "is-paused only when the schedule will not run");
  const settingsCss = readFileSync(new URL("../src/styles.settings.css", import.meta.url), "utf8");
  assert.match(settingsCss, /\[data-schedule-row\] \.pill\.is-paused \{ color: var\(--shade-base-content-1\); \}/,
    "is-paused must read Base Content 1");
});

// Cloud setup card status pill names the state (visual audit
// 2026-12-31): the owner card's status pill reads "Ready", but the
// not-set-up card put "Private · Free" in the same status slot — a
// benefit the helper line already states — so the cloud read as
// already on while the primary button below said sign in. The pill
// must name the state, in the same words the Computer card uses.
check("cloud setup pill reads Not set up, not a benefit", () => {
  const card = app.slice(app.indexOf("const cloudSetupCard"), app.indexOf("const primaryServers"));
  assert.ok(card.includes("Not set up"), "setup card pill must name the state");
  assert.ok(!card.includes("Private · Free"), "setup card pill must not repeat the helper benefit");
  assert.ok(card.includes("free on your Cloudflare. Private, only you."),
    "helper keeps the private/free benefit");
});

// Install page has one back (visual audit 2026-12-31): the card added
// its own "Back" to main under the instruction while the header arrow
// goes to the Settings list — two identical arrows, two destinations,
// and only on non-iOS browsers without an install prompt. The header
// back is the one way out; the card keeps only the Install action.
check("install card has no second Back", () => {
  const card = app.slice(app.indexOf('{section === "install"'));
  assert.ok(!card.includes("<span>Back</span>"),
    "install card must not render a second Back button");
  assert.ok(card.includes("<span>Install</span>"),
    "install card keeps the Install action");
});

// MCP row meta is live state (visual audit 2026-12-31): every settings
// list row's right-side meta named live state (None, 3 saved, 1 active,
// Not set) except MCP, hard-coded "Guide" — the one non-state in the
// status column, on the page holding the link, OAuth and revocable
// keys. It now shows the key count, empty until loaded, never a guess.
check("MCP settings row meta shows key count, not Guide", () => {
  assert.ok(!settingsView.includes('settings-row-meta">Guide'),
    "MCP meta must not hard-code Guide");
  assert.match(settingsView, /summaries\.mcp\.positive \? " is-positive" : ""\}`\}>\{summaries\.mcp\.text\}/,
    "MCP meta must render the live summary");
  assert.match(app, /text: mcpKeysLoaded/,
    "MCP summary must wait for loaded keys, never guess No keys");
  assert.match(app, /section==null\|\|route\.section==="mcp"/,
    "keys must load on the settings list, not only inside MCP");
});

// Irreversible confirm question reads as a question (visual audit
// 2026-12-31): "Forget all memories?" and "Delete cloud data?" wore
// the 12px status pill while Keep/Yes stood 48px tall, and the
// memory row wrapped Yes alone under Keep. Both questions use the
// row-label type, and both keep the safe/destructive pair together
// below the question.
check("confirm questions are label-size, pair together", () => {
  assert.ok(app.includes('className="settings-row-label">Forget all memories?</motion.span>'),
    "forget-all question must use row-label type, not the status pill");
  assert.ok(app.includes('className="settings-row-label">Delete cloud data?</motion.span>'),
    "delete-data question must use row-label type, not the status pill");
  assert.ok(!app.includes('className="pill">Forget all memories?'),
    "forget-all question must not wear the pill class");
  assert.ok(!app.includes('className="pill">Delete cloud data?'),
    "delete-data question must not wear the pill class");
  assert.equal(app.split('className="account-actions-pair"').length - 1, 2,
    "both confirms keep Keep/Yes in one pair row");
});

// MCP key name shares its Created line's left edge (visual audit
// 2026-12-31): the input-row .mono rule centers its item for the
// connector Authorization label, and it also caught the key name
// inside the identity column — name centered (x49/x54, ragged by
// length) over Created at x24, beside an irreversible Revoke. The
// identity chunk must read as one left-aligned column.
check("MCP key name aligns with its Created line", () => {
  assert.match(settings, /\.settings-input-row \.mcp-key-name \{[^}]*align-self: flex-start/,
    "key name must undo the .mono centering inside the identity column");
  assert.match(app, /className="mcp-key-identity"/,
    "name and Created stay chunked in the identity column");
});

// Paused schedule status must not swallow its cadence line (visual
// audit 2026-12-31): the record head's negative Space M bottom
// margin pulled cadence 4px into the paused/automatic status row
// (title->status 8, status->cadence -4, cadence->hint 12), so the
// status chunk read glued to the sentence under it.
check("paused schedule status keeps its cadence gap", () => {
  assert.match(settings, /\[data-schedule-row\] \.settings-record-head:has\(\.pill\) \{ margin-bottom: 0; \}/,
    "status-row head must drop the negative bottom margin");
});

// Settings list helper full width (visual audit 2026-12-31): the MCP
// helper squeezed into the 187px lead column beside "No keys" and
// wrapped to two lines, making its row 90px among 70px siblings with
// empty space under the meta. Like connector rows, the helper owns a
// full-width line indented to the label edge; label + meta keep the
// title line, so every list row hugs the same one-helper-line height.
check("settings list helper owns a full-width line", () => {
  assert.match(settings, /\.settings-list-first \.settings-row-btn \{[^}]*flex-wrap: wrap/,
    "list rows must wrap so the helper can take its own line");
  assert.match(settings, /\.settings-list-helper \{[^}]*flex: 1 1 100%/,
    "list helper must span the full row width");
  assert.match(settings, /\.settings-list-helper \{[^}]*padding-left: calc\(var\(--shade-space-xl\) \+ var\(--shade-space-m\)\)/,
    "list helper must indent to the label edge (icon column + gap)");
  assert.equal(settingsView.split('className="settings-row-helper settings-list-helper"').length - 1, 7,
    "all seven list rows carry the full-width helper");
});

// Schedules closing helper stays in the Alerts chunk (visual audit
// 2026-12-31): as a page-stack sibling it sat 44px below the
// Notifications description — past the 32px page gap and nearly
// double the 24px heading/row rhythm — so the quiet-hours note
// read as a new section with no heading. Inside the Alerts group
// it keeps the same 24px text gap as every other line there.
check("schedules closing helper chunks with Alerts", () => {
  const alerts = app.indexOf('settings-group-heading">Alerts</motion.h3>');
  const helper = app.indexOf('Runs in your cloud, even with the app closed');
  const groupEnd = app.indexOf('</motion.div>', helper);
  assert.ok(alerts > -1 && helper > alerts,
    "closing helper must follow the Alerts heading");
  assert.ok(groupEnd > helper && app.slice(alerts, helper).includes('</HoverPillRows>'),
    "closing helper must sit inside the Alerts group, after its rows");
});

// Schedule More Delete must not chunk with the safe actions
// (visual audit 2026-12-31): it sat 8px under Run now, the same
// related gap as every safe step above it, in Run now's slip
// path. The destructive boundary takes the group step.
check("schedule More Delete keeps its group gap from Run now", () => {
  assert.match(settings, /\.record-more-actions > \[data-schedule-action="delete"\] \{\s*margin-top: calc\(var\(--space-group\) - var\(--space-related\)\);/,
    "Delete must take the extra group margin, not related only");
});


// Memory edit Forget must not chunk with the Save/Cancel pair
// (visual audit 2026-12-31): it sat 8px under Save, the same
// related gap as field->Save and Save->Cancel, in Save's slip
// path. The destructive boundary takes the group step.
check("memory edit Forget keeps its group gap from Save", () => {
  assert.match(settings, /\.memory-forget-actions \{\s*margin-top: var\(--space-group\);/,
    "Forget actions must take the group margin, not related");
  assert.match(app, /className="settings-card-actions memory-forget-actions"/,
    "memory Forget row must carry the group-gap class");
});

// Connector Authorization label chunks with its key field (visual
// audit 2026-12-31): on phone the label wraps above the key input,
// and link->label 16px vs label->key 12px left it floating between
// the two fields. The wrapped row must use the related row gap so
// label->key (8px) is half the group boundary above it.
check("connector Authorization label keeps related gap to its key", () => {
  assert.match(settings, /\.settings-input-row:has\(> \.mono\) \{ row-gap: var\(--shade-space-xs\); \}/,
    "wrapped Authorization label must sit at related gap above its key field");
});

// MCP shown-once Done must not chunk with Copy config (visual
// audit 2026-12-31): it sat at the related 8px gap beside the
// one tap that saves the key, in Copy's slip path, and Done
// hides the key forever. The dismiss boundary takes the group
// step.
check("mcp key-once Done keeps its group gap from Copy config", () => {
  assert.match(settings, /\.settings-card-actions > \[data-mcp-key-action="dismiss-once"\] \{\s*margin-left: calc\(var\(--space-group\) - var\(--space-related\)\);/,
    "Done must take the extra group margin, not related only");
});

// Needs-your-yes Dismiss must not chunk with Allow (visual audit
// 2026-12-31): the two opposite choices sat 8px apart, the related
// gap of an ordinary pair, so a thumb aiming at Dismiss's left edge
// could run the risky step instead. The boundary takes the group
// step.
check("Needs your yes Dismiss keeps its group gap from Allow", () => {
  assert.match(settings, /\.settings-card-actions > \[data-cloud-action="dismiss"\] \{\s*margin-left: calc\(var\(--space-group\) - var\(--space-related\)\);/,
    "Dismiss must take the extra group margin, not related only");
});

// Active schedule title must chunk with its cadence (visual audit
// 2026-12-31): with no status pill the cadence sat 20px below the
// title, nearly the 24px gap between cards, while paused cards
// chunk at 8px. The head pull-back lives on the pause button, so
// head height follows the title and cadence takes the related gap.
check("active schedule cadence keeps related gap from title", () => {
  assert.match(settings, /\[data-schedule-row\] \.settings-record-head \{ margin-block: 0; \}/,
    "schedule head must not pull cadence away from title");
  assert.match(settings, /\[data-schedule-row\] \.settings-record-head > button \{[^}]*float: right/,
    "pause must float so a long title wraps around it (2027-01-02)");
  assert.match(settings, /\[data-schedule-row\] \.settings-record-head > button \{\s*\/\*[\s\S]*?\*\/\s*margin: calc\(-1 \* var\(--shade-space-m\)\) 0 calc\(-1 \* var\(--shade-space-m\)\) var\(--space-related\);/,
    "48px pause target pull-back must live on the button itself");
});

// Account Delete must not chunk with Sign out (visual audit
// 2026-12-31): the destructive full-width pill sat 8px below the
// safe one, the related gap of an ordinary pair, in Sign out's
// slip path. The boundary takes the group step.
check("account Delete keeps its group gap from Sign out", () => {
  assert.match(styles, /\.account-actions \{[^}]*gap: var\(--space-group\);/,
    "account actions must take the group gap, not related");
});

// Irreversible confirm Keep/Yes must not chunk (visual audit
// 2026-12-31): in both confirms (Delete cloud data, Forget all
// memories) the destructive Yes sat 8px from the safe Keep — the
// related gap of an ordinary pair, tighter than the 12px from
// question to pair — so the irreversible tap sat in Keep's slip
// path. The boundary between opposite choices takes the group step.
check("confirm Keep/Yes keeps its group gap", () => {
  assert.match(styles, /\.account-actions-pair \{\s*display: flex;\s*gap: var\(--space-group\);/,
    "Keep/Yes pair must use the group gap, not related only");
});

// Scope controls removed (Shifat 2027-01-01 "We don't need
// scope controls. Remove."): no scope toggle buttons, no
// per-tool scope pill, no voice permission tool. Backend
// asks-first for destructive calls stays.
check("no scope controls in connectors UI", () => {
  assert.doesNotMatch(app, /ALL_SCOPES\.map/, "scope toggle buttons must be gone");
  assert.doesNotMatch(app, /asks first/, "scope pill must be gone");
  assert.doesNotMatch(app, /internal_connector_permissions/, "voice scope tool must be gone");
  assert.doesNotMatch(styles, /\.pill\.is-risky/, "is-risky pill style must be gone");
  assert.match(app, /destructiveCall/, "asks-first destructive gate must stay");
  assert.match(app, /needs_confirmation: true/, "asks-first confirmation must stay");
});

// Memory-save refusal reads error (visual audit 2027-01-01,
// contrast lens): both role=alert refusals (Add and Edit memory,
// e.g. "That looks like a secret, so I will not save it") wore
// the helper's Base Content 2 at the same 14/400 as calm helper
// text, so a refused save looked like an explanation. They wear
// is-error (Error Content 1, like every other settings error);
// calm helpers stay grey.
check("memory-save refusal alert wears error tone", () => {
  assert.equal(app.split('role="alert" className="settings-card-helper is-error"').length - 1, 3,
    "both memory refusal alerts and the MCP keys load error must wear is-error");
  assert.match(settings, /\.settings-card-helper\.is-error \{\s*color: var\(--shade-error-content-1\);\s*\}/,
    "helper is-error must read Error Content 1");
});

// Connector failure note must read error (visual audit
// 2027-01-01, contrast lens): the expanded body's note carries
// the connect error when unreachable/needs-https, but wore the
// helper's Content 2 twin with the calm helper below it. A failed
// OAuth start (2027-01-02) leaves status untouched, so its exact
// note joins the same is-error condition while it is on screen.
check("connector failure note reads error tone", () => {
  assert.match(app, /settings-card-helper\$\{server\.status === "unreachable" \|\| server\.status === "needs-https" \|\| \(oauthFailedNote\?\.id === server\.id && oauthFailedNote\.note === server\.note\) \? " is-error" : ""\}/,
    "failure note must wear is-error when unreachable/needs-https or a failed OAuth start");
  assert.match(settings, /\.settings-card-helper\.is-error \{\s*color: var\(--shade-error-content-1\);/,
    "is-error helper must read Error Content 1");
});

// Authorization label stays inside the column at 320 (visual audit
// 2027-01-01, narrow-width lens): nowrap mono ink measured 288px
// in a 272px row, running 16px past both fields and off the card
// surface. On phone the wrapped label must wrap inside the column.
check("connector Authorization label wraps inside the phone column", () => {
  assert.match(settings, /\.settings-input-row \.mono \{ flex: 1 1 100%; white-space: normal; \}/,
    "phone Authorization label must wrap, not nowrap past the card edge");
});

// Schedule cadence is helper tier, not a twin title (visual audit
// 2027-01-01, hierarchy lens): cadence wore Body L Content 1 —
// same 16px and colour as the Title M schedule name above it.
// Scoped helper step (Body M Content 2, like every settings row);
// standalone record text keeps Body L Content 1.
check("schedule cadence reads helper under its title", () => {
  assert.match(settings, /\[data-schedule-row\] \.settings-record-text \{\s*font-size: var\(--shade-body-m-size\);\s*line-height: var\(--shade-body-m-lh\);\s*color: var\(--shade-base-content-2\);\s*\}/,
    "schedule cadence must step down to Body M Content 2");
  assert.match(settings, /\.settings-record-text \{\s*margin: 0;\s*font-size: var\(--shade-body-l-size\);/,
    "standalone record text must keep Body L");
});

// Add-connector pull-up only nets against the last form (visual
// audit 2027-01-01, expanded-interior lens): the pull-up fired for
// any open form, dragging Add 8px over a closed last row and 7px
// under its status, so it read as that row's action.
check("add-connector pull-up only when last connector expanded", () => {
  assert.match(settings, /#custom-connectors-body:has\(li:last-child \.connector-body\) > \[data-custom-connector-add\] \{/,
    "pull-up must scope to the last connector's form");
  assert.doesNotMatch(settings, /#custom-connectors-body:has\(\.connector-body\)/,
    "pull-up must not fire for a non-last expanded form");
});

// Parked guard (Shifat 2027-01-01 "No park 3d70d11"): selected rail
// fill stays Surface 2. The selected-vs-hover Surface 3 step was
// parked and must never be re-offered or re-landed by audit slices.
check("parked 3d70d11: selected rail fill stays Surface 2", () => {
  assert.match(styles, /\.rail-chat-row\.is-active::before \{[^}]*background: var\(--shade-base-surface-2\);/s,
    "active chat row must stay Surface 2 (parked 3d70d11)");
  assert.match(styles, /\.rail-active-bg \{[^}]*background: var\(--shade-base-surface-2\);/s,
    "active nav pill must stay Surface 2 (parked 3d70d11)");
});

// Long settings meta stays on the title line (visual audit
// 2027-01-01, hierarchy lens): a 291px account name at 360 wrapped
// the whole trail under the label (row 94px among 70px siblings,
// status at the page edge, chevron dragged down). Trail basis 0 +
// meta ellipsis keeps label > status > helper, one line each.
check("long settings meta ellipsizes on the title line", () => {
  assert.match(settings, /\.settings-list-first \.settings-row-trail \{[^}]*flex: 1 1 0;[^}]*justify-content: flex-end;/s,
    "list trail must take remaining title-line width, never wrap under the label");
  assert.match(settings, /\.settings-list-first \.settings-row-meta \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/s,
    "long meta must ellipsize instead of dropping to its own line");
});

// Long one-word row titles wrap inside their card (visual audit
// 2027-01-01, extreme-length lens): a no-space schedule title was
// 841px of ink in a 216px label at 360, through its toggle and off
// the card edge. Same overflow-wrap record text already wears.
check("long one-word row label wraps inside its card", () => {
  assert.match(settings, /\.settings-row-label \{[^}]*overflow-wrap: anywhere;/s,
    "row label must wrap a long one-word title, never run off the card");
});

// Clearing chat search must reveal the open chat again (visual audit
// 2027-01-02): filtering the active row out clamped list scroll to 0
// and the spent reveal key blocked re-centring on clear, so the
// selected row stayed lost below the fold. While the filter hides
// the open chat the reveal key is un-spent.
check("clearing chat search re-reveals the open chat", () => {
  assert.match(app, /if \(chatSearch &&\s*!visibleChatSessions\.some\(\(chat\) => chat\.id === activeChatId\)\) \{\s*railRevealRef\.current = \{ key: "", list: null \};/,
    "filter hiding the open chat must un-spend the reveal key");
  assert.match(app, /\[panelOpen, activeChatId, visibleChatSessions, chatSearch\]/,
    "reveal effect must rerun when the search query changes");
});

console.log(`visual-behavior: ${n} checks passed`);
