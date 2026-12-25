// Starfall MCP OAuth 2.1 authorization server (RFC 8414/9728/7591).
// One tap, Starfall's own consent only: authorize shows ONE Starfall
// page with ONE Connect button. No Cloudflare OAuth in the MCP flow —
// Cloudflare sign-in is only the identity check behind the Starfall
// session, and only when that session is missing (180-day sliding
// session, so normally never). Signed-in owner + tap Connect = code.
// MCP calls themselves accept only Authorization: Bearer.
import { maybeRenewSession, readSession, sha256Hex, signPayload, verifyPayload, type SessionUser } from "./_auth.js";
import { isDeploymentOwner } from "./_owner.js";
import { MCP_SCOPE, createCode, issueTokens, readClient, redeemCode, registerClient, revokeToken, rotateRefresh } from "./_mcp-auth.js";
import { isStoreTimeout } from "./_store.js";

const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), {
  status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
});
const err = (error: string, description: string, s = 400) => json({ error, error_description: description }, s);

function validRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  } catch { return false; }
}

interface AuthorizeParams { clientId: string; redirectUri: string; challenge: string; state: string; resource: string }
const paramsOf = (q: URLSearchParams, origin: string): AuthorizeParams => ({
  clientId: q.get("client_id") ?? "", redirectUri: q.get("redirect_uri") ?? "",
  challenge: q.get("code_challenge") ?? "", state: q.get("state") ?? "",
  resource: (q.get("resource") ?? `${origin}/mcp`).replace(/\/api\/mcp-server$/, "/mcp"),
});
const consentHash = (p: AuthorizeParams) =>
  sha256Hex(`starfall-consent:${p.clientId}|${p.redirectUri}|${p.challenge}|${p.state}`);

// The single consent page lives in the SPA (src/components/McpConsent.tsx)
// so it reuses the exact codebase Button — no invented server-side button
// styles. Signed in: one Connect button (POST). Signed out: same page,
// button signs in first and the tap already given counts as consent
// (signed token + cookie), so no second consent page.
async function consentPage(p: AuthorizeParams, clientName: string, signedIn: boolean, notice = ""): Promise<Response> {
  const q = new URLSearchParams({ response_type: "code", client_id: p.clientId,
    redirect_uri: p.redirectUri, code_challenge: p.challenge, code_challenge_method: "S256",
    ...(p.state ? { state: p.state } : {}), resource: p.resource,
    client_name: clientName, signed_in: signedIn ? "1" : "0", ...(notice ? { notice } : {}),
    // Signed consent in the URL itself: sign-in may finish in a
    // different browser context where the consent cookie never existed.
    sf_consent: await signPayload({ h: await consentHash(p) }, 600_000) });
  const headers: [string, string][] = [["Location", `/#/mcp-consent?${q}`], ["Cache-Control", "no-store"]];
  if (!signedIn) headers.push(["Set-Cookie",
    `starfall_mcp_consent=${await consentHash(p)}; HttpOnly; Secure; SameSite=Lax; Path=/api/oauth; Max-Age=600`]);
  return new Response(null, { status: 302, headers: headers as unknown as HeadersInit });
}

async function issueCodeRedirect(user: SessionUser, p: AuthorizeParams): Promise<Response> {
  const code = await createCode(user, p.clientId, p.redirectUri, p.challenge, p.resource);
  const back = new URL(p.redirectUri);
  back.searchParams.set("code", code);
  if (p.state) back.searchParams.set("state", p.state);
  const headers: [string, string][] = [["Location", back.toString()], ["Cache-Control", "no-store"],
    ["Set-Cookie", "starfall_mcp_consent=; HttpOnly; Secure; SameSite=Lax; Path=/api/oauth; Max-Age=0"]];
  const renewed = await maybeRenewSession(user);
  if (renewed) headers.push(["Set-Cookie", renewed]);
  return new Response(null, { status: 302, headers: headers as unknown as HeadersInit });
}

async function handler(req: Request): Promise<Response> {
  // Keep authorize params so a locked-store retry page can return
  // straight to consent (POST body is consumed by the inner handler).
  const retryParams = new URL(req.url).pathname === "/api/oauth/authorize"
    ? (req.method === "POST"
        ? await req.clone().text().catch(() => "")
        : new URL(req.url).search.slice(1))
    : "";
  try { return await handlerInner(req); }
  catch (e) {
    if (!isStoreTimeout(e)) throw e;
    // Locked/busy owner store (2026-12-25): Connect hung ~2min on
    // "Connecting…". Answer fast with a plain retry — browser form
    // gets a page that returns to consent, API callers get 503 JSON.
    const url = new URL(req.url);
    const browser = (req.headers.get("accept") ?? "").includes("text/html");
    if (!browser) return err("temporarily_unavailable", "Starfall store is busy; retry shortly", 503);
    const back = url.pathname === "/api/oauth/authorize" && retryParams
      ? `${url.pathname}?${retryParams}` : "/";
    return new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Starfall connect</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>Connect is taking too long</h1><p>Starfall was busy and nothing was connected yet. Go back and tap Connect again — it usually works right away.</p><p><a href="${back.replace(/"/g, "&quot;")}">Back to connect</a></p></body>`,
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
}
async function handlerInner(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = url.origin;
  const path = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,Mcp-Session-Id,MCP-Protocol-Version" } });

  if (path.startsWith("/.well-known/oauth-protected-resource")) {
    return json({ resource: `${origin}/mcp`, authorization_servers: [origin],
      scopes_supported: [MCP_SCOPE], bearer_methods_supported: ["header"],
      resource_name: "Starfall" });
  }
  if (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/openid-configuration") {
    return json({ issuer: origin,
      authorization_endpoint: `${origin}/api/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [MCP_SCOPE] });
  }

  if (path === "/api/oauth/register" && req.method === "POST") {
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map(String).slice(0, 5) : [];
    if (!uris.length || !uris.every(validRedirect)) return err("invalid_redirect_uri", "redirect_uris must be https or loopback http");
    const client = await registerClient(String(body?.client_name ?? "MCP agent"), uris);
    return json({ client_id: client.clientId, client_name: client.name, redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_method: "none" }, 201);
  }

  if (path === "/api/oauth/authorize" && (req.method === "GET" || req.method === "POST")) {
    const q = req.method === "POST"
      ? new URLSearchParams(await req.text()) : url.searchParams;
    const p = paramsOf(q, origin);
    // sf_consent skip (agy 2026-12-25 consent busy): consentPage only
    // issues the signed sf_consent AFTER readClient validated this
    // exact client+redirect+challenge+state, and the hash binds all
    // four — a valid token is that validation, carried statelessly.
    // The consent POST then pays NO vault read (and createCode is
    // stateless too), so Connect cannot queue behind the busy owner
    // DO. No/invalid token: fall back to the vault lookup as before.
    const hash = await consentHash(p);
    const signedConsent = await verifyPayload<{ h: string }>(q.get("sf_consent") ?? "");
    const consentProven = signedConsent?.h === hash;
    const [client, user] = await Promise.all([
      consentProven ? Promise.resolve(null) : readClient(p.clientId),
      readSession(req)]);
    // Browser-form POST errors are plain pages, never raw JSON in a
    // webview (silent-failure lesson, 2026-12-25). API callers keep JSON.
    const formError = (error: string, description: string) =>
      req.method === "POST" && (req.headers.get("accept") ?? "").includes("text/html")
        ? new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Starfall connect</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>Connect could not finish</h1><p>${description}. Nothing was connected. Go back to the app and tap Connect again.</p><p><a href="/">Open Starfall</a></p></body>`,
            { status: 400, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })
        : err(error, description);
    if (!consentProven && (!client || !client.redirectUris.includes(p.redirectUri)))
      return formError("invalid_client", "unknown client or redirect_uri");
    if (consentProven && !validRedirect(p.redirectUri))
      return formError("invalid_client", "unknown client or redirect_uri");
    if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !p.challenge)
      return formError("invalid_request", "authorization code + PKCE S256 required");
    const owner = !!user && isDeploymentOwner(user);
    if (req.method === "POST") {
      // The one tap. Session cookie is SameSite=Lax, so a cross-site
      // form POST carries no session and lands here signed out.
      // Stale/missing session on the Connect tap: bounce to the
      // signed-out consent WITH a visible notice. The SPA re-reads the
      // hash on hashchange, so this never looks like a silent no-op.
      // Never auto-consent from POST (login-CSRF): sign-in tap is next.
      if (!owner) return consentPage(p, client?.name ?? "MCP agent", false, "session");
      return issueCodeRedirect(user!, p);
    }
    if (!owner) {
      if (q.get("prompt") === "none") {
        const back = new URL(p.redirectUri);
        back.searchParams.set("error", "login_required");
        if (p.state) back.searchParams.set("state", p.state);
        return new Response(null, { status: 302, headers: { Location: back.toString(), "Cache-Control": "no-store" } });
      }
      return consentPage(p, client?.name ?? "MCP agent", false);
    }
    // Already consented on the signed-out page, then signed in: the
    // cookie proves that tap was for this exact request — finish
    // without showing consent again. prompt=none is silent by request.
    const consented = consentProven ||
      (q.get("sf_consent") === "1" &&
        (req.headers.get("cookie") ?? "").includes(`starfall_mcp_consent=${hash}`));
    if (consented || q.get("prompt") === "none") return issueCodeRedirect(user!, p);
    return consentPage(p, client?.name ?? "MCP agent", true);
  }

  if (path === "/api/oauth/token" && req.method === "POST") {
    const form = new URLSearchParams(await req.text());
    const grant = form.get("grant_type");
    if (grant === "authorization_code") {
      const rec = await redeemCode(form.get("code") ?? "", form.get("client_id") ?? "",
        form.get("redirect_uri") ?? "", form.get("code_verifier") ?? "");
      if (!rec) return err("invalid_grant", "code expired, used, or PKCE mismatch");
      return json(await issueTokens(rec));
    }
    if (grant === "refresh_token") {
      const tokens = await rotateRefresh(form.get("refresh_token") ?? "", form.get("client_id") ?? "");
      if (!tokens) return err("invalid_grant", "refresh token expired or revoked");
      return json(tokens);
    }
    return err("unsupported_grant_type", "authorization_code or refresh_token only");
  }

  if (path === "/api/oauth/revoke" && req.method === "POST") {
    const form = new URLSearchParams(await req.text());
    await revokeToken(form.get("token") ?? "");
    return json({ ok: true });
  }
  return err("not_found", "unknown OAuth endpoint", 404);
}
export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
