# Web Gemini coding pack — Starfall (Shifat 2026-12-21 13:32–13:33 Dhaka)

Route: Gemini web, NEW chat / task mode, model **Gemini 4 Neon** — verify
"Neon" is the selected model in the model picker BEFORE sending any prompt.
Google normally = Muse browser, Google login first. If the signed-in
Upsy Gemini (Beach Tide watcher) is used instead, verify the account/model
identity on screen first and never prompt the watcher chat itself — open a
new chat. Never paste private URLs, tokens, or API keys into Gemini.

Context files to attach/upload to the new chat if Gemini accepts files:
`src/App.tsx`, `src/styles.css`, `src/theme.ts`, `UPSY-INTEGRATION.md`,
`SETTINGS-LOAD-RCA.md`, `AGY-UI-DESIGN.md`. If upload is unavailable, paste
Prompt 1 and ask for complete replacement code blocks per file section.

---

## Prompt 1 — Settings cognitive load

You are coding Starfall Agent, a lite voice-first PWA (React + TypeScript +
Vite). Attached: App.tsx, styles.css, theme.ts, SETTINGS-LOAD-RCA.md.

Implement the SETTINGS-LOAD-RCA.md fix direction exactly:
1. Mobile settings = list-first: `#/settings` one calm list (icon, label,
   one-line status, chevron) for Connectors, Memory, Schedules, AI key,
   Account, Activity, Install app. Tap row opens that section only,
   header = back + section name. No tab strip on mobile. Desktop keeps
   left rail. Deep links `#/settings/<section>` and legacy
   `#/settings/hands` keep working.
2. Connectors: rows first, tap expands one connector only (link input +
   Connect + More options). Builders presets + Add connector behind one
   "More connectors" disclosure.
3. Memory: one-line plain description per toggle; add-memory and
   other-device/other-apps behind disclosures; Forget everything quiet
   at bottom.
4. Schedules: add-schedule input first; toggles grouped below under
   "Always-on" with descriptions.
5. AI key: one short line, input, Get free key primary for new users.
6. Account: clear primary sign-in action when signed out; Sounds copy
   "Tones for talk and actions." (no orphan wrap).
7. Generous spacing + high-contrast hierarchy, Shade-DS Theme.tsx tokens
   only (theme.ts is the single source), 1px custom borders everywhere
   including dividers/lines (dividers reuse the button border token),
   no plain CSS borders, no idle shadows, fade only paired with blur,
   English only, Phosphor icons, familiar ChatGPT patterns, icon morphs
   and animateView/animateLayout transitions preserved, parent size never
   changes on interaction states.

Return complete code for every changed file/section, no placeholders,
no omitted parts. List every file you changed.

## Prompt 2 — Upsy integration

Same codebase. Attached: UPSY-INTEGRATION.md. Implement it exactly:
1. Upsy preset first in Connectors: public endpoint https://upsy.ai/connect,
   note "Gmail, Calendar, Drive, Slack, LinkedIn, memory and files in one
   place."
2. Special Upsy card: hide raw URL input; primary "Sign in with Upsy"
   OAuth button (always visible when not connected) + paste API key
   password input, placeholder "Paste Upsy API key (upsy_sk_…)", Connect
   tests the connection. Helper: "Get a key in Upsy: Assistants, Add
   assistant, Your code. Key stays on this device." Keep
   Pause/Disconnect/permissions/tools.
3. OAuth fixes: path-specific protected-resource discovery first, then
   root; registration grant_types include refresh_token; store refresh +
   expiry in the on-device vault; token exchange includes resource;
   refresh once on 401. Do not break generic connectors.
4. Scope inference for Upsy tool names: send = ask-first, delete =
   delete, search/read = read.
5. README Upsy section, both routes, on-device key note.
English only, Shade-DS tokens, 1px custom borders, generous spacing,
high contrast, no idle shadow. Never invent or include any private URL
or token; the only endpoint is the public https://upsy.ai/connect.

Return complete code for every changed file/section, no placeholders.

---

## After Gemini replies (Muse orchestrates, never codes Starfall itself)

1. Apply Gemini's code verbatim to ~/workspace/starfall (fix only obvious
   integration breaks, note any deviation).
2. `npm run build` (check-private must pass), screenshot mobile settings
   list + each section + connectors Upsy card + desktop.
3. Push via established Upsy push_files route, Vercel auto-deploy, live
   verify https://starfall-agent.vercel.app bundle = local, contains
   "Sign in with Upsy", auth defaults memory+24/7 on.
4. Report live link, benefit + cost, honest limits. Nothing posted.
   Cancel the 14:58 Helium/Hydrogen retry cron if this lands first.
