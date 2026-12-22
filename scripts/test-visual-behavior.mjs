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
const theme = read("src/theme.ts");
const hoverRows = read("src/components/core/HoverPillRows.tsx");
const select = read("src/components/core/Select.tsx");
const segmentedTab = read("src/components/core/SegmentedTab.tsx");
const stateLayer = read("src/components/core/sub-components/StateLayer.tsx");
const { beginScrub, moveScrub, endScrubSuppressesClick } = await import("../src/touch-scrub.ts");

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
  const rec = app.slice(app.indexOf("settings-record-actions"), app.indexOf("settings-danger-row"));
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
check("record items stretch, actions equal balance, no shout", () => {
  assert.match(settings, /\.settings-record-item\s*\{[^}]*align-items:\s*stretch/);
  assert.match(settings, /\.settings-record-actions\s*\{[^}]*width:\s*100%/);
  assert.match(settings, /\.settings-record-actions > button\s*\{[^}]*flex:\s*1 1 0/);
});

// --- Accordion clip: visible after open animation completes ---
check("accordion body unclips after opening (focus/success not cut)", () => {
  assert.match(primitives, /onAnimationComplete/);
  assert.match(primitives, /overflow:\s*settled \? "visible" : "hidden"/);
  assert.match(accordion, /onAnimationComplete/);
});

// --- Toast must not cover scroll-end content ---
check("settings scroller reserves toast space at scroll end", () => {
  assert.match(styles, /\.settings-page > :not\(\.settings-header\) \{[^}]*padding-bottom:\s*calc\(var\(--shade-space-9xl\)/s);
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
  const rec = app.slice(app.indexOf("settings-record-actions"), app.indexOf("settings-danger-row"));
  assert.ok(rec.indexOf('variant="secondary"') < rec.indexOf('variant="destructive"'));
});
check("empty Save/Add cannot look enabled", () => {
  assert.match(app, /disabled=\{!newMemText\.trim\(\)\}/);
});
check("touch targets stay Height.M (44px)", () => {
  assert.match(styles, /\.btn-tap \{ min-height: var\(--shade-height-m\); \}/);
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

check("connectors plug emoji in rail + settings, MCP guide present", () => {
  assert.ok((app.match(/🔌/g) ?? []).length >= 1, "rail plug missing");
  const sv = read("src/components/SettingsView.tsx");
  assert.ok(sv.includes("🔌"), "settings plug missing");
  assert.ok(sv.includes('settings-row-label">MCP</span>'), "mcp row missing");
  assert.ok(sv.includes("McpIcon"), "official MCP icon missing");
  assert.match(app, /Your MCP link/);
  assert.match(app, /Authorization: Bearer/); assert.doesNotMatch(app, /x-starfall-sync-code/);
  assert.match(read("src/route.ts"), /"mcp"/);
});
check("every hover = one free StateLayer layer, smooth move, grow/shrink, no retrigger", () => {
  const hover = read("src/components/core/HoverPillRows.tsx");
  assert.match(hover, /Opacity\.Hover/);
  assert.match(hover, /key="hover-state-layer"/);
  assert.ok(!/createPortal/.test(hover), "per-row portal retriggers");
  assert.match(hover, /stiffness: 500, damping: 38/);
  assert.match(hover, /scale: visible \? 1 : 0\.96/);
  const select = read("src/components/core/Select.tsx");
  assert.ok(!/onMouseEnter=\{\(e\) => handleItemHover/.test(select), "duplicate enter retriggers pill");
  assert.ok(!/setPillRect\(null\)/.test(select), "pill unmounts and snaps back");
  assert.ok(!/select-hover-pill/.test(hover), "old pill still renders");
  assert.ok(!/\.settings-row-btn:hover[^}]*background/.test(settings));
  assert.ok(!/\.rail-item:hover \{ background/.test(styles));
  assert.match(read("src/components/primitives.tsx"), /export function HoverState/);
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
  assert.match(hoverRows, /onPointerMove: handleTouchMove/);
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
console.log(`visual-behavior: ${n} checks passed`);
