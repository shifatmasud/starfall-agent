# Starfall light mode — implementation pack

Shifat, 2026-12-21 13:35 Asia/Dhaka: “Add light mode too”

Coder: AGY Hydrogen (`gemini-4-hydrogen-high`, accept-edits) or web Gemini 4 Neon. Muse orchestrates only; Muse never codes Starfall.

## Exact Shade-DS light tokens

Source: https://github.com/shifatmasud/Shade-DS/blob/main/Theme.tsx `lightThemeColors`, verified 2026-12-21.

- Base Surface: 1 `#FFFFFF`, 2 `#F5F5F5`, 3 `#EEEEEE`
- Base Content: 1 `#111111`, 2 `#555555`, 3 `#888888`
- Accent Surface 1 `#0f0f0f`; Accent Content 1 `#f0f0f0`
- Success Surface 1 `#E6F4EA`; Success Content 1 `#1E8E3E`
- Warning Surface 1 `#FFF8E1`; Warning Content 1 `#E67C00`
- Error Surface 1 `#FBEAEB`; Error Content 1 `#C5221F`
- Focus Surface 1 `#E3F2FD`; Focus Content 1 `#1565C0`
- Active Surface 1 `#F3E5F5`; Active Content 1 `#6A1B9A`

Existing dark tokens in `src/theme.ts` stay exact. Everything else (Space, Radius, Time, Opacity, Height, Type) is shared Shade-DS tokens.

## Required behavior

1. Settings → Account → Appearance: System / Light / Dark, familiar segmented control, plain English, generous spacing, high-contrast selected state, icon morph if icons used.
2. Default System. Persist choice in localStorage. When System, follow `prefers-color-scheme` live.
3. No flash: pre-paint inline script in `index.html` reads stored choice + system preference, sets `data-theme` and `color-scheme` before CSS paint; update `meta[name=theme-color]` on switch (`#FFFFFF` light / `#121212` dark, Shade-DS Surface 1).
4. `src/theme.ts` becomes mode-aware: `getShadeCssVars(mode)`, `applyShadeTokens(mode)`, keep backward-compatible exports used by App/components or update all callers.
5. Button/theme-shim must react to mode (CSS vars or React context/event). It must not stay dark in light mode. SuccessLayer, StateLayer, RippleLayer likewise token-driven.
6. Audit hardcoded colors outside `theme.ts`: currently only mask `#000` alpha in styles.css (keep, documented), canvas `#ffffff` in attachments.ts (image processing, keep), index theme-color. All painted UI colors via `--shade-*` vars.
7. 1px custom borders everywhere, including dividers/lines; dividers reuse exact button border token/technique. No plain CSS borders except `border:none` resets. No idle shadows.
8. Optical contrast/spacing in light: Surface 1/2/3 hierarchy readable, borders quiet but visible (Content 3 on white), muted text AA (Content 2; Content 3 icons/decorative only), selected tab/button high contrast.
9. Gemini glow: light vivid pastel hues stay, visible on white, no dark fringe, no border ring, no clip; tune opacity/blur only if screenshot proves washout. Voice disc = Accent Surface, icon = Accent Content, both modes.
10. Logo: monochromatic sidebar star + text use Base Content 1, adapts per mode, sidebar only, square box, straight edges. Favicon/PWA dark tile may stay; document.
11. Fade only with blur; state changes never change parent size; English only; familiar ChatGPT patterns.
12. Update `AGY-UI-DESIGN.md` and README appearance line.

## Verify

- `npm run build` passes (check-private clean).
- Screenshots mobile + desktop, light and dark: home, sidebar/panel, settings Account with Appearance control, connectors. Visually check contrast, borders, glow, logo.
- Push via established Upsy push_files route, Vercel deploy, live verify https://starfall-agent.vercel.app bundle contains Appearance + light token `#FFFFFF`/`#F5F5F5`, auth defaults still memory+24/7 on.
- Report answer first, benefit + cost, live link, screenshots. Nothing posted.
