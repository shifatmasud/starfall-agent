/**
 * Hash routing — pure, testable (scripts/test-route.mjs).
 * Extracted from App.tsx (modular DX refactor 2026-12-21); behavior identical.
 * SettingsDetailId is a type-only import, so this never pulls the lazy
 * Settings chunk onto the home path.
 */
import type { SettingsDetailId } from "./components/SettingsView";

export type SettingsSection = SettingsDetailId;
export type Route =
  | { page: "main" }
  | { page: "settings"; section: SettingsSection | null };

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  "upsy", "connectors", "mcp", "memory", "schedules", "key", "account", "install",
];

/**
 * One IA taxonomy everywhere (2026-12-24): rail and Settings list share
 * these exact groups, in this order, so a section is learned once.
 * Grouped by the job, not the tech: Connections = hands in/out,
 * Remember & run = memory + later tasks, Setup = key/account/install.
 * ("Preferences" was wrong: Memory/Schedules are capabilities; the real
 * preferences — Theme/Sound — live inside Account.) Upsy nests inside
 * Connectors, so it has no rail/list row of its own. Routes unchanged.
 */
export const SETTINGS_GROUPS: readonly {
  id: string;
  label: string;
  sections: readonly SettingsSection[];
}[] = [
  { id: "connections", label: "Connections", sections: ["connectors", "mcp"] },
  { id: "remember", label: "Remember & run", sections: ["memory", "schedules"] },
  { id: "setup", label: "Setup", sections: ["key", "account", "install"] },
];

export function parseRoute(hash: string): Route {
  if (!hash || hash === "#" || hash === "#/") return { page: "main" };
  if (hash === "#/settings" || hash === "#/settings/") {
    return { page: "settings", section: null };
  }
  if (hash.startsWith("#/settings/")) {
    const raw = hash.slice("#/settings/".length).split(/[?#]/)[0].replace(/\/+$/, "");
    // Backward-compat: old #/settings/hands opens Connectors.
    if (raw === "hands") {
      return { page: "settings", section: "connectors" };
    }
    // Bare-minimum cut: Appearance merged into Account Preferences
    // (Theme), Activity page removed (history stays in toasts/agent).
    // Old links land calmly, never on a dead page.
    if (raw === "appearance") return { page: "settings", section: "account" };
    if (raw === "activity") return { page: "settings", section: null };
    if ((SETTINGS_SECTIONS as readonly string[]).includes(raw)) {
      return { page: "settings", section: raw as SettingsSection };
    }
    return { page: "main" };
  }
  return { page: "main" };
}


export function routeHash(route: Route): string {
  return route.page === "main" ? "#/" : route.section ? `#/settings/${route.section}` : "#/settings";
}


export function routesEqual(a: Route, b: Route): boolean {
  return a.page === b.page && (a.page !== "settings" || b.page !== "settings" || a.section === b.section);
}

