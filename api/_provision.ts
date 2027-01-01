// Quota split: hosted site is entry only. Each user's Starfall is
// provisioned into THEIR Cloudflare account (their Worker, their DO
// SQLite, their cron, their free quota) with a one-time OAuth token
// used for provisioning and then discarded — never stored, never
// refreshed (no offline_access). Updates re-consent the same way and
// preserve existing secrets (vault key must never rotate) via
// keep_bindings; only a fresh one-time HANDOFF_SECRET is set so the
// entry can hand the signed-in session to the user's own home.
// Scopes verified against Cloudflare docs 2026-12-22: OAuth scope ids
// match API token permission names; Workers Scripts Edit covers script
// upload, assets upload, subdomain and schedules.
export const PROVISION_SCOPES = "account-settings.read workers-scripts.admin";
export interface ReleaseAsset { path: string; hash: string; size: number; type: string; base64?: string; blob?: Blob }
export interface Release { workerJs: string | Blob; assets: ReleaseAsset[]; version: string }
export interface ProvisionInput {
  accountId: string; email: string; accessToken: string;
  release: Release; scriptName?: string; entryUrl?: string;
  fetchFn?: typeof fetch; randomSecret?: () => string;
  loadAsset?: (asset: ReleaseAsset) => Promise<Blob>;
}
const API = "https://api.cloudflare.com/client/v4";
function secret(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
async function cf(fetchFn: typeof fetch, token: string, path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetchFn(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30000) });
  const body = await res.json().catch(() => ({})) as any;
  if (!res.ok || body.success === false) throw new Error(`Cloudflare provision failed (${res.status}): ${body.errors?.[0]?.message ?? "unknown"}`);
  return body.result;
}
export function provisionMetadata(input: { assetsJwt: string; accountId: string; email: string; secrets: Record<string,string>; entryUrl?: string; version?: string; update?: boolean }) {
  return {
    main_module: "worker.js",
    compatibility_date: "2026-12-22",
    compatibility_flags: ["nodejs_compat"],
    assets: { jwt: input.assetsJwt, config: { run_worker_first: ["/api/*", "/mcp", "/.well-known/*"] } },
    bindings: [
      { type: "assets", name: "ASSETS" },
      { type: "durable_object_namespace", name: "OWNER", class_name: "StarfallOwner" },
      { type: "browser", name: "BROWSER" },
      { type: "plain_text", name: "STARFALL_STORE", text: "cloudflare" },
      { type: "plain_text", name: "STARFALL_MODE", text: "owner" },
      { type: "plain_text", name: "STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID", text: input.accountId },
      { type: "plain_text", name: "STARFALL_OWNER_EMAIL", text: input.email },
      ...(input.entryUrl ? [{ type: "plain_text", name: "STARFALL_ENTRY_URL", text: input.entryUrl }] : []),
      ...(input.version ? [{ type: "plain_text", name: "STARFALL_RELEASE_VERSION", text: input.version }] : []),
      ...Object.entries(input.secrets).map(([name, text]) => ({ type: "secret_text", name, text })),
    ],
    // Update: keep every existing secret (AUTH_SECRET keys the vault);
    // supplied HANDOFF_SECRET overrides, the rest are preserved.
    ...(input.update ? { keep_bindings: ["secret_text"] } : { migrations: { new_tag: "v1", new_sqlite_classes: ["StarfallOwner"] } }),
    observability: { enabled: true },
  };
}
function assetBlob(asset: ReleaseAsset): Blob {
  if (asset.blob) return asset.blob;
  if (asset.base64) return new Blob([Uint8Array.from(atob(asset.base64), c => c.charCodeAt(0))], { type: asset.type });
  throw new Error(`Release asset has no content: ${asset.path}`);
}
export async function provisionOwnStarfall(input: ProvisionInput): Promise<{ url: string; scriptName: string; updated: boolean; handoffSecret: string; warnings: string[] }> {
  const fetchFn = input.fetchFn ?? fetch;
  const scriptName = input.scriptName ?? "starfall";
  const acct = `/accounts/${input.accountId}`;
  // Existing home? Then this is an update: preserve secrets + DO.
  const existing = await cf(fetchFn, input.accessToken, `${acct}/workers/scripts/${scriptName}/settings`).catch(() => null);
  const updated = Boolean(existing);
  // 1. Assets upload session on the user's account.
  const manifest: Record<string, { hash: string; size: number }> = {};
  for (const a of input.release.assets) manifest[a.path] = { hash: a.hash, size: a.size };
  const session = await cf(fetchFn, input.accessToken, `${acct}/workers/scripts/${scriptName}/assets-upload-session`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ manifest }),
  });
  let completionJwt: string = session.jwt;
  const byHash = new Map(input.release.assets.map(a => [a.hash, a]));
  for (const bucket of (session.buckets ?? []) as string[][]) {
    const form = new FormData();
    // Prepare bucket assets in parallel (load+base64); upload stays
    // sequential per bucket because each returns the completion JWT.
    const prepared = await Promise.all(bucket.map(async (hash) => {
      const asset = byHash.get(hash);
      if (!asset) throw new Error(`Release asset missing for hash ${hash}`);
      // Inline content wins: _headers/_redirects are Cloudflare config,
      // never served as fetchable assets (loadAsset 404s on them), so
      // the release inlines them base64 in the manifest.
      const blob = (asset.base64 || asset.blob) ? assetBlob(asset)
        : input.loadAsset ? await input.loadAsset(asset) : assetBlob(asset);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = ""; for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { hash, type: asset.type, body: btoa(bin) };
    }));
    for (const a of prepared) form.append(a.hash, new Blob([a.body], { type: a.type }), a.hash);
    const up = await cf(fetchFn, session.jwt, `${acct}/workers/assets/upload?base64=true`, { method: "POST", body: form });
    if (up?.jwt) completionJwt = up.jwt;
  }
  // 2. Worker script + DO migration (new) + bindings + secrets.
  const gen = input.randomSecret ?? secret;
  const handoffSecret = gen();
  const secrets: Record<string,string> = updated
    ? { HANDOFF_SECRET: handoffSecret }
    : { AUTH_SECRET: gen(), CRON_SECRET: gen(), HANDOFF_SECRET: handoffSecret };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(provisionMetadata({ assetsJwt: completionJwt, accountId: input.accountId, email: input.email, secrets, entryUrl: input.entryUrl, version: input.release.version, update: updated }))], { type: "application/json" }));
  const workerBlob = new Blob(
    [typeof input.release.workerJs === "string" ? input.release.workerJs : await input.release.workerJs.arrayBuffer()],
    { type: "application/javascript+module" });
  form.append("worker.js", workerBlob, "worker.js");
  await cf(fetchFn, input.accessToken, `${acct}/workers/scripts/${scriptName}`, { method: "PUT", body: form });
  // 3. workers.dev subdomain (create on fresh accounts) + enable + cron.
  let sub = await cf(fetchFn, input.accessToken, `${acct}/workers/subdomain`).catch(() => null);
  if (!sub?.subdomain) {
    const base = (input.email.split("@")[0] || "starfall").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "") || "starfall";
    const suffix = input.accountId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
    for (const candidate of [base, `${base}-starfall`, `starfall-${base}`, ...(suffix ? [`${base}-${suffix}`] : [])]) {
      sub = await cf(fetchFn, input.accessToken, `${acct}/workers/subdomain`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subdomain: candidate }),
      }).catch(() => null);
      if (sub?.subdomain) break;
    }
    if (!sub?.subdomain) throw new Error("Cloudflare provision failed: could not create a workers.dev subdomain");
  }
  // Home exists from here: enable/cron failure is a partial setup to
  // report honestly, never a failed provision that strands the user
  // (re-running Create retries both on the update path).
  const warnings: string[] = [];
  await cf(fetchFn, input.accessToken, `${acct}/workers/scripts/${scriptName}/subdomain`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }),
  }).catch(() => { warnings.push("subdomain"); });
  await cf(fetchFn, input.accessToken, `${acct}/workers/scripts/${scriptName}/schedules`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify([{ cron: "*/5 * * * *" }, { cron: "0 3 * * *" }]),
  }).catch(() => { warnings.push("cron"); });
  return { url: `https://${scriptName}.${sub.subdomain}.workers.dev`, scriptName, updated, handoffSecret, warnings };
}
