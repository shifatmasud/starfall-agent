// Proximity grouping scale (2026-12-24, same ladder as DroidPod/
// BrowserPod): label->content XS/S, within a group M, between
// groups/cards XL — Shade Space tokens only. Locks the measured
// inversions this fixed: heading->row text (24) was tighter than
// row->row text (32) which nearly matched group separation (48);
// record cards sat S apart inside L padding; disclosure/subblock
// spacing double-counted (M + M voids).
import assert from "node:assert";
import { readFileSync } from "node:fs";

const settings = readFileSync("src/styles.settings.css", "utf8");
const styles = readFileSync("src/styles.css", "utf8");
const rule = (css, sel) => {
  const m = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\{([^}]*)\\}"));
  assert.ok(m, `missing rule ${sel}`);
  return m[1];
};

// Ladder 24/24/52: heading->row equals helper->next-row optically
// (both 14/20 -> 16/24, Shifat 2026-12-24), group break 2.17x.
// Groups 3XL, detail sections 2XL, group gap M + row inset M = 24.
assert.match(rule(settings, ".settings-groups"), /gap: var\(--shade-space-3xl\)/);
assert.match(rule(settings, ".settings-detail-stack"), /gap: var\(--shade-space-2xl\)/);
assert.match(rule(settings, ".settings-group"), /gap: var\(--shade-space-m\);/);
// Row vertical inset M: row text 24px apart, inside group separation.
assert.match(settings, /\.settings-row-btn,\n\.settings-choice-row,\n\.settings-disclosure-trigger \{[^}]*padding: var\(--shade-space-m\);/s);
// Card title/helper hug at S; actions separate by XS more (net M).
assert.match(settings, /\.settings-card \{[^}]*gap: var\(--shade-space-s\);/s);
assert.match(rule(settings, ".settings-card-actions"), /margin-top: var\(--shade-space-xs\)/);
// No double-counted void after a disclosure header or into a subblock.
// Inline M cancels the expandable card's negative margin (full-area
// StateLayer covers trigger padding; body content stays on page edge).
assert.match(rule(settings, ".settings-disclosure-body"), /padding: var\(--shade-space-xs\) var\(--shade-space-m\) 0/);
assert.match(rule(settings, ".settings-subblock"), /padding-top: var\(--shade-space-s\)/);
// Record cards: XL between cards, never tighter than card padding.
assert.match(settings, /\.settings-record-item \+ \.settings-record-item \{ margin-top: var\(--shade-space-xl\); \}/);
// AI selector rows separate at L, label->control stays XS.
assert.match(settings, /\.ai-settings \{[^}]*gap: var\(--shade-space-l\)/);
// Sidebar nav Gestalt tight proximity (Shifat 2026-12-29): label
// L above / XS below — label->item text 18 binds tightest,
// item->item text 28 (48px touch rows, no flex gap), item->next
// label text 30 is the largest gap. Old 3XL/M floated labels
// (26/28/54) and read loose in his screenshot.
assert.match(styles, /\n\.rail-nav-label \{[^}]*margin-top: var\(--shade-space-l\);[^}]*margin-bottom: var\(--shade-space-xs\);/s);
// first-of-type: hover StateLayer span mounts as first child and
// must not strip the first label's margin-0 (nav jump on hover).
assert.match(rule(styles, ".rail-nav-label:first-of-type"), /margin-top: 0/);
assert.doesNotMatch(styles, /\.rail-nav-label:first-child/);
assert.doesNotMatch(rule(styles, ".rail-nav"), /gap:/);
assert.doesNotMatch(rule(styles, ".rail-chat-list"), /gap:/);
assert.match(rule(styles, ".rail-chat-group"), /margin: var\(--shade-space-3xl\) 0 var\(--shade-space-m\)/);
assert.match(rule(styles, ".rail-chats-label"), /margin-top: var\(--shade-space-m\);[^}]*margin-bottom: var\(--shade-space-m\)/s);
// Paired actions at S, inside the XL group separation.
assert.match(rule(styles, ".account-actions"), /gap: var\(--shade-space-s\)/);
assert.match(rule(styles, ".account-actions-pair"), /gap: var\(--shade-space-s\)/);
// Sidebar +/search pair (Shifat 2026-12-29): 48px touch boxes around
// 20px glyphs must not double-count invisible padding — negative
// Space M gap puts glyphs Space L apart (proximity group), while
// each icon button keeps its 48x48 Space 5XL floor.
assert.match(rule(styles, ".rail-chat-actions"), /gap:0/);
assert.match(styles, /\.rail-chat-actions \.rail-icon-btn \+ \.rail-icon-btn \{ margin-left:calc\(-1 \* var\(--shade-space-m\)\); \}/);
assert.match(styles, /\n\.rail-icon-btn \{[^}]*min-width:var\(--shade-space-5xl\); min-height:var\(--shade-space-5xl\)/);

console.log("proximity scale ok");
