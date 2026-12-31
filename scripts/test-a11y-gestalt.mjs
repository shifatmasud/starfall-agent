/**
 * A11y + Gestalt guard (2026-12-29): landmarks/skip link, disclosure
 * aria-controls wiring, native accordion button, >=48 switch hit area,
 * select listbox SR wiring, one h1, Content-3 borders only, and no
 * card-in-card double inset in the nested accordion body.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const accordion = read("src/components/core/Accordion.tsx");
const toggle = read("src/components/core/Toggle.tsx");
const segmented = read("src/components/core/SegmentedTab.tsx");
const select = read("src/components/core/Select.tsx");
const textarea = read("src/components/core/TextArea.tsx");
const button = read("src/components/core/Button.tsx");
const greeting = read("src/components/HomeGreeting.tsx");
const css = read("src/styles.css") + read("src/styles.settings.css");

// Skip link + main landmark target (hash routing: focus by hand).
assert.match(app, /className="skip-link"/, "skip link present");
assert.match(app, /id="main-content"/, "main landmark id");
assert.match(css, /\.skip-link:focus/, "skip link reveals on focus");

// Every disclosure names the region it controls.
for (const id of ["rail-chat-search", "custom-connectors-body", "add-memory-body"]) {
  assert.ok(app.includes(`aria-controls="${id}"`), `aria-controls ${id}`);
  assert.ok(app.includes(`id="${id}"`), `region id ${id}`);
}
assert.match(app, /aria-controls=\{`connector-body-\$\{server\.id\}`\}/, "connector aria-controls");
assert.match(app, /id=\{`connector-body-\$\{server\.id\}`\}/, "connector region id");

// Accordion: native button (keyboard + SR free), controls its body,
// decorative icon hidden, body inset = header inset (one level).
assert.match(accordion, /<button\s+type="button"\s+aria-expanded=\{isOpen\}\s+aria-controls=\{bodyId\}/, "native accordion button");
assert.doesNotMatch(accordion, /role="button"/, "no div-button");
assert.match(accordion, /aria-hidden="true"/, "plus icon hidden");
assert.match(accordion, /padding: `0 \$\{theme\.space\['Space\.L'\]\}/, "body aligns with header inset");
assert.doesNotMatch(accordion, /margin: `0 \$\{theme\.space\['Space\.L'\]\}/, "no stacked body margin level");

// Toggle: 48 hit area, exact 40x24 visual track unchanged.
assert.match(toggle, /minWidth: theme\.space\['Space\.5XL'\]/, "switch hit width 48");
assert.match(toggle, /minHeight: theme\.space\['Space\.5XL'\]/, "switch hit height 48");
assert.match(toggle, /width: ComponentSize\.Toggle\.Width/, "visual track width exact");
assert.match(toggle, /height: ComponentSize\.Toggle\.Height/, "visual track height exact");
assert.match(toggle, /role="switch"/, "switch role");
assert.match(toggle, /aria-checked=\{isOn\}/, "switch checked state");

// Select: listbox/options wired for SR, trigger announces its value.
assert.match(select, /aria-controls=\{`\$\{instanceId\}-listbox`\}/, "select aria-controls");
assert.match(select, /aria-activedescendant=/, "select activedescendant");
assert.match(select, /id=\{`\$\{instanceId\}-option-\$\{idx\}`\}/, "option ids");
assert.match(select, /aria-label=\{`\$\{ariaLabel \?\? label \?\? 'Select'\}: \$\{currentLabel\}`\}/, "trigger announces value");

// One h1: shell owns it, greeting is display text.
assert.doesNotMatch(greeting, /<motion\.h1/, "greeting is not a second h1");
assert.match(app, /<h1 className="sr-only">Starfall<\/h1>/, "shell h1");

// Gestalt borders: Content 3 only in consumer CSS (focus ring exempt).
assert.doesNotMatch(css, /border-1px-content2/, "no Content-2 borders");
assert.match(css, /border-1px-content3/, "Content-3 borders used");

// Tab container div Base Surface[3] (2026-12-29). Switch off-track
// Base Surface[4] (Shifat 2026-12-31: another base surface color to
// fix light mode, Surface[3] was 1.21:1 and vanished).
assert.match(segmented, /backgroundColor: theme\.Color\.Base\.Surface\[3\]/, "tab container Surface3");
assert.match(toggle, /backgroundColor: theme\.Color\.Base\.Surface\[4\]/, "toggle off-track Surface4 visible light");
assert.match(app, /ariaLabel="Theme" layoutId="theme"/, "theme segmented present");

// Sign out / Delete account CTAs: canonical Button exact, pill shape
// (Button default Radius.Full), no bespoke radius/class/typography.
assert.match(app, /label="Sign out"/, "sign out canonical label");
assert.match(app, /label="Delete account data"/, "delete canonical label");
assert.doesNotMatch(app, /account-action-btn/, "no bespoke account CTA class");
assert.doesNotMatch(css, /\.account-action-btn/, "no bespoke account CTA CSS");

// Delete-confirm pair: no fullWidth inside the row pair. Button
// fullWidth is width:100% + flex:none, so two in a flex row push the
// second off-screen (2026-12-30 audit: "Yes, delete" left 344/right
// 656 at 360px, unreachable). Auto width, same as Forget-all confirm.
const pairStarts = [...app.matchAll(/className="account-actions-pair"/g)].map((m) => m.index);
assert.ok(pairStarts.length >= 2, "both confirm pairs present (Memory + Account)");
const pairBlocks = pairStarts.map((s) => app.slice(s, app.indexOf("</motion.div>", s)));
for (const block of pairBlocks) assert.doesNotMatch(block, /fullWidth/, "no fullWidth in confirm pair");
assert.ok(pairBlocks.some((b) => /Yes, delete/.test(b)), "delete confirm action present");
assert.ok(pairBlocks.some((b) => /Yes, forget all/.test(b)), "forget confirm action present");

// Visible keyboard focus: segmented tabs + select trigger must not
// suppress the outline inline — it overrides the global
// :focus-visible 2px token ring and made focus invisible on all 16
// key-page tabs (2026-12-30 audit, measured outline none/shadow none).
assert.doesNotMatch(segmented, /outline: 'none'/, "segmented focus ring not suppressed");
assert.doesNotMatch(select, /outline: 'none'/, "select focus ring not suppressed");
assert.match(css, /:focus-visible \{\s*outline: var\(--shade-outline-2px-focus\)/, "global focus ring token present");
// Same for TextArea: inline outline none with no replacement border
// made focus invisible in the custom headers field (2026-12-30 audit,
// measured outline none / shadow none while focused).
assert.doesNotMatch(textarea, /outline: 'none'/, "textarea focus ring not suppressed");

// Card sizing law (Shifat 2026-12-30): every card width 100% of its
// column (margin-bleed cards compensate inline margins in the calc),
// height auto hugging contents, flex none so a column parent can never
// stretch/shrink the height. No width caps (auth was 336px = 26.9% at
// 1280px, GenUI was capped at bubble-max).
const settingsCss = read("src/styles.settings.css");
const cardBlock = (src, sel) => {
  const i = src.indexOf("\n" + sel + " {");
  assert.ok(i > -1, sel + " present");
  return src.slice(i, src.indexOf("}", i));
};
for (const [src, sel] of [
  [settingsCss, ".settings-card"], [settingsCss, ".settings-expandable-card"],
  [settingsCss, ".settings-disclosure"], [settingsCss, ".settings-record-item"],
  [css, ".confirm-bar"], [css, ".genui-card"], [css, ".key-card"],
]) {
  const b = cardBlock(src, sel);
  assert.match(b, /width: (100%|calc\(100% [+-])/, sel + " width 100%");
  assert.match(b, /height: auto/, sel + " height hugs contents");
  assert.doesNotMatch(b, /width: min\(/, sel + " no width cap");
  assert.doesNotMatch(b, /(?<!line-)(min-|max-)?height: (?!auto)/, sel + " no fixed height");
  assert.match(b, /overflow: visible/, sel + " overflow visible, custom border zero clipping");
}
assert.match(css, /\.auth-gate-card\{width:100%;height:auto/, "auth card width 100% height auto");
assert.match(accordion, /width: '100%',\s+height: 'auto'/, "accordion card width 100% height auto");

// Custom border law (Shifat 2026-12-30): never CSS border; Theme
// getBorder1px inset ring only — all sides same, zero clipping.
const tokens = read("src/designTokens.js");
assert.match(tokens, /boxShadow: `inset 0 0 0 1px \$\{color\}`/, "getBorder1px inset ring");
assert.doesNotMatch(tokens, /0 0 1px 0px/, "no outer glow half to clip");
assert.match(textarea, /theme\.border\.getBorder1px/, "textarea resting custom border");

// Overflow-visible law (Shifat 2026-12-30 clipping hunt): layout
// containers never clip — focus rings, state layers, glow and custom
// borders bleed instead of flat-clipping. Intentional hidden stays
// only where clipping IS the design: ellipsis labels, avatar crop,
// SwapText mask, State/Ripple/Success radius clip, toggle track clip
// reveal, PageRipple, sr-only, html/body viewport guard, scrollers
// (overflow-x hidden + bleed compensation; visible would compute to
// auto and grow a horizontal scrollbar), accordion mid-animation.
for (const sel of [".shell", ".rail", ".main-stage", ".attach-chip",
  ".app", ".stage-canvas", ".thread", ".toast-stack", ".toast",
  ".composer-wrap", ".page-stage", ".settings-hover-group",
  ".rail-chats", ".attach-strip", ".output-list"]) {
  const b = cardBlock(css, sel);
  assert.match(b, /overflow: visible/, sel + " overflow visible, zero clipping");
  assert.doesNotMatch(b, /overflow(-x|-y)?: (hidden|clip)/, sel + " never clips");
}
assert.match(css, /\.auth-gate-card\{[^}]*overflow:visible/, "auth card overflow visible");
assert.match(css, /\.rail-chat-list \{[^}]*margin-inline: calc\(-1 \* var\(--shade-space-s\)\);\s+padding-inline: var\(--shade-space-s\)/,
  "rail list bleed compensation, clip edge at rail edge");
assert.match(button, /overflow: 'visible'/, "button root overflow visible");
assert.match(select, /zIndex: 1000,[\s\S]{0,200}overflow: 'visible'/, "select overlay overflow visible");

console.log("test-a11y-gestalt: ok");
