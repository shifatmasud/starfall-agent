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
assert.match(rule(settings, ".settings-detail-stack"), /gap: var\(--space-page\)/);
assert.match(rule(settings, ".settings-group"), /gap: var\(--shade-space-m\);/);
// Row vertical inset M: row text 24px apart, inside group separation.
assert.match(settings, /\.settings-row-btn,\n\.settings-choice-row,\n\.settings-disclosure-trigger \{[^}]*padding: var\(--shade-space-m\);/s);
// Card title/helper hug at S; actions separate by XS more (net M).
assert.match(settings, /\.settings-card \{[^}]*gap: var\(--shade-space-s\);/s);
assert.match(rule(settings, ".settings-card-actions"), /margin-top: var\(--space-related\)/);
// No double-counted void after a disclosure header or into a subblock.
// Inline M cancels the expandable card's negative margin (full-area
// StateLayer covers trigger padding; body content stays on page edge).
// Bottom M (2026-12-30): last control keeps Space M inset, never flush/clipped.
assert.match(rule(settings, ".settings-disclosure-body"), /padding: var\(--shade-space-xs\) var\(--shade-space-m\) var\(--shade-space-m\);/);
// Base subblock rule anchored to line start: scoped subblock rules
// (connector body, Custom tail) sit earlier/later in the file and
// the unanchored rule() match would read those instead.
const baseSubblock = settings.match(/\n\.settings-subblock \{([^}]*)\}/)[1];
assert.match(baseSubblock, /padding-top: var\(--shade-space-s\)/);
// Subblock lines (connector setup steps, For builders title/helper)
// separate at S, never XS: 4px between steps read as one paragraph
// wall against the 20px line pitch inside a step (2026-12-31).
assert.match(baseSubblock, /gap: var\(--shade-space-s\);/);
// For builders is inside the Custom accordion: its text takes the
// body label edge (icon column), never the page edge where the
// closing note sits, so the two never chunk as one section
// (visual audit 2027-01-02).
assert.match(rule(settings, ".connector-tail-custom .settings-subblock"),
  /padding-left: calc\(var\(--shade-space-xl\) \+ var\(--shade-space-m\)\);/);
// Record cards: XL between cards, never tighter than card padding.
assert.match(settings, /\.settings-record-item \+ \.settings-record-item \{ margin-top: var\(--space-section\); \}/);
// Record head: the 48px edit hit box must not inflate the label row
// (label was 28px from card top, 20px from its text vs XL between
// cards). Negative Space M keeps the target, label hugs its text.
assert.match(rule(settings, ".settings-record-head:has(> button)"),
  /margin-block: calc\(-1 \* var\(--shade-space-m\)\)/);
// Schedule head chunk (2026-12-31, wrap 2027-01-02): title +
// cadence/status one left chunk, pause/resume fixed top-right —
// never space-between scatter (status floated 188px from its title
// on desktop; long titles pushed pause 56px down on phone). The
// pause button floats so a long title wraps around it and takes
// the full card measure below the icon, instead of a 136px column
// beside empty space at 280px (5 lines -> 4).
assert.match(rule(settings, "[data-schedule-row] .settings-record-head"), /display: block/);
assert.match(rule(settings, "[data-schedule-row] .settings-record-head .pill"), /margin-top: var\(--space-related\)/);
assert.match(rule(settings, "[data-schedule-row] .settings-record-head > button"), /float: right/);
// AI selector rows separate at L, label->control stays XS.
assert.match(settings, /\.ai-settings \{[^}]*gap: var\(--shade-space-l\)/);
// First AI selector group (visual audit 2027-01-01): Gemini model
// sat the related 8px below Save/Get free key while Voice,
// Thinking, Creativity and reply length each take group 16 below
// the control above — the first group chunked with the key
// actions. Extra margin nets group 16 at its top boundary too.
assert.match(rule(settings, ".ai-settings"),
  /margin-top: calc\(var\(--space-group\) - var\(--space-related\)\);/);
// Sidebar nav one clean list (Shifat 2026-12-29): no group labels,
// no group breaks — item->item text 12 throughout (32px pitch, 48px hit,
// no flex gap), so proximity reads as one list, never groups.
assert.doesNotMatch(styles, /\.rail-nav-label/);
assert.doesNotMatch(rule(styles, ".rail-nav"), /gap:/);
assert.doesNotMatch(rule(styles, ".rail-chat-list"), /gap:/);
assert.doesNotMatch(styles, /\.rail-chat-group|\.rail-chats-label/);
// Account actions: safe Sign out and destructive Delete take the
// group step, and so does the Keep/Yes confirm pair inside —
// opposite choices never take the related gap (2026-12-31).
assert.match(rule(styles, ".account-actions"), /gap: var\(--space-group\)/);
assert.match(rule(styles, ".account-actions-pair"), /gap: var\(--space-group\)/);
// Confirm question chunk (2027-01-01): question->pair was 12px, on
// no ladder step and only 1.33x tighter than the Keep->Yes slip
// boundary. The question is the pair's label: related 8 above,
// group 16 between opposite choices (2x contrast).
assert.match(rule(styles, ".account-confirm-row"), /gap: var\(--space-related\)/);
// Sidebar +/search pair (Shifat 2026-12-29): 48px touch boxes around
// 20px glyphs must not double-count invisible padding — negative
// Space M gap puts glyphs Space L apart (proximity group).
// The rule targeted .rail-icon-btn, a class the zero-override
// Button never renders, so glyphs measured 28px apart instead of
// Space L (visual audit 2027-01-01); it now targets the buttons
// themselves and the dead class rule is gone.
assert.match(rule(styles, ".rail-chat-actions"), /gap:0/);
assert.match(styles, /\.rail-chat-actions > button \+ button \{ margin-left:calc\(-1 \* var\(--shade-space-m\)\); \}/);
assert.doesNotMatch(styles, /\.rail-icon-btn\s*[,{]/);

// Even tighter sidebar (Shifat 2026-12-29): Space S rail gutter, one 20px
// inset column (S+M) for logo/Chat/chat names/nav icons, icon->label
// Space S, section margins XS/2XS, controls gap 0.
assert.match(rule(styles, ".rail"), /calc\(var\(--shade-space-xs\) \+ env\(safe-area-inset-top\)\)\s+var\(--shade-space-s\)\s+calc\(var\(--shade-space-s\) \+ env\(safe-area-inset-bottom\)\)/);
assert.match(styles, /\.rail \{[^}]*padding: var\(--shade-space-s\);/s);
assert.match(rule(styles, ".rail-head"), /padding: 0 0 0 var\(--shade-space-m\);/);
assert.match(rule(styles, ".rail-chat-head"), /margin-top:var\(--shade-space-xs\); padding:0 0 0 var\(--shade-space-m\);/);
assert.match(styles, /\n\.rail-item \{[^}]*gap: var\(--shade-space-s\);[^}]*min-height: var\(--shade-space-5xl\);[^}]*padding: 0 var\(--shade-space-m\);/s);
assert.match(styles, /\n\.rail-chat-open \{[^}]*gap: var\(--shade-space-s\);[^}]*min-height: var\(--shade-space-5xl\);[^}]*padding: 0 var\(--shade-space-m\);/s);
assert.match(rule(styles, ".rail-chat-list"), /margin-top: 0;/);
assert.match(rule(styles, ".rail-controls"), /gap: 0;/);

// No-gap rows, honest pitch Space 5XL (48, approved 2026-12-30):
// hover/active pill fills full row, no invisible hit extension
// (it shifted the tap boundary into the row below).
assert.doesNotMatch(styles, /\.rail-item::after/);
assert.match(styles, /\.rail-active-bg \{[^}]*top: 0; bottom: 0;/s);
assert.doesNotMatch(styles, /pillInsetY/);
// Empty connector actions (2026-12-31): no Connect/OAuth button yet
// must not leave a 20px void pushing "Custom headers" 32px from its
// form, closer to the next connector (24px) than to its own group.
assert.match(rule(settings, ".connector-actions:not(:has(button))"), /display: none/);
// Add custom connector (2026-12-31): with a form expanded it sat
// 44px below "Custom headers" and 20px above "For builders",
// chunking with the builders note. Pull-up nets group 16 above,
// XS margin nets section 24 below; last-expanded-form scope
// only (2027-01-01: any-form scope dragged Add over a closed last row).
assert.match(rule(settings, "#custom-connectors-body:has(li:last-child .connector-body) > [data-custom-connector-add]"),
  /margin-top: calc\(var\(--space-related\) - var\(--shade-space-m\) - var\(--shade-space-l\)\)/);
assert.match(rule(settings, "#custom-connectors-body:has(li:last-child .connector-body) > [data-custom-connector-add]"),
  /margin-bottom: var\(--shade-space-xs\)/);
// For builders boundary (2027-01-01): with no form expanded the XS
// margin was missing, so "For builders" sat 20px under Add (body
// gap M + subblock padding S, off-ladder) vs the section 24px with
// a form expanded. The XS margin holds in both states.
assert.match(rule(settings, "#custom-connectors-body > [data-custom-connector-add]"),
  /margin-bottom: var\(--shade-space-xs\)/);

// Destructive Disconnect boundary (visual audit 2026-12-31):
// connector Pause|Disconnect and ChatGPT Manage usage|Disconnect
// take the group step, like every other destructive boundary.
// Upsy Test connection|Disconnect (2027-01-01) was the last
// connected Disconnect at the related 8px: its button carries the
// same data hook so the group-step rule reaches it too.
assert.match(settings, /\.settings-card-actions > \[data-connector-action="disconnect"\],\n\.settings-card-actions > \[data-chatgpt-action="disconnect"\] \{[^}]*margin-left: calc\(var\(--space-group\) - var\(--space-related\)\);/s);
assert.match(readFileSync("src/components/SettingsView.tsx", "utf8"),
  /data-connector-action="disconnect"\s*\n\s*onClick=\{\(\) => void handleDisconnectUpsy\(\)\}/);
// MCP Create chunk (2026-12-31): helper->Create was 20px (group gap
// M + actions margin related) while Create->first saved key was 12px,
// grouping the button with the list below over its own heading/helper.
// Net related 8 above Create, net group 16 down to the key list.
assert.match(rule(settings, ".settings-card-actions:has(> [data-mcp-key-create])"),
  /margin-top: calc\(var\(--space-related\) - var\(--shade-space-m\)\)/);
// MCP shown-once actions (2027-01-01): Copy config/Done kept the
// stacked 20px helper gap Create was fixed out of, off the ladder,
// while code below and normal-state Create both sit at related 8.
assert.match(rule(settings, '.settings-card-actions:has(> [data-mcp-key-action="copy-config"])'),
  /margin-top: calc\(var\(--space-related\) - var\(--shade-space-m\)\)/);
assert.match(rule(settings, "\n[data-mcp-key-row]"),
  /margin-top: calc\(var\(--space-group\) - var\(--shade-space-m\)\)/);
// Forget everything (2026-12-31): page stack gap + Space S padding
// left it 40px below the last memory card, beyond the 32px section
// step above "Saved memories" — an orphan, not part of the chunk it
// deletes. Net section 24, and no extra top padding double-count.
assert.match(rule(settings, ".settings-danger-row"),
  /margin-top: calc\(var\(--space-section\) - var\(--space-page\)\)/);
assert.doesNotMatch(rule(settings, ".settings-danger-row"), /padding-top/);
// MCP Revoke column (2026-12-31): phone input-row wrap dropped a
// long-named key's Revoke below-left while a short-named key kept
// it right of the identity — one list, destructive action in two
// places. Key rows never wrap; Revoke stays right and centred,
// the identity name wraps instead. Narrow-phone exception
// (2027-01-02): below 351px even the plain "API key · prefix…"
// identity (204px) squeezed into 133px beside Revoke and wrapped,
// so every row wraps the same way there — identity full row,
// Revoke under it at the column edge, still one place in the list.
assert.match(rule(settings, "\n[data-mcp-key-row]"), /flex-wrap: nowrap;/);
assert.match(settings, /@media \(max-width: 350px\) \{\s*\.mcp-key-identity \{ flex: 1 1 100%; \}/);
assert.match(rule(settings, ".settings-input-row[data-mcp-key-row]"), /flex-wrap: wrap;/);
assert.match(rule(settings, '[data-mcp-key-row] > [data-mcp-key-action="revoke"]'),
  /flex: none;\s*align-self: center;/);

// Schedule pause/resume alignment (visual audit 2026-12-31, float
// 2027-01-02): the button once spanned title + status rows centred,
// drifting 28px below a two-line paused title's first line vs
// centred on a one-line active title. The float holds it on the
// first title line at every length, with the related gap to title.
assert.match(settings,
  /\[data-schedule-row\] \.settings-record-head > button \{[^}]*float: right/s);
assert.doesNotMatch(settings,
  /\[data-schedule-row\] \.settings-record-head > button \{[^}]*align-self: center/s);
// Connector body reading column (2026-12-31): expanded body
// paragraphs sat at the icon edge (x24) under a title/helper at the
// label edge (x60) — a 36px line-start jump inside one chunk. Body
// text takes the same icon-column indent as the row helper.
assert.match(rule(settings, ".connector-body .settings-card-helper"),
  /padding-left: calc\(var\(--shade-space-xl\) \+ var\(--shade-space-m\)\);/);
// Connector steps group gap (2027-01-01): subblock Space S top
// padding assumed a Space S parent gap, but the connector body gap
// is Space M, so steps sat 20px below their status line. Scoped XS
// top padding nets group 16 (M + XS = L); For-builders untouched.
assert.match(rule(settings, ".connector-body .settings-subblock"),
  /padding-top: var\(--shade-space-xs\);/);

// Add-a-schedule + alignment (2026-12-31): 48px button centred on
// the 64px two-line field, never top-aligned 8px above centre.
assert.match(rule(settings, ".settings-input-row > [data-schedule-add]"),
  /align-self: center;/);

// Record hint chunk (2027-01-01): hint XS top margin stacked on the
// card related gap made text->hint 12px, off-ladder and looser than
// title->text 8 inside the same card. Top margin netted out only.
assert.match(rule(settings, ".settings-record-item > .hint"),
  /margin-top: 0;/);

// Card-head status pill (2027-01-01): no line-height meant the pill
// inherited the 20px body line, stood 28px beside the 24px title and
// pushed title->helper to 10px (12px for the saved-key mono pill,
// whose Space XS margins inflated the head to 32px), while pill-free
// cards keep related 8. Label M line-height, no mono margin in a head.
assert.match(rule(settings, ".settings-status-pill"),
  /line-height: var\(--shade-label-m-lh\)/);
assert.match(rule(settings, ".settings-card-head .settings-status-pill.mono"),
  /margin: 0;/);
// Theme stacked chunk (2027-01-01): phone column inherited the
// desktop horizontal Space M gap, floating the segmented control
// 12px below its helper. Stacked gap is Space S (related 8).
assert.match(settings,
  /@media \(max-width:480px\)\{\.settings-theme-row\{[^}]*gap:var\(--shade-space-s\)/);
// Cloud Sign in chunk (2027-01-01): Sign in with Cloudflare was a
// bare card child at the related 8px gap under its helper — the
// title->helper step — in both the Account cloud card and the
// Connectors Computer card, while sibling card actions take the
// group 16px via .settings-card-actions. The shared button wraps
// in the actions row, so helper->action is one boundary (16).
const app = readFileSync("src/App.tsx", "utf8");
assert.match(app,
  /settings-card-actions">\s*<Button[\s\S]{0,300}?onClick=\{startConnectVercel\}/);
assert.match(rule(settings, ".settings-card-actions"),
  /margin-top: var\(--space-related\)/);
// Custom headers form (2027-01-01): the plain-block more-body
// stacked helper, textarea and relay input flush (0px/0px), the
// only field stack in settings with no chunk boundary. Related
// flex gap separates them like every sibling field stack.
assert.match(rule(styles, ".more-body"), /display: flex/);
assert.match(rule(styles, ".more-body"), /flex-direction: column/);
assert.match(rule(styles, ".more-body"), /gap: var\(--space-related\)/);
// Custom headers helper (2027-01-01): the connector-body reading
// column indent (36px) stacked on the nested headers card's own
// Space L inset, putting helper text at x76 while the card title,
// textarea and relay field share x40 — the paragraph floated right
// of the field it explains. Nested disclosure helper: no indent.
assert.match(rule(settings, ".connector-body .more-body .settings-card-helper"),
  /padding-left: 0;/);
// MCP link heading chunk (visual audit 2027-01-01): the generic
// .mono Space XS margin stacked on the group gap M, putting
// "Your MCP link" 16px above its link vs 12px for every sibling
// heading on the page. No margin on the link; the wrapped phone
// row takes the related row gap so link->Copy link stays 8px.
assert.match(rule(settings, ".settings-input-row .mcp-guide-url"), /margin: 0;/);
assert.match(rule(settings, ".settings-input-row:has(> .mcp-guide-url)"),
  /row-gap: var\(--space-related\);/);
// Account profile (visual audit 2027-01-01): transparent, borderless
// profile carried Space M vertical padding, so the avatar started
// 12px below every other settings page's first content and sat 46px
// above "Your Starfall cloud", past the 32px page step. Padding 0;
// the stack gaps alone set both boundaries.
assert.match(rule(styles, ".account-profile"), /padding: 0;/);
assert.doesNotMatch(rule(styles, ".account-profile"), /padding: var\(--shade-space-m\) 0;/);
// Account handle (visual audit 2027-01-02): the name wraps in full
// but the email under it ellipsized to 160px of 501px at 280px,
// hiding the whole domain — the page could not say which account
// is signed in. Handle wraps like the name, never ellipsizes.
assert.match(rule(styles, ".account-profile-handle"), /overflow-wrap: anywhere;/);
assert.doesNotMatch(rule(styles, ".account-profile-handle"), /text-overflow: ellipsis;/);
// Needs your yes actions (2027-01-01): hint->Allow/Dismiss was
// 20px (record gap + hint XS margin + actions related margin),
// the only off-ladder content->action gap; net group 16.
assert.match(rule(settings, "[data-cloud-confirm] > .settings-card-actions"),
  /margin-top: calc\(var\(--space-related\) - var\(--shade-space-xs\)\);/);
// Schedule More chunk (2027-01-01): MORE text sat 28px below the
// hint and 32px above the card edge — inside-card voids past the
// 24px between-card section gap. Space M pull-up nets group 16
// hint->MORE and the 16px card inset below expanded Delete.
assert.match(readFileSync("src/components/primitives.tsx", "utf8"),
  /marginTop: -shadeTokens\.Space\.M, marginBottom: -\(shadeTokens\.Space\.S \+ shadeTokens\.Space\.M\)/);
// Upsy Connect chunk (2027-01-01): Connect was a bare card child at
// the related 8px gap under the helper — the title->helper step —
// while Test/Disconnect in the same card take the group 16px via
// .settings-card-actions. Both Upsy states wrap their actions the
// same way, so helper->action is one boundary (16) in both.
const settingsView = readFileSync("src/components/SettingsView.tsx", "utf8");
assert.match(settingsView,
  /settings-card-actions">\s*<Button[\s\S]{0,400}?onClick=\{handleConnectUpsy\}/);

// Connectors tail (2027-01-01): Computer/Custom/note text sat
// 46/44/44px below the chunk above (page gap + row inset double-
// counted) vs 25px row-to-row. Pull-ups net the 32px page text gap.
assert.match(rule(settings, ".connector-tail-computer"),
  /margin-top: calc\(-1 \* \(var\(--shade-space-m\) \+ var\(--shade-space-2xs\)\)\);/);
assert.match(settings,
  /\.connector-tail-custom,\n\.settings-card-helper\.connector-tail-note \{[^}]*margin-top: calc\(-1 \* var\(--shade-space-m\)\);/s);
// Account actions boundary (2027-01-01): detail-stack page gap +
// Theme row bottom inset M stacked to 44px above Sign out, past
// the 32px page step of every other Account boundary. The actions
// chunk cancels the row inset, net page 32.
assert.match(rule(styles, ".account-actions"),
  /margin: calc\(-1 \* var\(--shade-space-m\)\) 0 0;/);
// AI key free-key hint (visual audit 2027-01-01): its Space XS
// margin double-counted both sides — 12px under the selector
// stack (card gap S + XS) and 38px to "ChatGPT plan" (XS + page
// gap + head offset), past the 32px page step. Direct card-child
// hints take no margin; the card/stack gaps alone set related 8
// above and page 32 below.
assert.match(rule(settings, ".settings-card > .hint"), /margin: 0;/);
assert.doesNotMatch(rule(settings, ".settings-card > .hint"), /margin: var/);
// Connector actions group gap (2027-01-01): body gap M + actions
// margin related left Connect 20px below its helper, looser than
// the 12px down to "Custom headers" — off-ladder, wrong chunk.
// Margin nets group 16 inside the connector body only.
assert.match(rule(settings, ".connector-body .connector-actions"),
  /margin-top: calc\(var\(--space-group\) - var\(--shade-space-m\)\);/);

// Schedule run confirm (2027-01-01): Cancel sat at the related 8px
// gap from Allow in the Run-now confirm bar, while Needs-your-yes
// Allow/Dismiss and every Keep/Yes pair take group 16. The hook
// plus group-minus-related margin lifts only this boundary.
assert.match(readFileSync("src/App.tsx", "utf8"),
  /data-schedule-action="cancel-run"/);
assert.match(rule(settings, '.confirm-bar [data-schedule-action="cancel-run"]'),
  /margin-left: calc\(var\(--space-group\) - var\(--space-related\)\);/);
// ChatGPT paste chunk (2027-01-01): paste field shrink-wrapped to
// 226px inside the actions row vs the 312px card column (desktop:
// squeezed between Continue and Finish). Full row below Continue.
assert.match(readFileSync("src/App.tsx", "utf8"), /data-chatgpt-paste="true"/);
// Gemini tuning only once a key is saved (2027-01-02): the paste
// state duplicated all five selectors at full strength before any
// key existed, burying Get free key and pushing ChatGPT off the
// first phone screen. Exactly two selector stacks remain: saved
// Gemini and connected ChatGPT.
assert.equal(readFileSync("src/App.tsx", "utf8").split('className="ai-settings"').length - 1, 2);
assert.match(rule(settings, ".settings-card-actions > div:has([data-chatgpt-paste])"),
  /flex: 1 1 100%;/);

// Sidebar search results gap (2027-01-01): the search pill sat
// flush (0px) on the first chat row, both Base Surface 2, merging
// field and active chat into one blob; the empty line below search
// already kept Space S. Related margin below search, and the empty
// line drops its own top padding while search is open (no double).
assert.match(rule(styles, ".rail-search"),
  /margin-bottom: var\(--space-related\);/);
assert.match(rule(styles, ".rail-chats:has(.rail-search) .rail-chats-empty"),
  /padding-top: 0;/);
// AI selector label chunk (2027-01-01): every label sat XS 4px
// above its control while Account Theme's segmented control and
// every other label/helper->control pair keeps related 8px.
// Both selector rules take the related token inside the chunk.
assert.match(rule(settings, ".ai-setting"), /gap: var\(--space-related\);/);
assert.match(rule(settings, ".ai-setting-segmented"), /gap: var\(--space-related\);/);

// Paused schedule state (2027-01-02): the pill said "paused" while
// the hint still promised "Next: <time>" / "Checks every N min" —
// one card, two states. The Next/Checks clause is gated on the
// schedule actually running (enabled and not pause-all); a paused
// card shows only its last run.
assert.match(readFileSync("src/App.tsx", "utf8"),
  /schedule\.enabled && !memory\.settings\.schedulesPaused[\s\S]{0,400}Next: /);
assert.match(readFileSync("src/App.tsx", "utf8"),
  /Last: \$\{formatScheduleMoment\(schedule\.lastRunAt as number/);

// Group helper chunk (2027-01-02): heading->helper and
// helper->first card both measured the group gap M (12px) on
// Memory, so the helper floated midway; the extra Space S rule
// never fired because a Morph wrapper sits between helper and
// content. Any next sibling after a group helper takes the step.
assert.match(settings,
  /\.settings-group > \.settings-card-helper \+ \* \{[^}]*margin-top: var\(--shade-space-s\);/s);

// Selected chat findable (2027-01-02): with many chats the active
// row sat deep below the list fold (row 18 of 24, scrollTop 0), so
// the rail showed no selected row. The reveal effect centres the
// active row once per drawer open / desktop active change and
// never moves a row already fully visible.
assert.match(readFileSync("src/App.tsx", "utf8"),
  /railRevealRef[\s\S]{0,900}\.rail-chat-row\.is-active[\s\S]{0,900}list\.scrollTop = Math\.max\(0, Math\.min\(max,/);

// Positive root status (2027-01-02): "Saved" and the signed-in name
// wore the same Content 2 as "None"/"0 saved" and every helper, so
// the settings root could not be scanned for what is set up. Positive
// meta steps to Content 1 like is-connected status on detail pages;
// empty/off meta keeps the base Content 2 rule.
assert.match(rule(settings, ".settings-row-meta.is-positive"),
  /color: var\(--shade-base-content-1\);/);
assert.match(readFileSync("src/App.tsx", "utf8"),
  /positive: connectedCount > 0[\s\S]{0,2500}positive: keyReady/);

// Switch label->toggle chunk (2027-01-02): XL gap put the toggle a
// section step from its label and squeezed Sound's description at
// 280px into two lines; related S like every label->control pair.
assert.match(styles.match(/\n\.switch-row \{([^}]*)\}/)[1], /gap: var\(--shade-space-s\);/);

// Disclosure chevron at trail strength (2027-01-02): the Custom
// connectors chevron inherited Content 1 while every row chevron in
// its column is Content 2, reading as a primary row while scanning.
assert.match(rule(settings, ".settings-disclosure-trigger .settings-chevron"),
  /color: var\(--shade-base-content-2\);/);

console.log("proximity scale ok");
