// Starfall cloud memory — Vercel Blob (private store "starfall-memory").
//
// The browser encrypts memory with a key derived from the user's sync
// secret before upload. This function only ever sees ciphertext + an auth
// token whose SHA-256 hash is stored beside the blob. The sync secret and
// the encryption key never reach the server, and plain memory is never
// logged. One blob per vault: memory/<vaultId>.json
// Guards: same-origin only, size cap, per-IP/vault rate limit (best
// effort, per instance), no-store responses.
import { del, get, put, storeConfigured} from "./_store.js";
import { readSession } from "./_auth.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";

const MAX_BYTES = 512 * 1024;
const VAULT_RE = /^[a-f0-9]{32,64}$/;
const hits = new Map<string, { count: number; resetAt: number }>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function rateLimited(key: string): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > 60;
}

interface StoredVault {
  authHash: string;
  iv: string;
  ciphertext: string;
  updatedAt: number;
  version: number;
}

async function readVault(pathname: string): Promise<StoredVault | null> {
  try {
    const result = await get(pathname);
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const text = await new Response(result.stream).text();
    const parsed = JSON.parse(text) as StoredVault;
    if (!parsed.authHash || !parsed.ciphertext || !parsed.iv) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  if (!storeConfigured()) {
    return json({ error: "cloud memory store is not connected yet" }, 503);
  }
  // Two identity routes, same encrypted store:
  //  - sync code: vault + auth derived client-side from the code.
  //  - GitHub session (?mode=github): vault derived server-side from the
  //    GitHub account id; ciphertext still needs the sync code to read.
  let vault = url.searchParams.get("vault") ?? "";
  let auth = req.headers.get("x-starfall-auth") ?? "";
  // Owner-quota isolation: writes create Blob storage on the owner's
  // project, so only the deployment owner may write. Others may read
  // or delete a vault they already have, never create new storage.
  if (req.method !== "GET" && req.method !== "DELETE"
    && url.searchParams.get("mode") !== "github") return ownerOnlyResponse();
  if (url.searchParams.get("mode") === "github") {
    const user = await readSession(req);
    if (!user) return json({ error: "sign in with GitHub first" }, 401);
    if (!isDeploymentOwner(user) && req.method !== "GET" && req.method !== "DELETE") {
      return ownerOnlyResponse();
    }
    vault = (await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40);
    auth = await sha256Hex(`starfall-auth:github:${user.sub}`);
  }
  if (!VAULT_RE.test(vault) || auth.length < 32 || auth.length > 200) {
    return json({ error: "bad vault or auth" }, 400);
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(`${ip}:${vault}`)) return json({ error: "slow down" }, 429);

  const pathname = `memory/${vault}.json`;
  const authHash = await sha256Hex(auth);
  const existing = await readVault(pathname);
  if (existing && existing.authHash !== authHash) {
    return json({ error: "wrong sync code for this vault" }, 401);
  }

  if (req.method === "GET") {
    if (!existing) return json({ error: "no cloud memory yet" }, 404);
    return json({
      iv: existing.iv, ciphertext: existing.ciphertext,
      updatedAt: existing.updatedAt, version: existing.version,
    });
  }

  if (req.method === "PUT" || req.method === "POST") {
    const raw = await req.text();
    if (raw.length > MAX_BYTES) return json({ error: "memory too large" }, 413);
    let body: { iv?: string; ciphertext?: string };
    try { body = JSON.parse(raw) as typeof body; } catch {
      return json({ error: "bad json" }, 400);
    }
    if (!body.iv || !body.ciphertext || body.ciphertext.length > MAX_BYTES) {
      return json({ error: "missing ciphertext" }, 400);
    }
    const stored: StoredVault = {
      authHash,
      iv: body.iv,
      ciphertext: body.ciphertext,
      updatedAt: Date.now(),
      version: 1,
    };
    await put(pathname, JSON.stringify(stored));
    return json({ ok: true, updatedAt: stored.updatedAt });
  }

  if (req.method === "DELETE") {
    if (!existing) return json({ ok: true, deleted: false });
    await del(pathname);
    return json({ ok: true, deleted: true });
  }

  return json({ error: "method not allowed" }, 405);
}

export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;

