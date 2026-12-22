// Starfall cloud store adapter — one encrypted-vault store, two hosts.
//
// Final home is Vercel (private Blob). While Vercel's Hobby daily
// deployment limit blocks shipping, the temporary Netlify deployment
// (Shifat 2026-12-22) uses Netlify Blobs with the exact same keys and
// AES-GCM ciphertext shapes, so nothing about the vault format, owner
// gate or sync protocol changes between hosts. Values stored here are
// already encrypted by callers (api/_cloud.ts encryptSecret) or are
// ciphertext-only documents; this adapter never sees plain secrets.
//
// Selection: STARFALL_STORE=netlify|vercel wins; otherwise Netlify's
// own runtime env (NETLIFY / SITE_ID + NETLIFY_BLOBS_CONTEXT) picks
// Netlify Blobs, and a Vercel Blob token picks Vercel Blob.

export type StoreKind = "netlify" | "vercel" | null;

export function storeKind(env: NodeJS.ProcessEnv = process.env): StoreKind {
  const forced = (env.STARFALL_STORE ?? "").trim().toLowerCase();
  if (forced === "netlify") return "netlify";
  if (forced === "vercel") return env.BLOB_READ_WRITE_TOKEN ? "vercel" : null;
  if (env.NETLIFY === "true" || env.NETLIFY_BLOBS_CONTEXT) return "netlify";
  if (env.BLOB_READ_WRITE_TOKEN) return "vercel";
  return null;
}

export function storeConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return storeKind(env) !== null;
}

/** True on the temporary Netlify deployment (no Vercel Sandbox there). */
export function isNetlify(env: NodeJS.ProcessEnv = process.env): boolean {
  return storeKind(env) === "netlify";
}

export interface StoreGetResult {
  statusCode: number;
  stream: ReadableStream<Uint8Array> | null;
}

const STORE_NAME = "starfall-vault";

async function netlifyStore() {
  const { getStore } = await import("@netlify/blobs");
  // Strong consistency: a vault write must be visible to the very next
  // read (sync, Upsy grant, connector save), never up-to-60s stale.
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

export async function get(pathname: string): Promise<StoreGetResult | null> {
  if (storeKind() === "netlify") {
    const store = await netlifyStore();
    const text = await store.get(pathname, { type: "text" });
    if (text === null) return null;
    return {
      statusCode: 200,
      stream: new Response(text).body as ReadableStream<Uint8Array>,
    };
  }
  const blob = await import("@vercel/blob");
  const result = await blob.get(pathname, { access: "private" });
  if (!result) return null;
  return { statusCode: result.statusCode, stream: result.stream };
}

export async function put(
  pathname: string,
  body: string,
): Promise<void> {
  if (storeKind() === "netlify") {
    const store = await netlifyStore();
    await store.set(pathname, body);
    return;
  }
  const blob = await import("@vercel/blob");
  await blob.put(pathname, body, {
    access: "private",
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });
}

export async function del(pathname: string): Promise<void> {
  if (storeKind() === "netlify") {
    const store = await netlifyStore();
    await store.delete(pathname);
    return;
  }
  const blob = await import("@vercel/blob");
  await blob.del(pathname);
}

export async function list(
  options: { prefix: string; limit?: number },
): Promise<{ blobs: { pathname: string }[] }> {
  if (storeKind() === "netlify") {
    const store = await netlifyStore();
    const { blobs } = await store.list({ prefix: options.prefix });
    return {
      blobs: blobs
        .slice(0, options.limit ?? 1000)
        .map((b) => ({ pathname: b.key })),
    };
  }
  const blob = await import("@vercel/blob");
  const result = await blob.list({ prefix: options.prefix, limit: options.limit });
  return { blobs: result.blobs.map((b) => ({ pathname: b.pathname })) };
}
