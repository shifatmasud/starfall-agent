// Starfall's own PWA controls, exposed as internal tools.
// Live proposes intent; the deterministic router picks one of these (or an MCP
// connector tool) and the executor in App.tsx runs it. The person never
// needs to hunt through Settings: saying/typing the change is enough.
// Only identity sign-in, pasting a secret, and browser permission prompts
// still need the person's own tap — everything else is done for them.

export const APP_TOOL_DESCRIPTIONS: Record<string, string> = {
  // Memory + schedules (original internal lane)
  internal_remember: "Save a durable fact to memory (remember that, my name is, I prefer)",
  internal_recall: "Recall what Starfall remembers (what do you remember, do you remember)",
  internal_forget: "Forget a remembered fact (forget that)",
  internal_forget_everything: "Forget ALL memories (destructive, needs spoken confirm)",
  internal_schedule: "Create a time/day/date or event schedule or reminder from plain words",
  internal_schedules_list: "List schedules and next runs",
  internal_schedule_cancel: "Cancel or pause a schedule",
  internal_confirm: "Person confirms the pending risky action (yes, go ahead)",
  internal_cancel: "Person cancels the pending/current action (stop, cancel, never mind)",
  // Whole-PWA operation
  internal_navigate: "Open a Starfall screen: home, settings, upsy, connectors, memory, schedules, ai key, account, install (args: section)",
  internal_new_chat: "Start a new chat / clear the current conversation",
  internal_sidebar: "Open or close the sidebar menu (args: open true/false)",
  internal_status: "Report Starfall setup/status: account, AI key, connectors, memory, schedules, theme, sounds, install",
  internal_help: "Explain plainly what Starfall can do and operate for the person",
  internal_setup: "Auto-setup/check everything: defaults on, reconnect saved connectors and Upsy, sync account memory, report only identity/secret/permission steps left",
  internal_theme: "Change appearance theme to light, dark, or system (args: theme)",
  internal_sounds: "Turn UI sounds on or off (args: enabled)",
  internal_name: "Set the person's preferred first name for the Hello greeting (args: name)",
  internal_voice: "Change the speaking voice by name, e.g. Nika, Kore, Puck (args: voice)",
  internal_thinking: "Set thinking level minimal or low (args: level)",
  internal_memory_settings: "Turn memory, cloud sync, or auto-remember on/off (args: setting, enabled)",
  internal_memory_sync: "Check auto sync status (sync is automatic 24/7, never manual)",
  internal_memory_export: "Download a copy of memory as a file",
  internal_memory_edit: "Edit a saved memory matching words (args: match, text)",
  internal_memory_undo: "Undo the last remembered fact",
  internal_schedules_settings: "Pause/resume all schedules, always-on 24/7 on/off, use AI key overnight on/off, notifications on (args: setting, enabled)",
  internal_schedule_update: "Pause, resume, delete, run now, trust, or set always-on/device for one schedule matching words (args: match, change)",
  internal_event_schedule: "Create an event schedule: when a connector check matches a condition, do an action (args: condition, action, connector, tool)",
  internal_connectors_list: "List connectors with connected/paused status and action counts",
  internal_connector_connect: "Connect/test a connector by name, or all saved connectors (args: connector)",
  internal_connector_pause: "Pause or resume a connector by name (args: connector, paused)",
  internal_connector_add: "Add and connect a connector from a link the person gives (args: url, name)",
  internal_connector_remove: "Remove/disconnect a connector by name (risky, needs confirm)",
  internal_connector_permissions: "Allow or block a connector permission: view, tap, type, send, delete (args: connector, scope, enabled; send/delete needs confirm)",
  internal_connector_tool: "Turn one connector action/tool on or off (args: connector, tool, enabled)",
  internal_upsy_connect: "Connect Upsy: auto-connect if already signed in, otherwise start Upsy OAuth sign-in",
  internal_upsy_disconnect: "Disconnect Upsy and remove its saved credential (risky, needs confirm)",
  internal_upsy_test: "Test the Upsy connection and refresh its actions",
  internal_account_status: "Report signed-in account status",
  internal_account_sign_in: "Start Cloudflare sign-in for account memory + always-on schedules (identity step)",
  internal_account_sign_out: "Sign out of the Cloudflare account (needs confirm)",
  internal_account_sync: "Check account auto sync status (automatic 24/7)",
  internal_account_delete: "Delete account cloud data (destructive, needs confirm)",
  internal_key_status: "Report whether the Gemini AI key is ready (never reveal it)",
  internal_key_open: "Open the AI key screen / get-a-free-key page so the person can paste a key there (secrets are never spoken)",
  internal_key_remove: "Remove the saved AI key from this device (needs confirm)",
  internal_install: "Install Starfall as an app if the browser offers it, else open install help",
  internal_update: "Check for / apply a Starfall update by reloading (needs confirm)",
  internal_activity: "Read recent Starfall activity",
  internal_activity_clear: "Clear the activity list",
  internal_copy_reply: "Copy Starfall's last reply to the clipboard",
  internal_attach: "Open the file picker to attach files from this device",
  internal_talk: "Start or stop voice talking (args: start true/false)",
  internal_notifications: "Turn on / check notifications permission",
  internal_run_code: "Run short JavaScript or Python code in the isolated cloud sandbox, no network or secrets (args: language, code; needs confirm)",
  computer_list_files: "List files on Starfall's own cloud computer (persistent per account)",
  computer_read_file: "Read a file from the cloud computer (args: path)",
  computer_write_file: "Write a text file on the cloud computer (args: path, text)",
  computer_run: "Run a shell command on the cloud computer with internet; files persist between runs (args: command; needs confirm)",
  computer_snapshot: "Snapshot the cloud computer workspace (args: label)",
  computer_export: "Export/download the cloud computer workspace files",
  computer_delete: "Delete a file from the cloud computer (destructive, needs spoken confirm; args: path)",
  computer_restore: "Restore a cloud computer snapshot (destructive, needs spoken confirm; args: id or label)",
  computer_reset: "Reset the cloud computer workspace to a fresh seed (destructive, needs spoken confirm)",
  browser_open: "Open a public web page in Starfall's built-in cloud browser and read it (args: url)",
  browser_read: "Read the current cloud browser page / interactive elements (args: url optional)",
  browser_screenshot: "Screenshot a page with the cloud browser, saved to the computer (args: url)",
  browser_click: "Click an element in the cloud browser by ref or text (args: target, url optional; submit/send/delete/pay needs confirm)",
  browser_type: "Type text into a cloud browser field by ref (args: target, text, url optional; never passwords/codes)",
  internal_ai_settings: "Read or set AI settings fine-grained: Gemini model, voice, thinking, creativity, reply length; ChatGPT model, reasoning, reply length (args: provider, setting, value)",
  internal_chatgpt: "ChatGPT plan status, connect, or disconnect (args: change; disconnect needs confirm)",
  internal_chats: "List, search, open, or delete past chats (args: change, match; delete needs confirm)",
  internal_api_catalog: "List every Starfall API the agent can call, with methods and purpose",
  internal_api_call: "Call any Starfall API fine-grained (args: route, method, body as JSON string; state-changing needs confirm, secrets refused)",
  ask_confirm: "Intent is real but risky or unclear — ask the person to confirm first",
  wait: "Wait — not enough information yet, ask one small question or do nothing yet",
  do_nothing: "No action intended — conversation only",
};

export const SETTINGS_SECTIONS = [
  "upsy", "connectors", "memory", "schedules", "key", "account", "install",
] as const;
export type AppSection = (typeof SETTINGS_SECTIONS)[number];

export function argString(args: Record<string, unknown> | undefined, ...keys: string[]): string {
  for (const k of keys) {
    const v = args?.[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}

export function argBool(
  args: Record<string, unknown> | undefined,
  text: string,
  ...keys: string[]
): boolean | null {
  for (const k of keys) {
    const v = args?.[k];
    if (typeof v === "boolean") return v;
    if (typeof v === "string") {
      if (/^(true|on|yes|enable|enabled|open|start|allow)$/i.test(v.trim())) return true;
      if (/^(false|off|no|disable|disabled|close|stop|block|pause)$/i.test(v.trim())) return false;
    }
  }
  const t = text.toLowerCase();
  if (/\b(turn on|switch on|enable|activate|allow|resume|unpause|open|start)\b/.test(t)) return true;
  if (/\b(turn off|switch off|disable|deactivate|block|pause|close|stop|mute)\b/.test(t)) return false;
  if (/\bon\b/.test(t) && !/\boff\b/.test(t)) return true;
  if (/\boff\b/.test(t)) return false;
  return null;
}

export function sectionFrom(text: string, args?: Record<string, unknown>): AppSection | "home" | "settings" | null {
  const raw = argString(args, "section", "screen", "page", "target").toLowerCase();
  const t = `${raw} ${text.toLowerCase()}`;
  if (/\b(home|main|chat screen)\b/.test(t) && !/settings/.test(raw)) return "home";
  if (/upsy/.test(t)) return "upsy";
  if (/connector|hands|phone|computer|browser app|apps/.test(t)) return "connectors";
  if (/appearance|theme|light|dark/.test(t)) return "account"; // Theme lives in Account Preferences
  if (/memor/.test(t)) return "memory";
  if (/schedule|reminder/.test(t)) return "schedules";
  if (/ai key|api key|gemini key|\bkey\b/.test(t)) return "key";
  if (/account|profile|sign/.test(t)) return "account";
  if (/activity|history|log/.test(t)) return "settings"; // no Activity page; agent reads it aloud
  if (/install/.test(t)) return "install";
  if (/settings/.test(t)) return "settings";
  return null;
}

export function themeFrom(text: string, args?: Record<string, unknown>): "light" | "dark" | "system" | null {
  const raw = argString(args, "theme", "mode", "appearance").toLowerCase();
  const t = `${raw} ${text.toLowerCase()}`;
  if (/light|bright|white/.test(t)) return "light";
  if (/dark|black|night/.test(t)) return "dark";
  if (/system|auto|device/.test(t)) return "system";
  return null;
}

export function scopeFrom(text: string, args?: Record<string, unknown>): string {
  const raw = argString(args, "scope", "permission").toLowerCase();
  const t = `${raw} ${text.toLowerCase()}`;
  if (/delete|remove|erase/.test(t)) return "delete";
  if (/send|post|publish|pay|buy/.test(t)) return "send";
  if (/type|write|fill|input/.test(t)) return "type";
  if (/tap|click|press|scroll|open/.test(t)) return "click";
  if (/view|read|look|see/.test(t)) return "read";
  return "";
}

export function urlFrom(text: string, args?: Record<string, unknown>): string {
  const raw = argString(args, "url", "link", "address");
  if (/^https?:\/\//i.test(raw)) return raw;
  const m = text.match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[.,)]$/, "") : "";
}

/**
 * Deterministic plain-words control for typed/demo use (no key yet).
 * The deterministic router chooses from the same catalog above.
 */
export function parseAppCommand(text: string): { action: string; args: Record<string, unknown> } | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^(yes|yeah|confirm|go ahead|do it)\b/.test(t)) return { action: "internal_confirm", args: {} };
  if (/^(no|never mind|cancel that)\b/.test(t)) return { action: "internal_cancel", args: {} };
  if (/\b(set ?up|setup|set everything up|fix everything|make it work|check (my )?setup|status)\b/.test(t)
    && !/schedule/.test(t)) return { action: /status/.test(t) ? "internal_status" : "internal_setup", args: {} };
  if (/\bwhat can you do\b|\bhelp\b/.test(t)) return { action: "internal_help", args: {} };
  const theme = themeFrom(t);
  if (theme && /\b(theme|mode|appearance|light|dark|bright|night)\b/.test(t)
    && /\b(make|set|switch|change|turn|use|go)\b/.test(t)) {
    return { action: "internal_theme", args: { theme } };
  }
  if (/\bsounds?\b/.test(t) && /\b(on|off|mute|unmute|enable|disable)\b/.test(t)) {
    return { action: "internal_sounds", args: { enabled: !/\b(off|mute|disable)\b/.test(t) } };
  }
  if (/\b(new chat|clear (the )?chat|start over)\b/.test(t)) return { action: "internal_new_chat", args: {} };
  if (/\b(open|close|show|hide)\b.*\b(sidebar|menu)\b/.test(t)) {
    return { action: "internal_sidebar", args: { open: /\b(open|show)\b/.test(t) } };
  }
  if (/\bconnect upsy\b|\bsign in (to|with) upsy\b/.test(t)) return { action: "internal_upsy_connect", args: {} };
  if (/\b(list|show).*(computer files|files on (the|your) computer)\b/.test(t)) return { action: "computer_list_files", args: {} };
  if (/\b(snapshot|backup) (the |your )?computer\b/.test(t)) return { action: "computer_snapshot", args: {} };
  if (/\bexport (the |your )?computer\b/.test(t)) return { action: "computer_export", args: {} };
  if (/\bdisconnect upsy\b/.test(t)) return { action: "internal_upsy_disconnect", args: {} };
  if (/\b(list|show|what).*(connectors|connected apps)\b/.test(t)) return { action: "internal_connectors_list", args: {} };
  if (/\bconnect (all|my connectors|everything)\b/.test(t)) return { action: "internal_connector_connect", args: {} };
  if (/\binstall\b/.test(t)) return { action: "internal_install", args: {} };
  if (/\bnotifications?\b/.test(t) && /\b(on|enable|allow|turn)\b/.test(t)) {
    return { action: "internal_notifications", args: {} };
  }
  if (/\b(open|show|go to)\b/.test(t)) {
    const section = sectionFrom(t);
    if (section) return { action: "internal_navigate", args: { section } };
  }
  if (/^(home|settings)$/.test(t)) return { action: "internal_navigate", args: { section: t } };
  return null;
}
