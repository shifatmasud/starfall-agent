// Starfall as an MCP server — other agents can use Starfall memory,
// scheduling and human confirm/speak, through the same encrypted cloud.
//
// Transport: MCP Streamable HTTP, JSON-RPC 2.0 (initialize, tools/list,
// tools/call, ping). Auth: GitHub session cookie (default-on account
// vault, server-side encrypted) OR the user's sync code in
// x-starfall-sync-code header (optional end-to-end copy; decrypts in
// memory for that call only — honest tradeoff, stated in README).
// Rate limited, size capped, nothing plain is logged.
import { get, put, storeConfigured} from "./_store.js";
import { readSession, sha256Hex } from "./_auth.js";
import { ensureAccount, syncAutomationFromAccount, writeAccount } from "./_account.js";
import { isDeploymentOwner, OWNER_ONLY_MESSAGE } from "./_owner.js";

const MAX_BYTES = 512 * 1024;
const hits = new Map<string, { count: number; resetAt: number }>();

const TOOLS = [
  { name: "starfall_memory_recall", description: "Recall what Starfall remembers about a topic.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "starfall_memory_remember", description: "Save a durable fact to Starfall memory. Never secrets.", inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["profile", "preference", "routine", "person", "place", "episode", "correction"] }, text: { type: "string" } }, required: ["text"] } },
  { name: "starfall_schedule_create", description: "Create a schedule from plain words, e.g. 'every weekday 9am open WhatsApp'.", inputSchema: { type: "object", properties: { words: { type: "string" } }, required: ["words"] } },
  { name: "starfall_schedule_list", description: "List Starfall schedules.", inputSchema: { type: "object", properties: {} } },
  { name: "starfall_speak", description: "Queue a message for Starfall to speak to the person on next sync/open.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "starfall_confirm", description: "Queue a yes/no question for the person; answer arrives as a memory episode after they respond in Starfall.", inputSchema: { type: "object", properties: { question: { type: "string" } }, required: ["question"] } },
];

interface Payload {
  records: Record<string, unknown>[];
  schedules: Record<string, unknown>[];
  messages: { id: string; text: string; createdAt: number }[];
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function cloudKeys(secret: string) {
  const vault = (await sha256Hex(`starfall-vault:${secret}`)).slice(0, 40);
  const auth = await sha256Hex(`starfall-auth:${secret}`);
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new TextEncoder().encode(vault), iterations: 210_000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return { vault, auth, key };
}

function rpc(id: unknown, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function rpcError(id: unknown, code: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
const textResult = (text: string) => ({ content: [{ type: "text", text }] });

async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return rpcError(null, -32000, "Starfall MCP server: POST JSON-RPC here. Tools: " + TOOLS.map((t) => t.name).join(", "));
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || entry.resetAt < now) hits.set(ip, { count: 1, resetAt: now + 60_000 });
  else if (++entry.count > 120) return rpcError(null, -32000, "slow down");

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return rpcError(null, -32000, "too large");
  let msg: { id?: unknown; method?: string; params?: Record<string, unknown> };
  try { msg = JSON.parse(raw); } catch { return rpcError(null, -32700, "parse error"); }
  const id = msg.id ?? null;

  if (msg.method === "initialize") {
    return rpc(id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "starfall", version: "0.4.0" },
    });
  }
  if (msg.method === "ping") return rpc(id, {});
  if (msg.method === "notifications/initialized") return new Response(null, { status: 202 });
  if (msg.method === "tools/list") return rpc(id, { tools: TOOLS });
  if (msg.method !== "tools/call") return rpcError(id, -32601, "method not found");

  const params = msg.params ?? {};
  const toolName = String(params.name ?? "");
  const args = (params.arguments ?? {}) as Record<string, string>;
  if (!TOOLS.some((t) => t.name === toolName)) return rpcError(id, -32602, "unknown tool");

  // Identity: GitHub session finds the vault; sync code decrypts it.
  const user = await readSession(req);
  const syncCode = (req.headers.get("x-starfall-sync-code") ?? "").trim().toLowerCase();
  if (!user && !syncCode) {
    return rpc(id, textResult("Sign in with GitHub or send x-starfall-sync-code so Starfall knows whose memory this is."));
  }
  if (!isDeploymentOwner(user)) return rpc(id, textResult(OWNER_ONLY_MESSAGE));
  if (!storeConfigured()) return rpc(id, textResult("Cloud memory store is not connected yet."));

  // Default-on account lane: GitHub session alone is enough. Memory +
  // 24/7 scheduling were auto-provisioned at login; no sync code needed.
  if (user && !syncCode) {
    const { account } = await ensureAccount(user.sub, user.login);
    const payload: Payload = {
      records: account.records, schedules: account.schedules, messages: account.messages,
    };
    const saveAccount = async () => {
      const saved = await writeAccount(user.sub, {
        ...account, records: payload.records, schedules: payload.schedules,
        messages: payload.messages,
      });
      await syncAutomationFromAccount(user.sub, saved, user.login);
    };
    const visibleA = payload.records.filter((r) => !r.deleted);
    if (toolName === "starfall_memory_recall") {
      if (!account.settings.memoryEnabled) return rpc(id, textResult("Memory is turned off for this account."));
      const words = String(args.query ?? "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      const found = visibleA.filter((r) =>
        words.some((w) => String(r.text ?? "").toLowerCase().includes(w)));
      return rpc(id, textResult(found.length
        ? found.map((r) => String(r.text)).join("; ")
        : "Nothing remembered about that yet."));
    }
    if (toolName === "starfall_memory_remember") {
      if (!account.settings.memoryEnabled) return rpc(id, textResult("Memory is turned off for this account, so nothing was saved."));
      const text = String(args.text ?? "").trim().slice(0, 500);
      if (!text || /\b(password|api[_ -]?key|secret|token|otp)\b/i.test(text)) {
        return rpc(id, textResult("Refused: empty or looks like a secret. Secrets never go in memory."));
      }
      payload.records.unshift({
        id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        kind: args.kind || "preference", text,
        createdAt: Date.now(), updatedAt: Date.now(), source: "synced", confidence: 0.85,
      });
      await saveAccount();
      return rpc(id, textResult(`Remembered: ${text}`));
    }
    if (toolName === "starfall_schedule_list") {
      const list = payload.schedules.filter((x) => !x.deleted);
      return rpc(id, textResult(list.length
        ? list.map((x) => `${String(x.title)} (${x.enabled ? "on" : "paused"})`).join("; ")
        : "No schedules yet. 24/7 scheduling is on by default for this account."));
    }
    if (toolName === "starfall_schedule_create") {
      const words = String(args.words ?? "").trim();
      if (!words) return rpc(id, textResult("Give me the scheduling words, like 'every weekday 9am open WhatsApp'."));
      payload.schedules.unshift({
        id: `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        title: words.slice(0, 60), actionText: words, kind: "time",
        recurrence: /weekday/i.test(words) ? "weekdays" : /every day|daily/i.test(words) ? "daily" : "once",
        time: "09:00", days: [], onceAt: null, timezone: account.settings.timezone,
        enabled: true, trusted: false, cloud: true, nextRunAt: null, lastRunAt: null,
        eventServerId: "", eventTool: "", eventCondition: "", pollMinutes: 15,
        createdAt: Date.now(), updatedAt: Date.now(),
      });
      await saveAccount();
      return rpc(id, textResult(`Schedule saved (24/7 on by default): ${words}. Starfall will set the exact time on next open.`));
    }
    if (toolName === "starfall_speak" || toolName === "starfall_confirm") {
      const text = String(args.text ?? args.question ?? "").trim().slice(0, 500);
      if (!text) return rpc(id, textResult("Nothing to say."));
      payload.messages.unshift({ id: `msg_${Date.now().toString(36)}`, text, createdAt: Date.now() });
      payload.messages = payload.messages.slice(0, 50);
      await saveAccount();
      return rpc(id, textResult("Queued. Starfall will speak it when the person next opens or syncs."));
    }
    return rpcError(id, -32602, "unknown tool");
  }

  const { vault, auth, key } = await cloudKeys(syncCode);
  const pathname = user
    ? `memory/${(await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40)}.json`
    : `memory/${vault}.json`;
  const authHash = user
    ? await sha256Hex(await sha256Hex(`starfall-auth:github:${user.sub}`))
    : await sha256Hex(auth);

  let payload: Payload = { records: [], schedules: [], messages: [] };
  try {
    const existing = await get(pathname);
    if (existing?.stream) {
      const stored = JSON.parse(await new Response(existing.stream).text()) as {
        authHash: string; iv: string; ciphertext: string;
      };
      if (stored.authHash !== authHash) return rpc(id, textResult("Wrong sync code for this cloud memory."));
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: unb64(stored.iv) }, key, unb64(stored.ciphertext),
      );
      payload = { ...payload, ...(JSON.parse(new TextDecoder().decode(plain)) as Payload) };
    }
  } catch {
    return rpc(id, textResult("Could not open cloud memory. The sync code may not match."));
  }

  const save = async () => {
    const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)),
    );
    await put(pathname, JSON.stringify({
      authHash, iv: b64(iv), ciphertext: b64(new Uint8Array(cipher)),
      updatedAt: Date.now(), version: 1,
    }));
  };

  const visible = payload.records.filter((r) => !r.deleted);
  if (toolName === "starfall_memory_recall") {
    const words = String(args.query ?? "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    const found = visible.filter((r) =>
      words.some((w) => String(r.text ?? "").toLowerCase().includes(w)));
    return rpc(id, textResult(found.length
      ? found.map((r) => String(r.text)).join("; ")
      : "Nothing remembered about that yet."));
  }
  if (toolName === "starfall_memory_remember") {
    const text = String(args.text ?? "").trim().slice(0, 500);
    if (!text || /\b(password|api[_ -]?key|secret|token|otp)\b/i.test(text)) {
      return rpc(id, textResult("Refused: empty or looks like a secret. Secrets never go in memory."));
    }
    payload.records.unshift({
      id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      kind: args.kind || "preference", text,
      createdAt: Date.now(), updatedAt: Date.now(), source: "synced", confidence: 0.85,
    });
    await save();
    return rpc(id, textResult(`Remembered: ${text}`));
  }
  if (toolName === "starfall_schedule_list") {
    const list = payload.schedules.filter((x) => !x.deleted);
    return rpc(id, textResult(list.length
      ? list.map((x) => `${String(x.title)} (${x.enabled ? "on" : "paused"})`).join("; ")
      : "No schedules yet."));
  }
  if (toolName === "starfall_schedule_create") {
    const words = String(args.words ?? "").trim();
    if (!words) return rpc(id, textResult("Give me the scheduling words, like 'every weekday 9am open WhatsApp'."));
    // Server stores the words as a schedule shell; the PWA parses exact
    // next-run on next sync/open with the same parser as voice.
    payload.schedules.unshift({
      id: `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      title: words.slice(0, 60), actionText: words, kind: "time",
      recurrence: /weekday/i.test(words) ? "weekdays" : /every day|daily/i.test(words) ? "daily" : "once",
      time: "09:00", days: [], onceAt: null, timezone: "Asia/Dhaka",
      enabled: true, trusted: false, cloud: true, nextRunAt: null, lastRunAt: null,
      eventServerId: "", eventTool: "", eventCondition: "", pollMinutes: 15,
      createdAt: Date.now(), updatedAt: Date.now(),
    });
    await save();
    return rpc(id, textResult(`Schedule saved: ${words}. Starfall will set the exact time on next open.`));
  }
  if (toolName === "starfall_speak" || toolName === "starfall_confirm") {
    const text = String(args.text ?? args.question ?? "").trim().slice(0, 500);
    if (!text) return rpc(id, textResult("Nothing to say."));
    payload.messages.unshift({
      id: `msg_${Date.now().toString(36)}`, text, createdAt: Date.now(),
    });
    payload.messages = payload.messages.slice(0, 50);
    await save();
    return rpc(id, textResult("Queued. Starfall will speak it when the person next opens or syncs."));
  }
  return rpcError(id, -32602, "unknown tool");
}
export const POST = handler;
export const GET = handler;

