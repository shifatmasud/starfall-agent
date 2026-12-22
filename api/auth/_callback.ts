// Cloudflare OAuth 2.0 + PKCE callback — exchanges code, reads user profile, sets session cookie.
import {
  CLOUDFLARE_API_USER,
  CLOUDFLARE_OAUTH_TOKEN,
  CLOUDFLARE_OAUTH_USERINFO,
  clearOAuthStateCookie,
  cloudflareConfigured,
  cloudflareOAuthConfig,
  readOAuthStateCookie,
  safeReturnTo,
  sessionCookie,
} from "../_auth.js";

function failRedirect(reason: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/#/settings/account?auth=${encodeURIComponent(reason)}`,
      "Set-Cookie": clearOAuthStateCookie,
      "Cache-Control": "no-store",
    },
  });
}

async function resolveCloudflareUser(accessToken: string): Promise<{
  sub: string;
  login: string;
  name: string;
  avatar: string;
} | null> {
  try {
    const res = await fetch(CLOUDFLARE_API_USER, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        success?: boolean;
        result?: {
          id?: string;
          email?: string;
          username?: string;
          first_name?: string | null;
          last_name?: string | null;
        };
      };
      const r = data.result;
      if (data.success && r?.id) {
        const fullName = [r.first_name?.trim(), r.last_name?.trim()].filter(Boolean).join(" ");
        const login = r.email?.trim() || r.username?.trim() || r.id;
        return {
          sub: r.id,
          login,
          name: fullName || r.username?.trim() || "",
          avatar: "",
        };
      }
    }
  } catch { /* fall back to OIDC userinfo */ }

  try {
    const res = await fetch(CLOUDFLARE_OAUTH_USERINFO, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const info = (await res.json()) as { sub?: string; email?: string; name?: string };
      if (info.sub) {
        return {
          sub: info.sub,
          login: info.email?.trim() || info.sub,
          name: info.name?.trim() || "",
          avatar: "",
        };
      }
    }
  } catch { /* handled below */ }

  return null;
}

async function handler(req: Request): Promise<Response> {
  if (!cloudflareConfigured()) return failRedirect("not_configured");
  const url = new URL(req.url);
  if (url.searchParams.get("error")) return failRedirect("denied");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const pending = await readOAuthStateCookie(req);
  if (!code || !state || !pending || pending.state !== state) {
    return failRedirect("invalid_state");
  }

  const cfg = cloudflareOAuthConfig(url.origin);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirectUri,
    code_verifier: pending.verifier,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };
  if (cfg.clientSecret) {
    headers.Authorization = `Basic ${btoa(`${cfg.clientId}:${cfg.clientSecret}`)}`;
  } else {
    body.set("client_id", cfg.clientId);
  }

  let accessToken = "";
  try {
    const res = await fetch(CLOUDFLARE_OAUTH_TOKEN, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => null)) as { access_token?: string } | null;
    if (!res.ok || !data?.access_token) return failRedirect("token_failed");
    accessToken = data.access_token;
  } catch {
    return failRedirect("token_failed");
  }

  const user = await resolveCloudflareUser(accessToken);
  if (!user) return failRedirect("profile_failed");

  const cookie = await sessionCookie(user);
  const resHeaders = new Headers({
    Location: safeReturnTo(pending.returnTo),
    "Cache-Control": "no-store",
  });
  resHeaders.append("Set-Cookie", cookie);
  resHeaders.append("Set-Cookie", clearOAuthStateCookie);
  return new Response(null, { status: 302, headers: resHeaders });
}

export const GET = handler;
