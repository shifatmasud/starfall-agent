# Starfall home greeting — Hello {firstname} like Gemini

Shifat 2026-12-21 13:42 Dhaka: Remove "What should I do? Talk or type. I remember and act for you." ADD hello {User firstname}. Follow-up: "Like gemini".

## References (follow exact, do not invent)
- Shade-DS: https://github.com/shifatmasud/Shade-DS — Theme.tsx exact tokens; `src/theme.ts` is exact mirror. Type/spacing/contrast/radius/motion/borders from tokens only. 1px custom borders only (getBorder1px), never plain CSS border, no idle shadow, fade only paired with blur.
- Starfall: https://github.com/shifatmasud/starfall-agent · live https://starfall-agent.vercel.app
- Gemini home greeting pattern: large familiar "Hello, {firstname}" heading above composer, quiet, generous spacing, high contrast hierarchy, nothing else competing. Familiarity first (users know Gemini/ChatGPT home).
- Motion (only if touching animation): https://motion.dev/docs/animate-view · https://motion.dev/docs/layout-animations

## Exact change
- Location: `src/App.tsx` empty-state ~line 2397:
  `<h2 className="empty-title">What should I do?</h2><p className="empty-sub">Talk or type. I remember and act for you.</p>`
- Remove both lines. Replace with single greeting heading: `Hello, {firstname}` (Gemini style comma) — if comma feels off in screenshot, `Hello {firstname}`.
- First name source: existing GitHub state `github.user.name` first word when signed in; if name empty, `github.user.login`; guest / not signed in / still loading: plain `Hello` (no "guest", no placeholder flash of wrong name — render Hello until name known, then morph/blur-fade to Hello, Name without layout shift / parent resize).
- Keep `.empty-title` Shade-DS type scale or tune in `src/styles.css` with tokens only: large, semibold, Content.1 contrast, generous space above composer, optically centered with composer/chips. Remove now-unused `.empty-sub` if unused elsewhere (grep first).
- English only. No logo on home. No extra subtitle. Starter chips/composer unchanged.
- Light mode compatible (tokens only, works when LIGHT-MODE.md lands).

## Verify
- Screenshot mobile home guest (Hello) + signed-in/mock name (Hello, Shifat) + desktop, visually check optical alignment/balance/contrast/spacing.
- Grep live bundle: zero "What should I do", zero "Talk or type", contains "Hello".
- Build (`check-private: clean`, tsc, vite), push via established Upsy push_files route, Vercel auto-deploy, live-verify https://starfall-agent.vercel.app bundle = local build.
- Report answer first, benefit+cost ($0), live link, screenshots. Nothing posted.
- Coder: AGY Hydrogen (`gemini-4-hydrogen-high`, ~/.local/bin/agy --mode accept-edits) or web Gemini Neon with references above. Muse orchestrates only, never codes Starfall.
