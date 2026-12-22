// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/tool-args.ts is only a re-export (no drift).
// Typed tool-argument planner — the contract joint between a model
// choosing a tool and the executor calling MCP.
//
// Gemini Decision 2 cannot generate arguments: the Decisions API is
// classification/routing/gating only (choice/noul/score, zero output
// tokens, tools/function calling unsupported). Live 1 native function
// calling owns tool name + typed arguments for declared tools; this
// planner is the deterministic safety net for every lane (Live native,
// propose_action long tail, typed, schedules): it repairs clear values
// from the person's exact words, validates against the MCP JSON
// Schema, strips invented fields, and refuses to execute when a
// required value cannot be derived. No model call, no tokens.

import { outputNote, sanitizeOutputs } from "./_output.js";
import { compactResultText } from "./_harness.js";

export interface ToolArgPlan {
  ok: boolean;
  args: Record<string, unknown>;
  missing: string[];
  invalid: string[];
  /** One plain question when ok=false; never raw schema wording. */
  question?: string;
  /** Safe short summary for progress speech/activity. */
  summary: string;
}

type Schema = Record<string, unknown>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);

function propsOf(schema: Schema): Record<string, Schema> {
  const out: Record<string, Schema> = {};
  const merge = (s: Schema) => {
    if (isObject(s.properties)) {
      for (const [k, v] of Object.entries(s.properties)) {
        if (isObject(v)) out[k] = { ...(out[k] ?? {}), ...v };
      }
    }
    if (Array.isArray(s.allOf)) {
      for (const part of s.allOf) if (isObject(part)) merge(part);
    }
  };
  merge(schema);
  return out;
}

function requiredOf(schema: Schema): string[] {
  const out = new Set<string>();
  const visit = (s: Schema) => {
    if (Array.isArray(s.required)) {
      for (const k of s.required) if (typeof k === "string") out.add(k);
    }
    if (Array.isArray(s.allOf)) {
      for (const part of s.allOf) if (isObject(part)) visit(part);
    }
  };
  visit(schema);
  return [...out];
}

/** Compact argument contract for candidate descriptions / Live decls. */
export function schemaSummary(schema: Schema | undefined, tool = ""): string {
  const s = schema ?? {};
  const props = propsOf(s);
  const required = new Set(requiredOf(s));
  const names = Object.keys(props);
  if (!names.length) return "args: none declared";
  const fmt = (name: string) => {
    const p = props[name];
    const type = typeof p.type === "string" ? p.type
      : Array.isArray(p.anyOf) ? "string|array" : "value";
    return `${name}${required.has(name) ? "*" : ""}:${type}`;
  };
  const ordered = [...names].sort((a, b) =>
    Number(required.has(b)) - Number(required.has(a)));
  let text = `args: ${ordered.slice(0, 8).map(fmt).join(", ")}`;
  if (ordered.length > 8) text += `, +${ordered.length - 8} optional`;
  if (tool === "browser_navigate") text += " (url or back required)";
  return text;
}

const clean = (text: string) => text.trim().replace(/\s+/g, " ");
const stripEnd = (text: string) => clean(text).replace(/[.!?]+$/, "");

export function extractSearchQuery(intent: string): string {
  const t = stripEnd(intent);
  const patterns = [
    /\b(?:search|look up|find|google)\s+(?:about|for|on)?\s+(.+)$/i,
    /\bsearch\s+(?:my\s+)?(?:files|drive|gmail|email|messages|threads)\s+(?:for\s+)?(.+)$/i,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m?.[1]) {
      return stripEnd(m[1].replace(/\s+in\s+(?:your\s+)?(?:cloud\s+)?browser$/i, ""));
    }
  }
  return "";
}

function normalizeUrl(raw: string): string {
  const value = stripEnd(raw).replace(/^<|>$/g, "");
  if (/^https?:\/\/[^\s]+$/i.test(value)) return value;
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(value)) {
    return `https://${value}`;
  }
  return "";
}

export function urlFromIntent(intent: string, tool = ""): string {
  const t = clean(intent);
  const explicit = t.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  if (explicit) return normalizeUrl(explicit);
  const search = extractSearchQuery(t);
  const domain = t.match(/\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|dev|app|co|edu|gov|me|info|xyz)\b(?:\/[^\s]*)?/i)?.[0];
  const wantsSearch = /\b(search|look up|google)\b/i.test(t)
    && !/\b(open|go to|visit|navigate to)\b/i.test(t);
  if (wantsSearch && search) {
    return `https://www.google.com/search?q=${encodeURIComponent(search)}`;
  }
  if (domain) return normalizeUrl(domain);
  if (wantsSearch && search) {
    return `https://www.google.com/search?q=${encodeURIComponent(search)}`;
  }
  if ((tool === "browser_open" || tool === "browser_navigate") && search) {
    return `https://www.google.com/search?q=${encodeURIComponent(search)}`;
  }
  return "";
}

function quoted(intent: string): string {
  const m = intent.match(/["“]([^"”]{1,500})["”]/) ?? intent.match(/'([^']{2,500})'/);
  return m ? clean(m[1]) : "";
}

function afterVerb(intent: string): string {
  const t = stripEnd(intent);
  const patterns = [
    /\b(?:saying|say|type|write|message|send|post|reply)\s+(?:that\s+)?(.+)$/i,
    /:\s*(.+)$/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m?.[1] && m[1].length > 1) return stripEnd(m[1]);
  }
  return "";
}

function extractForField(
  field: string,
  intent: string,
  tool: string,
): unknown {
  const lower = field.toLowerCase();
  const t = clean(intent);
  if (lower === "url" || lower === "link" || lower === "address" || lower === "href") {
    return urlFromIntent(t, tool) || undefined;
  }
  if (lower === "back") return /\bgo back\b|\bback a page\b/i.test(t) ? true : undefined;
  if (lower === "newtab" || lower === "new_tab") {
    return /\bnew tab\b/i.test(t) ? true : undefined;
  }
  if (lower === "submit") return /\b(submit|press enter|send it)\b/i.test(t) ? true : undefined;
  if (/^(query|q|search|keyword|keywords)$/.test(lower)) {
    return extractSearchQuery(t) || quoted(t) || undefined;
  }
  if (/^(text|message|body|content|note|observation|input)$/.test(lower)) {
    return quoted(t) || afterVerb(t) || undefined;
  }
  if (/^(title|name|subject|label)$/.test(lower)) {
    const m = t.match(/\b(?:called|named|titled|title|subject)\s+(.+)$/i);
    return quoted(t) || (m ? stripEnd(m[1]) : undefined);
  }
  if (/^(to|recipient|email|attendee|attendees)$/.test(lower)) {
    const emails = t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
    if (!emails?.length) return undefined;
    return lower === "attendees" ? emails : emails.join(", ");
  }
  if (/^(city|location|place)$/.test(lower)) {
    const m = t.match(/\b(?:weather|forecast|temperature)(?:\s+report)?\s+(?:in|for|at)\s+([A-Za-z][A-Za-z .'-]{1,40}?)(?:\s+from\s+|\s+on\s+|\s+please\b|$)/i)
      ?? t.match(/\bin\s+([A-Z][A-Za-z .'-]{1,40}?)(?:\s+from\s+|\s+please\b|$)/);
    return m ? stripEnd(m[1]) : quoted(t) ?? undefined;
  }
  if (/^(channel_id|channel|chat|room)$/.test(lower)) {
    return t.match(/#[a-z0-9_-]+/i)?.[0] ?? undefined;
  }
  if (/^(path|file|filename|filepath)$/.test(lower)) {
    const m = t.match(/\b[\w.-]+(?:\/[\w.-]+)+\b/) ?? t.match(/\b[\w-]+\.[a-z0-9]{1,8}\b/i);
    return m?.[0];
  }
  if (/^(command|cmd|code|script)$/.test(lower)) {
    const fenced = t.match(/`([^`]{2,2000})`/);
    if (fenced) return fenced[1];
    const m = t.match(/\b(?:run|execute)\s+(?:the\s+)?(?:command\s+)?(.+)$/i);
    return m ? stripEnd(m[1]) : undefined;
  }
  if (/^(ref|target|element|selector)$/.test(lower)) {
    return t.match(/\be\d+\b/)?.[0] ?? quoted(t) ?? undefined;
  }
  if (/^(limit|count|max|pagesize|page_size|part)$/.test(lower)) {
    const m = t.match(/\b(?:limit|top|first|show|part)\s+(\d{1,3})\b/i);
    return m ? Number(m[1]) : undefined;
  }
  if (/^(start|end|date|time|datetime|when)$/.test(lower)) {
    return t.match(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?\b/)?.[0] ?? undefined;
  }
  if (/^(language|lang)$/.test(lower)) {
    if (/\bpython\b/i.test(t)) return "python";
    if (/\b(javascript|node|js)\b/i.test(t)) return "javascript";
    return undefined;
  }
  if (/^(enabled|open|start|paused|allow|allowed)$/.test(lower)) {
    if (/\b(turn on|enable|open|start|allow|resume|unpause)\b/i.test(t)) {
      return lower === "paused" ? false : true;
    }
    if (/\b(turn off|disable|close|stop|block|pause)\b/i.test(t)) {
      return lower === "paused" ? true : false;
    }
  }
  return undefined;
}

const ALIASES: Record<string, string[]> = {
  url: ["link", "address", "href"],
  query: ["q", "search", "keyword", "keywords"],
  text: ["message", "body", "content"],
  message: ["text", "body", "content"],
  body: ["text", "message", "content"],
  content: ["text", "message", "body"],
  path: ["file", "filename", "filepath"],
  command: ["cmd", "code", "script"],
  code: ["command", "script"],
  target: ["ref", "selector", "element"],
  ref: ["target", "selector", "element"],
  channel_id: ["channel", "chat", "room"],
  title: ["name", "subject"],
  name: ["title", "label"],
};

function coerce(value: unknown, schema: Schema): { ok: boolean; value?: unknown } {
  if (value === undefined || value === null || value === "") return { ok: false };
  if (Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf)) {
    const options = (schema.anyOf ?? schema.oneOf) as unknown[];
    for (const option of options) {
      if (!isObject(option)) continue;
      const got = coerce(value, option);
      if (got.ok) return got;
    }
    // A plain string is acceptable for string|array fields (e.g. email to).
    if (typeof value === "string") return { ok: true, value };
    return { ok: false };
  }
  const type = typeof schema.type === "string" ? schema.type : "";
  let out: unknown = value;
  if (type === "string") {
    if (typeof value !== "string") return { ok: false };
    out = value.trim();
    if (!out) return { ok: false };
  } else if (type === "integer" || type === "number") {
    const n = typeof value === "number" ? value
      : typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim())
        ? Number(value) : NaN;
    if (!Number.isFinite(n)) return { ok: false };
    out = type === "integer" ? Math.trunc(n) : n;
    if (typeof schema.minimum === "number") out = Math.max(schema.minimum, out as number);
    if (typeof schema.maximum === "number") out = Math.min(schema.maximum, out as number);
  } else if (type === "boolean") {
    if (typeof value === "boolean") out = value;
    else if (typeof value === "string" && /^(true|yes|on)$/i.test(value.trim())) out = true;
    else if (typeof value === "string" && /^(false|no|off)$/i.test(value.trim())) out = false;
    else return { ok: false };
  } else if (type === "array") {
    const items = Array.isArray(value) ? value : [value];
    const itemSchema = isObject(schema.items) ? schema.items : {};
    const coerced: unknown[] = [];
    for (const item of items) {
      const got = coerce(item, itemSchema);
      if (!got.ok) return { ok: false };
      coerced.push(got.value);
    }
    out = typeof schema.maxItems === "number"
      ? coerced.slice(0, schema.maxItems) : coerced;
    if (typeof schema.minItems === "number" && (out as unknown[]).length < schema.minItems) {
      return { ok: false };
    }
  } else if (type === "object") {
    if (!isObject(value)) return { ok: false };
    const nested = planToolArguments({
      tool: "", inputSchema: schema, intent: "", provided: value,
    });
    // Nested objects with declared properties must validate; free-form
    // objects (app_call.arguments) pass through untouched.
    if (Object.keys(propsOf(schema)).length && !nested.ok) return { ok: false };
    out = Object.keys(propsOf(schema)).length ? nested.args : value;
  }
  if (Array.isArray(schema.enum)) {
    const hit = schema.enum.find((e) =>
      String(e).toLowerCase() === String(out).toLowerCase());
    if (hit === undefined) return { ok: false };
    out = hit;
  }
  if (typeof out === "string") {
    const text: string = out;
    if (typeof schema.minLength === "number" && text.length < schema.minLength) return { ok: false };
    if (typeof schema.maxLength === "number" && text.length > schema.maxLength) {
      out = text.slice(0, schema.maxLength);
    }
    if (schema.format === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return { ok: false };
    if ((schema.format === "uri" || schema.format === "url") && !normalizeUrl(text)) return { ok: false };
    if (typeof schema.pattern === "string") {
      try {
        if (!new RegExp(schema.pattern).test(text)) return { ok: false };
      } catch { /* hostile pattern: ignore, executor validates */ }
    }
  }
  return { ok: true, value: out };
}

function questionFor(tool: string, missing: string[]): string {
  const first = missing[0] ?? "detail";
  if (first === "url") return "Which page should I open? Say the site or what to search for.";
  if (first === "query") return "What should I search for?";
  if (first === "ref" || first === "target") return "Which link or button should I use?";
  if (first === "text" || first === "message" || first === "body") {
    return "What should the message say?";
  }
  if (first === "to" || first === "recipient" || first === "channel_id") {
    return "Who should I send it to?";
  }
  if (first === "path") return "Which file should I use?";
  if (first === "command" || first === "code") return "What command should I run?";
  if (first === "title" || first === "name") return "What should I call it?";
  if (first === "start" || first === "end" || first === "date") {
    return "When should that happen?";
  }
  const label = tool.replaceAll("_", " ") || "that";
  return `I need one more detail to ${label}: the ${first.replaceAll("_", " ")}. What is it?`;
}

export function planToolArguments(input: {
  tool: string;
  description?: string;
  inputSchema?: Schema;
  intent: string;
  provided?: Record<string, unknown>;
  /** Connector rejected args once; force re-derivation from intent. */
  repair?: boolean;
}): ToolArgPlan {
  const schema = input.inputSchema ?? {};
  const props = propsOf(schema);
  const provided = isObject(input.provided) ? input.provided : {};
  const args: Record<string, unknown> = {};
  const invalid: string[] = [];

  if (!Object.keys(props).length) {
    // Schema declares no properties (or none was published): keep the
    // caller's typed args, but still repair the browser semantic.
    Object.assign(args, provided);
    if ((input.tool === "browser_navigate" || input.tool === "browser_open")
      && !args.url && args.back !== true) {
      const url = urlFromIntent(input.intent, input.tool);
      if (url) args.url = url;
      else if (/\bgo back\b/i.test(input.intent)) args.back = true;
    }
    const missing = requiredOf(schema).filter((k) => args[k] === undefined);
    return {
      ok: !missing.length, args, missing, invalid,
      question: missing.length ? questionFor(input.tool, missing) : undefined,
      summary: summarizeArgs(args),
    };
  }

  for (const [field, fieldSchema] of Object.entries(props)) {
    let raw = provided[field];
    if (raw === undefined) {
      for (const alias of ALIASES[field] ?? []) {
        if (provided[alias] !== undefined) { raw = provided[alias]; break; }
      }
    }
    // URL fields: a bare domain from Live is repaired, never passed raw.
    if (field === "url" && typeof raw === "string") {
      raw = normalizeUrl(raw) || urlFromIntent(input.intent, input.tool) || raw;
    }
    let got = raw === undefined ? { ok: false } : coerce(raw, fieldSchema);
    if (!got.ok || input.repair) {
      const extracted = extractForField(field, input.intent, input.tool);
      if (extracted !== undefined) {
        const repaired = coerce(extracted, fieldSchema);
        if (repaired.ok) got = repaired;
      }
    }
    if (got.ok) args[field] = got.value;
    else if (raw !== undefined) invalid.push(field);
    else if (fieldSchema.default !== undefined) {
      const d = coerce(fieldSchema.default, fieldSchema);
      if (d.ok) args[field] = d.value;
    }
  }

  // Conditional contract the published schema does not encode:
  // browser_navigate needs url OR back:true (screenshot 2026-12-22).
  if ((input.tool === "browser_navigate" || input.tool === "browser_open")
    && props.url && !args.url && args.back !== true) {
    const url = urlFromIntent(input.intent, input.tool);
    if (url) args.url = url;
    else if (/\bgo back\b/i.test(input.intent) && props.back) args.back = true;
  }

  const missing = requiredOf(schema).filter((k) => args[k] === undefined);
  if ((input.tool === "browser_navigate" || input.tool === "browser_open")
    && props.url && !args.url && args.back !== true && !missing.includes("url")) {
    missing.push("url");
  }
  // anyOf/oneOf required alternatives at the top level.
  for (const key of ["anyOf", "oneOf"] as const) {
    const options = schema[key];
    if (!Array.isArray(options)) continue;
    const satisfied = options.some((option) =>
      isObject(option)
      && requiredOf(option).every((k) => args[k] !== undefined));
    if (!satisfied) {
      for (const option of options) {
        if (!isObject(option)) continue;
        for (const k of requiredOf(option)) {
          if (args[k] === undefined && !missing.includes(k)) missing.push(k);
        }
        break;
      }
    }
  }

  return {
    ok: !missing.length,
    args,
    missing,
    invalid,
    question: missing.length ? questionFor(input.tool, missing) : undefined,
    summary: summarizeArgs(args),
  };
}

export function summarizeArgs(args: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["url", "query", "title", "name", "path", "channel_id", "to"]) {
    const v = args[key];
    if (typeof v === "string" && v) parts.push(v.slice(0, 90));
  }
  return parts.join(" · ");
}

/** Bounded result for Live: compact, never a raw dump. */
export function compactToolResult(result: Record<string, unknown>): Record<string, unknown> {
  const note = outputNote(sanitizeOutputs(result.outputs));
  const text = [compactResultText(String(result.result ?? result.message ?? ""), 1200), note]
    .filter(Boolean).join(" ");
  return {
    status: result.needs_confirmation ? "needs_confirmation"
      : result.error ? "blocked" : "done",
    ...(text ? { result: text } : {}),
    ...(result.needs_confirmation
      ? { question: String(result.message ?? "Should I go ahead?").slice(0, 240) }
      : {}),
  };
}

export type ToolErrorKind =
  | "invalid-args" | "permission" | "paused" | "not-connected"
  | "timeout" | "network" | "quota" | "generic";

/** Plain-words tool failure. Raw connector wording never leaks. */
export function plainToolError(error: unknown): { kind: ToolErrorKind; message: string } {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/pass a url|required|invalid (argument|parameter|input)|missing.*(argument|parameter|field)|must be|expected .*got/i.test(raw)) {
    return { kind: "invalid-args", message: "I did not have the right details for that yet, so nothing ran." };
  }
  if (/permission|not allowed|blocked by|scope/i.test(raw)) {
    return { kind: "permission", message: "That action is turned off in your permissions, so Starfall stopped it." };
  }
  if (/paused/i.test(raw)) {
    return { kind: "paused", message: "That connector is paused, so nothing ran." };
  }
  if (/not connected|no longer|disconnected|unauthorized|forbidden|\b40[13]\b/i.test(raw)) {
    return { kind: "not-connected", message: "That connector is not connected anymore. Reconnect it in Settings and try again." };
  }
  if (/timed out|timeout|took too long/i.test(raw)) {
    return { kind: "timeout", message: "That took too long, so Starfall stopped waiting. Nothing else was touched." };
  }
  if (/quota|rate limit|too many|429/i.test(raw)) {
    return { kind: "quota", message: "That hit its free limit for now. Please try again in a little while." };
  }
  if (/network|failed to fetch|connection|econn|socket/i.test(raw)) {
    return { kind: "network", message: "I could not reach that connector. Check the connection and try again." };
  }
  return { kind: "generic", message: "That did not work. Nothing else was touched." };
}
