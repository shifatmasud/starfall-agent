// MCP OAuth discovery (RFC 9728 + RFC 8414), parallel + cached.
// Pure module: no vault/storage imports, mock-tested directly.
// OAuth is kept beside Bearer/custom headers — quiet choice,
// auto-detected where the server offers it.
export const UPSY_CONNECT_URL = "https://upsy.ai/connect";
export const UPSY_ISSUER = "https://upsy.ai";
export const UPSY_AUTHORIZATION_ENDPOINT = "https://upsy.ai/oauth/authorize";
export const UPSY_TOKEN_ENDPOINT = "https://upsy.ai/api/oauth/token";
export const UPSY_REGISTRATION_ENDPOINT = "https://upsy.ai/api/oauth/register";

export interface OAuthDiscovery {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  issuer: string;
  resource: string;
  scopesSupported?: string[];
}

/** Fetch with a hard deadline: a weak phone network must fail plainly, never hang. */
export async function fetchWithDeadline(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchWithDeadline(url, { headers: { Accept: "application/json" } }, 8_000);
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * MCP OAuth discovery per https://upsy.ai/guides/mcp-oauth:
 * 1) Try /.well-known/oauth-protected-resource/<path>, then root.
 * 2) Try /.well-known/oauth-authorization-server, then /.well-known/openid-configuration.
 * 3) Verify issuer matches and PKCE S256 is supported.
 */
const discoveryCache = new Map<string, { at: number; value: OAuthDiscovery | null }>();

export async function discoverOAuth(serverUrl: string): Promise<OAuthDiscovery | null> {
  const cached = discoveryCache.get(serverUrl);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.value;
  const found = await discoverOAuthUncached(serverUrl);
  discoveryCache.set(serverUrl, { at: Date.now(), value: found });
  return found;
}

async function discoverOAuthUncached(serverUrl: string): Promise<OAuthDiscovery | null> {
  const parsed = new URL(serverUrl);
  const origin = parsed.origin;
  const path = parsed.pathname.replace(/^\/+/, "");

  // Parallel, not serial: path + root metadata race together
  // (was up to 4 sequential 8s deadlines on a weak phone).
  const [pathMeta, rootMeta] = await Promise.all([
    path ? fetchJson(`${origin}/.well-known/oauth-protected-resource/${path}`) : null,
    fetchJson(`${origin}/.well-known/oauth-protected-resource`),
  ]);
  const resourceMeta = pathMeta ?? rootMeta;

  const canonicalResource =
    typeof resourceMeta?.resource === "string" ? resourceMeta.resource : serverUrl;
  const authServers = (resourceMeta?.authorization_servers as string[] | undefined) ?? [origin];

  for (const rawIssuer of authServers) {
    const issuer = rawIssuer.replace(/\/$/, "");
    const [oauthMeta, oidcMeta] = await Promise.all([
      fetchJson(`${issuer}/.well-known/oauth-authorization-server`),
      fetchJson(`${issuer}/.well-known/openid-configuration`),
    ]);
    const meta = oauthMeta ?? oidcMeta;

    if (meta?.authorization_endpoint && meta?.token_endpoint) {
      const methods = meta.code_challenge_methods_supported as string[] | undefined;
      if (methods && !methods.includes("S256")) {
        throw new Error("Authorization server does not advertise PKCE S256 support.");
      }
      if (typeof meta.issuer === "string" && meta.issuer.replace(/\/$/, "") !== issuer) {
        throw new Error("Authorization server metadata issuer mismatch.");
      }
      return {
        authorizationEndpoint: String(meta.authorization_endpoint),
        tokenEndpoint: String(meta.token_endpoint),
        registrationEndpoint: meta.registration_endpoint
          ? String(meta.registration_endpoint)
          : undefined,
        issuer,
        resource: canonicalResource,
        scopesSupported: Array.isArray(resourceMeta?.scopes_supported)
          ? (resourceMeta.scopes_supported as string[])
          : undefined,
      };
    }
  }

  // Fallback to documented public Upsy OAuth 2.1 endpoints if CORS blocks metadata discovery
  if (serverUrl.replace(/\/$/, "") === UPSY_CONNECT_URL) {
    return {
      authorizationEndpoint: UPSY_AUTHORIZATION_ENDPOINT,
      tokenEndpoint: UPSY_TOKEN_ENDPOINT,
      registrationEndpoint: UPSY_REGISTRATION_ENDPOINT,
      issuer: UPSY_ISSUER,
      resource: UPSY_CONNECT_URL,
    };
  }

  return null;
}

