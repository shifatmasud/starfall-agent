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

