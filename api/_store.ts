// Starfall cloud store adapter — pluggable encrypted-vault store for Cloudflare.
// Values stored here are already AES-GCM encrypted by callers (api/_cloud.ts)
// or are ciphertext-only documents; this adapter never sees plain secrets.

export interface StoreGetResult {
  statusCode: number;
  stream: ReadableStream<Uint8Array> | null;
}

export interface StoreDriver {
  get(pathname: string): Promise<string | null>;
  put(pathname: string, body: string): Promise<void>;
  del(pathname: string): Promise<void>;
  list(options: { prefix: string; limit?: number }): Promise<{ blobs: { pathname: string }[] }>;
}

let activeDriver: StoreDriver | null = null;

/** Register the Cloudflare Durable Object / SQLite / KV store driver. */
export function setStoreDriver(driver: StoreDriver | null): void {
  activeDriver = driver;
}

export function storeConfigured(): boolean {
  return activeDriver !== null;
}

function requireDriver(): StoreDriver {
  if (!activeDriver) throw new Error("Cloudflare store driver not configured.");
  return activeDriver;
}

export async function get(pathname: string): Promise<StoreGetResult | null> {
  const text = await requireDriver().get(pathname);
  if (text === null) return null;
  return {
    statusCode: 200,
    stream: new Response(text).body as ReadableStream<Uint8Array>,
  };
}

export async function put(pathname: string, body: string): Promise<void> {
  await requireDriver().put(pathname, body);
}

export async function del(pathname: string): Promise<void> {
  await requireDriver().del(pathname);
}

export async function list(
  options: { prefix: string; limit?: number },
): Promise<{ blobs: { pathname: string }[] }> {
  return requireDriver().list(options);
}
