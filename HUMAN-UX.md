# Starfall Human UX — laws mapped to this UI

Goal: made for human. Quiet is the USP; every law below either protects
quiet or removes a felt friction. No new choices, no new borders, Shade-DS
tokens only.

## Audit (phone 390 + desktop 1280, 2026-12-22 screenshots)
Home: one greeting, one composer, voice isolated (Von Restorff) — strong.
Risk: blank canvas = recall burden for first-time users.
Settings: grouped rows, status at right (serial position + recognition) — strong.
Connectors: 5-line intro wall + repeated "Not connected" = cognitive load;
chevron vs disclosure inconsistency weakens similarity signifier.
Desktop rail duplicates Settings destinations (Hick cost, Jakob familiarity win).

## Law → Starfall rule
- Hick: choices stay ≤7 per screen; home = speak/type only; suggestions max 3 if added.
- Fitts: Height.M=44px targets; voice largest, thumb zone; coarse-pointer min-height guard.
- Miller: chunk settings into 3 groups (already); never >7 ungrouped rows.
- Jakob: ChatGPT-familiar rail/composer/Recents; do not invent navigation.
- Gestalt proximity: label↔helper close, group gap larger; space groups, not borders.
- Similarity: same look = same behavior; fix chevron/disclosure mix in Connectors.
- Common region: composer pill + rail surface only; avoid card-ifying settings.
- Closure: whitespace completes groups; no divider lines needed.
- Continuity: one left alignment column per page; status column aligned right.
- Von Restorff: only voice button glows; nothing else may compete.
- Serial position: Connectors first in Settings, Account last in rail (already).
- Aesthetic-usability: calm beauty buys patience for voice latency; never fake speed.
- Doherty (<400ms): instant tap feedback, Thinking Orb while working, touch-action manipulation.
- Peak-end: end every task with plain outcome toast; greeting is the peak, keep it stable.
- Tesler: complexity lives server-side (quota/OAuth/MCP), never pushed to user.
- Postel: accept voice, type, paste Bearer or full header, any phrasing; reply plain.
- Cognitive load: one idea per row, helper ≤1 line, intro ≤2 lines, 62ch measure.
- Recognition > recall: Recents, status values, saved memory visible; add ≤3 starter prompts later.
- Affordance/signifiers: pill composer invites typing; mic invites voice; chevron = goes deeper, disclosure = expands here — never mix meanings.
- Feedback: every tap <100ms state change; Working/Listening orb; outcome toast.
- Error prevention: spoken-yes for risky, undo/delete-confirm, plain fail states, no dead clicks.
- Consistency: same words everywhere (Connectors, Memory, Schedules), English only.
- Hierarchy: greeting > composer > status; title > label > helper > meta.
- Whitespace/optical: balanced headings, pretty body wrap, optical icon column alignment.
- Motion perception: blur-fade pages only, height-only accordions, reduced-motion off switch.

## Implemented 2026-12-22 (styles-only, no conflict with all-pages audit)
touch-action manipulation; text-wrap balance/pretty; 62ch intro measure;
coarse-pointer 44px targets. Guarded in scripts/test-ui-copy.mjs.

## Next ROI proposals (need Shifat eye before adding surface)
1. Three quiet starter prompts under composer (recognition, Hick-bounded) — test A/B feel.
2. Connectors intro cut to 2 lines; hide repeated "Not connected", show status only when connected/problem (Tesler/load).
3. Unify chevron vs disclosure semantics across Connectors.
4. Desktop rail: drop duplicated Settings destinations, keep Recents + Account (Hick).
Sources: NN/g Fitts + recognition/recall; Laws of UX (Jakob, Miller, Von Restorff,
serial position, Doherty, Tesler, Postel, peak-end, aesthetic-usability);
WCAG 2.2 target size; Norman affordance/signifier/feedback.

## Perceived ease & speed (Shifat 2026-12-22)
Judge every upgrade by: fewer decisions, fewer taps, instant feedback
(<100ms acknowledgment, Doherty <400ms flow), no waiting confusion
(orb + plain status word), no blank-canvas recall. If it adds a choice
or a wait without removing a bigger one, reject it.

## Agents too
Agent/MCP operation must feel the same: capability clear in one line,
instant status (Connecting/Working/Listening/Done/Failed plainly),
one obvious path per connector, no duplicate/confusing choices,
deterministic routing with zero model-call delay, clarify only when
truly ambiguous, risky = spoken yes. Complexity stays server-side.
