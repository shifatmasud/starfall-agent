// Upsy — the one server-side connector. Same server, zero split
// (Shifat 2026-12-21 22:37 Dhaka).
//
// One Connect tap: GET ?action=start runs OAuth entirely here (chaining
// Cloudflare sign-in first when needed, since the grant is stored per
// Starfall account). The token never reaches the browser. The live app
// speaks MCP to POST /api/upsy; this handler injects the server token
// and forwards to Upsy. The 24/7 executor uses the same grant.
//
// GET  ?action=status      -> { connected, signedIn }
// GET  ?action=start       -> 302 GitHub (if needed) -> Upsy authorize
// GET  ?code&state         -> OAuth callback, stores grant, back to app
// POST ?action=disconnect  -> clears the one grant
// POST/GET/DELETE (no action) -> MCP proxy with the server token
import {
  writeProfileRetry, encryptSecret, decryptSecret, json,
  rateLimited, clientIp,
} from "./_cloud.js";
import { profileFor } from "./_profile.js";
import { ownerOnlyResponse, isHostedUser } from "./_owner.js";
import { HOSTED_CAP_MESSAGE } from "./_hosted.js";
import { readSession } from "./_auth.js";
import {
  UPSY_CONNECT_URL, UPSY_AUTHORIZE, UPSY_TOKEN,
  UPSY_SERVER_ID, migrateUpsy, upsyConnected, storeUpsyGrant, freshUpsyAccess,
  clientMetadata, upsyClientId, upsyHealthDue,
} from "./_upsy.js";
import { storeConfigured } from "./_store.js";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  // CIMD document Upsy fetches to identify this deployment. Public,
  // no account data, must answer even before Blob is provisioned.
  if (url.searchParams.get("action") === "client-metadata") {
    return json(clientMetadata(url.origin));
  }
  if (isHostedUser(await readSession(req))) return json({ error: HOSTED_CAP_MESSAGE, code: "hosted-cap" }, 403);
  if (!storeConfigured()) {
    return json({ error: "server not configured" }, 503);
  }
  if (rateLimited(`upsy:${clientIp(req)}`, 240)) return json({ error: "slow down" }, 429);
  const back = (result: string) => new Response(null, {
    status: 302,
    headers: { Location: `/#/settings/connectors?upsy=${result}` },
  });
  const action = url.searchParams.get("action");

  // OAuth callback (session cookie rides along on the top-level redirect).
  if (url.searchParams.get("error")) return back("failed");
  const code = url.searchParams.get("code");
  if (code) {
    const ctx = await profileFor(req);
    if (!ctx) return back("failed");
    migrateUpsy(ctx.profile);
    if (!ctx.profile.upsy?.pendingEnc) return back("failed");
    try {
      const pending = JSON.parse(await decryptSecret(ctx.profile.upsy.pendingEnc)) as
        { verifier: string; state: string; exp: number; clientId?: string };
      const iss = url.searchParams.get("iss");
      if (pending.state !== url.searchParams.get("state") || pending.exp < Date.now()
        || (iss && iss.replace(/\/$/, "") !== "https://upsy.ai")) {
        return back("failed");
      }
      const res = await fetch(UPSY_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code", code,
          redirect_uri: `${url.origin}/api/upsy`,
          client_id: pending.clientId ?? ctx.profile.upsy.clientId,
          code_verifier: pending.verifier,
          resource: UPSY_CONNECT_URL,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json().catch(() => null) as
        { access_token?: string; refresh_token?: string; expires_in?: number } | null;
      if (!res.ok || !data?.access_token) return back("failed");
      await storeUpsyGrant(ctx.profile, {
        clientId: pending.clientId ?? ctx.profile.upsy.clientId,
        access: data.access_token, refresh: data.refresh_token,
        expiresIn: data.expires_in,
      });
      await writeProfileRetry(ctx.vault, ctx.profile);
      return back("connected");
    } catch { return back("failed"); }
  }

  if (action === "status") {
    const ctx = await profileFor(req);
    if (!ctx) return json({ connected: false, signedIn: false });
    let changed = migrateUpsy(ctx.profile);
    // Self-heal on app open: a due grant refreshes here, before any
    // tool call can hit an expired token. Single-flight + backoff in
    // freshUpsyAccess keep this from churning.
    if (upsyConnected(ctx.profile) && upsyHealthDue(ctx.profile)) {
      const fresh = await freshUpsyAccess(ctx.profile);
      changed = changed || fresh.changed;
    }
    if (changed) await writeProfileRetry(ctx.vault, ctx.profile);
    const g = ctx.profile.upsy;
    return json({
      connected: upsyConnected(ctx.profile), signedIn: true,
      healthy: upsyConnected(ctx.profile) && !g?.needsReconnect,
      needsReconnect: Boolean(g?.needsReconnect && !g?.disconnected),
      lastOkAt: g?.lastOkAt ?? null,
    });
  }

  if (action === "start") {
    const ctx = await profileFor(req);
    // Not signed in to Starfall yet: GitHub first, then straight back
    // here — still one Connect tap from the person's side.
    if (!ctx) {
      return new Response(null, {
        status: 302, headers: { Location: "/api/auth/cloudflare?next=upsy" },
      });
    }
    migrateUpsy(ctx.profile);
    const redirectUri = `${url.origin}/api/upsy`;
    // CIMD: client_id is this deployment's metadata URL. No dynamic
    // registration — that is rate-limited per IP and Vercel egress is
    // shared, which silently broke Connect. The pending client id
    // rides in pendingEnc and only replaces the working grant on
    // callback, so a failed reconnect breaks nothing.
    const clientId = upsyClientId(url.origin);
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    ctx.profile.upsy = {
      clientId: ctx.profile.upsy?.clientId ?? clientId,
      ...ctx.profile.upsy,
      pendingAt: Date.now(),
      pendingEnc: await encryptSecret(JSON.stringify(
        { verifier, state, exp: Date.now() + 10 * 60_000, clientId })),
    };
    await writeProfileRetry(ctx.vault, ctx.profile);
    const authorize = new URL(UPSY_AUTHORIZE);
    authorize.search = new URLSearchParams({
      response_type: "code", client_id: clientId, redirect_uri: redirectUri,
      code_challenge: challenge, code_challenge_method: "S256",
      state, resource: UPSY_CONNECT_URL,
    }).toString();
    return new Response(null, { status: 302, headers: { Location: authorize.toString() } });
  }

  // Everything below needs the signed-in account + same origin.
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  const ctx = await profileFor(req);
  if (!ctx) return ownerOnlyResponse();

  if (req.method === "POST" && action === "disconnect") {
    migrateUpsy(ctx.profile);
    // Tombstone, not deletion: a stale concurrent write must not
    // resurrect the grant, and accidental wipes cannot clear it.
    ctx.profile.upsy = {
      clientId: ctx.profile.upsy?.clientId ?? upsyClientId(url.origin),
      updatedAt: Date.now(), pendingAt: Date.now(), disconnected: true,
    };
    ctx.profile.servers = ctx.profile.servers.filter((s) => s.id !== UPSY_SERVER_ID);
    await writeProfileRetry(ctx.vault, ctx.profile);
    return json({ ok: true, connected: false });
  }
  if (action) return json({ error: "unknown action" }, 400);

  // MCP proxy: browser -> same server -> Upsy, token injected here only.
  if (!["POST", "GET", "DELETE"].includes(req.method)) {
    return json({ error: "method not allowed" }, 405);
  }
  if (!upsyConnected(ctx.profile)) {
    return json({ error: "Upsy is not connected yet. Tap Connect Upsy." }, 401);
  }
  const body = req.method === "POST" ? await req.text() : undefined;
  if (body && body.length > 1_000_000) return json({ error: "request too large" }, 413);

  const forward = async (token: string) => {
    const headers: Record<string, string> = {
      Accept: req.headers.get("accept") ?? "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    };
    const contentType = req.headers.get("content-type");
    if (contentType) headers["Content-Type"] = contentType;
    for (const name of ["mcp-session-id", "mcp-protocol-version", "last-event-id"]) {
      const value = req.headers.get(name);
      if (value) headers[name] = value;
    }
    return fetch(UPSY_CONNECT_URL, {
      method: req.method, headers, body, redirect: "manual",
      signal: AbortSignal.timeout(55_000),
    });
  };

  try {
    let { token, changed } = await freshUpsyAccess(ctx.profile);
    if (!token) {
      if (changed) await writeProfileRetry(ctx.vault, ctx.profile);
      return json({ error: "Upsy sign-in expired. Reconnecting automatically." }, 401);
    }
    let upstream = await forward(token);
    if (upstream.status === 401 || upstream.status === 403) {
      // Access token died early: refresh once and replay (a 401 means
      // the call never ran upstream, so replay cannot duplicate it).
      const retry = await freshUpsyAccess(ctx.profile);
      changed = changed || retry.changed;
      if (retry.token && retry.token !== token) {
        token = retry.token;
        upstream = await forward(token);
      }
    }
    if (changed) await writeProfileRetry(ctx.vault, ctx.profile);
    const resHeaders = new Headers();
    for (const name of ["content-type", "mcp-session-id", "mcp-protocol-version", "cache-control"]) {
      const value = upstream.headers.get(name);
      if (value) resHeaders.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: resHeaders });
  } catch {
    return json({ error: "Upsy could not be reached. Try again in a moment." }, 502);
  }
}
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
