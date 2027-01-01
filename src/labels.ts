/**
 * Plain-words labels for connector state — pure, testable.
 * Extracted from App.tsx (modular DX refactor 2026-12-21); copy identical.
 */
import type { McpServerConfig } from "./mcp";

export function plainServerStatus(server: McpServerConfig): string {
  if (server.paused) return "Paused";
  switch (server.status) {
    case "connected": return "Connected";
    case "connecting": return "Connecting…";
    case "needs-https": return "Needs https://";
    case "unreachable": return "Can't reach";
    default: return "Not connected";
  }
}

export function plainRouteLabel(route?: string): string {
  if (!route) return "";
  if (route === "via Starfall proxy") return "via relay";
  return route;
}

export function needsServerAuth(server: McpServerConfig): boolean {
  return server.status === "unreachable"
    && /auth|token|oauth|401|403|unauthorized|sign-in/i.test(server.note);
}

