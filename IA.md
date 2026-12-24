# Starfall IA (2026-12-24)

One taxonomy everywhere: rail and Settings list share the exact groups
in `src/route.ts` `SETTINGS_GROUPS`, same labels, same order. A section
is learned once. Routes, sections and functionality are unchanged.

## Before

- Rail: New chat / Search / Recents, then a flat list — Connectors,
  MCP, Memory, Schedules, AI key, (Install) — with Account pinned
  below, outside the shared hover StateLayer.
- Settings list: Connections (Connectors, MCP) / Preferences (Memory,
  Schedules) / Account & App (AI key, Account, Install).
- Two taxonomies disagreed; "Preferences" was wrong (Memory/Schedules
  are capabilities; the real preferences, Theme/Sound, hide in Account).

## After

- Chat: New chat / Search chats / Recents (unchanged).
- Connections: Connectors (Starfall uses your apps), MCP (other
  agents use Starfall) — direction stated in the helpers.
- Remember & run: Memory (facts Starfall remembers), Schedules
  (tasks Starfall runs later).
- Setup: AI key, Account (profile, theme, sound, backup — buried
  preferences now named on the row), Install when available.
  In the rail, Account stays the bottom identity anchor and now sits
  inside the same HoverPillRows StateLayer as every other row.
- Upsy nests inside Connectors (no row of its own), as before.

Motion/feedback unchanged and guarded by tests: StateLayer grow/move
ease-out, shrink ease-in, both Shade-DS Time["3x"] = 300ms
(`src/motion.ts`); `-webkit-tap-highlight-color: transparent` globally.
