// Starfall vault store — Cloudflare Free only (Shifat 2026-12-22).
// Canonical store is the single owner Durable Object's SQLite
// database (binding OWNER, class StarfallOwner): strongly consistent,
// transactional, no card-gated object storage, no fallback store.
// Same keys and same AES-GCM ciphertext as before; only the shelf
// changed. Worker handlers reach it through the DO stub; code running
// inside the DO (alarm/cron) uses the SQLite backend directly, never
// a self-fetch. In-memory store exists only for tests/local mocks.
import { AsyncLocalStorage } from "node:async_hooks";

export type StoreKind = "cloudflare" | "memory" | null;

export interface VaultBackend {
  // Optional signal: the caller's single deadline timer aborts it.
  // Backends without a signal create their own single timer instead —
  // never both (agy diagnosis 2026-12-25: two racing timers).
  get(key: string, signal?: AbortSignal): Promise<string | null>;
  put(key: string, value: string, signal?: AbortSignal): Promise<void>;
  delete(key: string, signal?: AbortSignal): Promise<void>;
  list(prefix: string, limit: number, signal?: AbortSignal): Promise<string[]>;
  /** Atomic compare-and-swap (bridge lesson: one DO token store).
   * expected null = key absent/empty. Returns true if swapped. */
  cas(key: string, expected: string | null, value: string, signal?: AbortSignal): Promise<boolean>;
}

// Store deadline (2026-12-25 consent hang): the owner DO is
// single-threaded, so a busy/locked DO (alarm cron, big sync writes)
// queued vault calls unbounded — Consent Connect sat on
// "Connecting…" ~2 minutes. Every store op now deadlines; reads
// retry once (lock usually clears in seconds), writes deadline
// without retry (a queued write may still land; callers re-tap).
export class StoreTimeoutError extends Error {
  // Context is op + key shelf only ("get accounts/"): enough for
  // Sentry to prove which op queued (STARFALL-7), never a vault id.
  constructor(context = "") {
    super(`Starfall store took too long${context ? ` (${context})` : ""}`);
    this.name = "StoreTimeoutError";
  }
}
const shelfOf = (key: string): string => `${key.split("/")[0] || "root"}/`;
export const isStoreTimeout = (e: unknown): boolean =>
  e instanceof StoreTimeoutError || (e as { name?: string } | null)?.name === "StoreTimeoutError";
export function vaultTimeoutMs(): number {
  // Parse defensively (agy 2026-12-25): an empty/whitespace env var
  // used to parse as Number("") === 0, clamp to 50ms, and make every
  // vault op time out as "busy". Empty, zero, negative, or garbage
  // means "not set" — fall back to the default, never to 50ms.
  // Accepts plain ms ("250"), "500ms", or "2s".
  const raw = (process.env.STARFALL_VAULT_TIMEOUT_MS ?? "").trim().toLowerCase();
  if (!raw) return 10_000;
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*(ms|s)?$/);
  if (!m) return 10_000;
  const n = Number(m[1]) * (m[2] === "s" ? 1_000 : 1);
  if (!Number.isFinite(n) || n <= 0) return 10_000;
  return Math.min(60_000, Math.max(50, n));
}
// ONE timer per op: it aborts the backend call and rejects, so a
// queued DO request is cancelled instead of landing late. The signal
// is handed to the backend; backends must not start a second timer.
function deadline<T>(fn: (signal: AbortSignal) => Promise<T>, ms = vaultTimeoutMs(), context = ""): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new StoreTimeoutError(context));
    }, ms);
    fn(controller.signal).then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); });
  });
}
async function readWithRetry<T>(fn: (signal: AbortSignal) => Promise<T>, context = ""): Promise<T> {
  // Backoff cap budget (agy 2026-12-25): attempt + backoff + retry
  // share ONE timeout budget. The old shape (10s + immediate 10s
  // retry) doubled wall time past the consent watchdog. First
  // attempt gets 2/3, a capped backoff, retry gets what remains.
  const budget = vaultTimeoutMs();
  const started = Date.now();
  try { return await deadline(fn, Math.max(50, Math.floor(budget * 2 / 3)), context); }
  catch (e) {
    if (!isStoreTimeout(e)) throw e;
    const backoff = Math.min(250, Math.max(10, Math.floor(budget / 20)));
    await new Promise((r) => setTimeout(r, backoff));
    const remaining = budget - (Date.now() - started);
    return deadline(fn, Math.max(25, remaining), context); // one retry: DO lock usually clears fast
  }
}

// --- Durable Object SQLite backend (runs inside StarfallOwner) ---
export interface SqlLike {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}
export interface DurableStorageLike {
  sql: SqlLike;
  transactionSync<T>(fn: () => T): T;
}

// Values are chunked so no single SQLite row carries a whole vault
// payload (account sync alone can approach ~1 MB encrypted).
const CHUNK_CHARS = 65_536;

export function createSqliteVault(storage: DurableStorageLike): VaultBackend {
  let ready = false;
  const ensure = () => {
    if (ready) return;
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS vault_keys (key TEXT PRIMARY KEY, chunks INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
    );
    storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS vault_chunks (key TEXT NOT NULL, idx INTEGER NOT NULL, chunk TEXT NOT NULL, PRIMARY KEY (key, idx))",
    );
    // Scalability migration: content hash lets unchanged puts skip the
    // delete+reinsert of every chunk (whole-vault write amplification).
    const cols = storage.sql.exec("PRAGMA table_info(vault_keys)").toArray().map(r=>String(r.name));
    if (!cols.includes("hash")) storage.sql.exec("ALTER TABLE vault_keys ADD COLUMN hash TEXT");
    if (!cols.includes("bytes")) storage.sql.exec("ALTER TABLE vault_keys ADD COLUMN bytes INTEGER");
    ready = true;
  };
  return {
    async get(key) {
      ensure();
      const meta = storage.sql
        .exec("SELECT chunks FROM vault_keys WHERE key = ?", key)
        .toArray()[0];
      if (!meta) return null;
      const rows = storage.sql
        .exec("SELECT chunk FROM vault_chunks WHERE key = ? ORDER BY idx", key)
        .toArray();
      if (rows.length !== Number(meta.chunks)) {
        throw new Error("Starfall vault value is incomplete; refusing a partial read");
      }
      return rows.map((r) => String(r.chunk)).join("");
    },
    async put(key, value) {
      ensure();
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
      const hash = [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
      const prior = storage.sql.exec("SELECT hash FROM vault_keys WHERE key = ?", key).toArray()[0];
      if (prior && String(prior.hash ?? "") === hash) return; // unchanged: zero chunk writes
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_CHARS) {
        chunks.push(value.slice(i, i + CHUNK_CHARS));
      }
      if (chunks.length === 0) chunks.push("");
      // One transaction: readers never see a half-replaced value and
      // a shorter overwrite leaves no stale chunks behind.
      storage.transactionSync(() => {
        storage.sql.exec("DELETE FROM vault_chunks WHERE key = ?", key);
        storage.sql.exec(
          "INSERT OR REPLACE INTO vault_keys (key, chunks, updated_at, hash, bytes) VALUES (?, ?, ?, ?, ?)",
          key, chunks.length, Date.now(), hash, value.length,
        );
        chunks.forEach((chunk, idx) => {
          storage.sql.exec(
            "INSERT INTO vault_chunks (key, idx, chunk) VALUES (?, ?, ?)",
            key, idx, chunk,
          );
        });
      });
    },
    async delete(key) {
      ensure();
      storage.transactionSync(() => {
        storage.sql.exec("DELETE FROM vault_chunks WHERE key = ?", key);
        storage.sql.exec("DELETE FROM vault_keys WHERE key = ?", key);
      });
    },
    async cas(key, expected, value) {
      ensure();
      // Synchronous read-check-write inside the DO: no await between
      // check and swap, so parallel isolates cannot both win.
      const meta = storage.sql.exec("SELECT chunks FROM vault_keys WHERE key = ?", key).toArray()[0];
      const current = !meta ? null : storage.sql.exec(
        "SELECT chunk FROM vault_chunks WHERE key = ? ORDER BY idx", key,
      ).toArray().map((r) => String(r.chunk)).join("");
      if ((current || null) !== (expected || null)) return false;
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_CHARS) chunks.push(value.slice(i, i + CHUNK_CHARS));
      if (!chunks.length) chunks.push("");
      storage.transactionSync(() => {
        storage.sql.exec("DELETE FROM vault_chunks WHERE key = ?", key);
        storage.sql.exec(
          "INSERT OR REPLACE INTO vault_keys (key, chunks, updated_at, hash, bytes) VALUES (?, ?, ?, NULL, ?)",
          key, chunks.length, Date.now(), value.length);
        chunks.forEach((chunk, idx) => storage.sql.exec(
          "INSERT INTO vault_chunks (key, idx, chunk) VALUES (?, ?, ?)", key, idx, chunk));
      });
      return true;
    },
    async list(prefix, limit) {
      ensure();
      return storage.sql
        .exec(
          "SELECT key FROM vault_keys WHERE key >= ? AND key < ? ORDER BY key LIMIT ?",
          prefix, prefix + "\u{10FFFF}", limit,
        )
        .toArray()
        .map((r) => String(r.key));
    },
  };
}

// --- Worker-side client: same vault through the owner DO stub ---
export interface OwnerStubLike {
  fetch(input: string | Request, init?: RequestInit): Promise<Response>;
}

export function createDurableObjectVault(stub: OwnerStubLike): VaultBackend {
  const call = async (
    body: Record<string, unknown>, signal?: AbortSignal,
  ): Promise<Record<string, unknown>> => {
    // Single timer (agy 2026-12-25): with a caller signal, the
    // caller's deadline timer owns abort+reject and this adds none.
    // Without one (direct vault users), this timer aborts AND
    // rejects — a stub that ignores the signal still cannot hang.
    const controller = signal ? null : new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let res: Response;
    try {
      const fetching = stub.fetch("https://owner/vault", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: signal ?? controller!.signal,
      });
      res = controller
        ? await new Promise<Response>((resolve, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new StoreTimeoutError(`${String(body.op ?? "op")} ${shelfOf(String(body.key ?? body.prefix ?? ""))}`));
            }, vaultTimeoutMs());
            fetching.then(resolve, reject);
          })
        : await fetching;
    } catch (e) {
      // Abort of a queued DO request surfaces as AbortError; the
      // caller-facing truth is one thing: store took too long.
      if (isStoreTimeout(e)) throw e;
      if ((e as { name?: string })?.name === "AbortError")
        throw new StoreTimeoutError(`${String(body.op ?? "op")} ${shelfOf(String(body.key ?? body.prefix ?? ""))}`);
      throw e;
    } finally { if (timer) clearTimeout(timer); }
    if (!res.ok) throw new Error(`Starfall vault is unavailable (${res.status})`);
    return (await res.json()) as Record<string, unknown>;
  };
  return {
    async get(key, signal) {
      const r = await call({ op: "get", key }, signal);
      return typeof r.value === "string" ? r.value : null;
    },
    async put(key, value, signal) { await call({ op: "put", key, value }, signal); },
    async delete(key, signal) { await call({ op: "delete", key }, signal); },
    async cas(key, expected, value, signal) {
      const r = await call({ op: "cas", key, expected, value }, signal);
      return r.ok === true;
    },
    async list(prefix, limit, signal) {
      const r = await call({ op: "list", prefix, limit }, signal);
      return Array.isArray(r.keys) ? r.keys.map(String) : [];
    },
  };
}

// DO-side endpoint for the stub client above. Internal only: the
// stub is reachable solely from this Worker's own bindings.
export async function serveVaultRequest(vault: VaultBackend, req: Request): Promise<Response> {
  const json = (o: unknown, s = 200) =>
    new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "bad json" }, 400);
  const key = String(body.key ?? "");
  try {
    switch (body.op) {
      case "get": return json({ value: await vault.get(key) });
      case "put":
        if (typeof body.value !== "string") return json({ error: "value must be a string" }, 400);
        await vault.put(key, body.value);
        return json({ ok: true });
      case "delete": await vault.delete(key); return json({ ok: true });
      case "cas": {
        if (typeof body.value !== "string") return json({ error: "value must be a string" }, 400);
        const expected = typeof body.expected === "string" ? body.expected : null;
        return json({ ok: await vault.cas(key, expected, body.value) });
      }
      case "list": {
        const limit = Math.min(1000, Math.max(1, Number(body.limit ?? 1000) || 1000));
        return json({ keys: await vault.list(String(body.prefix ?? ""), limit) });
      }
      default: return json({ error: "unknown vault op" }, 400);
    }
  } catch {
    return json({ error: "vault operation failed" }, 500);
  }
}

// --- Request-scoped backend selection (no fallback) ---
const context = new AsyncLocalStorage<VaultBackend>();
export function runWithVault<T>(vault: VaultBackend, fn: () => Promise<T> | T): Promise<T> {
  return context.run(vault, async () => fn());
}

const mem = new Map<string, string>();
export function currentVault(): VaultBackend | null { return context.getStore() ?? null; }
export function createMemoryVault(map = new Map<string, string>()): VaultBackend {
  return {
    async get(k) { return map.get(k) ?? null; },
    async put(k, v) { map.set(k, v); },
    async delete(k) { map.delete(k); },
    async list(prefix, limit) { return [...map.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit); },
    async cas(k, expected, v) {
      if ((map.get(k) || null) !== (expected || null)) return false;
      map.set(k, v); return true;
    },
  };
}
export function storeKind(env: NodeJS.ProcessEnv = process.env): StoreKind {
  if (context.getStore()) return "cloudflare";
  if (env.STARFALL_STORE === "memory") return "memory";
  if (env.STARFALL_STORE === "cloudflare") return "cloudflare";
  return null;
}
export function storeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return storeKind(env) !== null;
}
export function isCloudflare(env: NodeJS.ProcessEnv = process.env): boolean {
  return storeKind(env) === "cloudflare";
}
export function isTemporaryHost(): boolean { return false; }

function backend(): VaultBackend | null {
  const vault = context.getStore();
  if (vault) return vault;
  if (process.env.STARFALL_STORE === "cloudflare") {
    // Declared Cloudflare but no owner DO bound into this request:
    // fail plainly instead of silently reading/writing anywhere else.
    throw new Error("Starfall Durable Object vault is not connected yet");
  }
  return null;
}

export interface StoreGetResult {
  statusCode: number;
  stream: ReadableStream<Uint8Array> | null;
}
const result = (text: string): StoreGetResult => ({
  statusCode: 200,
  stream: new Response(text).body as ReadableStream<Uint8Array>,
});

export async function get(pathname: string): Promise<StoreGetResult | null> {
  const vault = backend();
  if (!vault) {
    if (storeKind() === "memory") {
      const v = mem.get(pathname);
      return v === undefined ? null : result(v);
    }
    return null;
  }
  const v = await readWithRetry((signal) => vault.get(pathname, signal), `get ${shelfOf(pathname)}`);
  return v === null ? null : result(v);
}
export async function put(pathname: string, body: string): Promise<void> {
  const vault = backend();
  if (!vault) {
    if (storeKind() === "memory") { mem.set(pathname, body); return; }
    throw new Error("Starfall Durable Object vault is not connected yet");
  }
  await deadline((signal) => vault.put(pathname, body, signal), vaultTimeoutMs(), `put ${shelfOf(pathname)}`);
}
export async function del(pathname: string): Promise<void> {
  const vault = backend();
  if (!vault) {
    if (storeKind() === "memory") mem.delete(pathname);
    return;
  }
  await deadline((signal) => vault.delete(pathname, signal), vaultTimeoutMs(), `delete ${shelfOf(pathname)}`);
}
export async function list(
  options: { prefix: string; limit?: number },
): Promise<{ blobs: { pathname: string }[] }> {
  const limit = Math.min(1000, Math.max(1, options.limit ?? 1000));
  const vault = backend();
  if (!vault) {
    if (storeKind() === "memory") {
      return {
        blobs: [...mem.keys()]
          .filter((k) => k.startsWith(options.prefix))
          .sort()
          .slice(0, limit)
          .map((pathname) => ({ pathname })),
      };
    }
    return { blobs: [] };
  }
  const keys = await readWithRetry((signal) => vault.list(options.prefix, limit, signal), `list ${shelfOf(options.prefix)}`);
  return { blobs: keys.map((pathname) => ({ pathname })) };
}
export function __resetMemoryStore() { mem.clear(); }
/** Defer non-response work (thread persist) to waitUntil when the
 *  Worker shell registered one; false = caller must await it. */
export function deferBackground(p: Promise<unknown>): boolean {
  const w = (globalThis as { __STARFALL_WAITUNTIL?: (p: Promise<unknown>) => void }).__STARFALL_WAITUNTIL;
  if (!w) return false;
  w(p.catch(() => undefined)); return true;
}
