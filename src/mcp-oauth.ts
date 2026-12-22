// OAuth 2.1 for remote MCP servers (including Upsy: https://upsy.ai/connect):
// RFC 9728 protected-resource metadata + RFC 8414 auth-server metadata +
// RFC 7591 dynamic client registration + PKCE (S256) + RFC 8707 resource +
// RFC 9207 issuer verification.
// Tokens and client IDs are stored encrypted on-device via src/byok.ts.
import { saveSecret, loadSecret, removeSecret } from "./byok.ts";
import {
  browserStorages, clearPendingOAuth, loadPendingOAuth, savePendingOAuth,
} from "./oauth-pending.ts";
import {
  clearOAuthRefresh, loadOAuthMeta, oauthExpiryMs,
  refreshOAuthToken as refreshWithVault, saveOAuthRefresh,
} from "./oauth-refresh.ts";

export { shouldRefreshOAuth } from "./oauth-refresh.ts";

const vaultDeps = { load: loadSecret, save: saveSecret, remove: removeSecret };

/** Fresh access token from the stored refresh token, or null = sign in again. */
export const refreshOAuthToken = (serverId: string) =>
  refreshWithVault(serverId, vaultDeps);

/** Forget refresh state on disconnect (client registration is kept). */
export const clearOAuthTokens = (serverId: string) =>
  clearOAuthRefresh(serverId, vaultDeps);

/** When the current access token expires, if known. */
export const oauthExpiresAt = async (serverId: string) =>
  (await loadOAuthMeta(serverId, vaultDeps))?.expiresAt ?? null;

export {
  UPSY_CONNECT_URL, UPSY_ISSUER, UPSY_AUTHORIZATION_ENDPOINT,
  UPSY_TOKEN_ENDPOINT, UPSY_REGISTRATION_ENDPOINT,
  discoverOAuth, type OAuthDiscovery,
} from "./oauth-discovery.ts";
import { discoverOAuth, fetchWithDeadline } from "./oauth-discovery.ts";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Start OAuth 2.1 + PKCE (S256) with RFC 7591 dynamic client registration. */
export async function startOAuth(serverId: string, serverUrl: string): Promise<void> {
  const discovery = await discoverOAuth(serverUrl);
  if (!discovery) {
    throw new Error(
      "This connector does not support OAuth sign-in. Paste your key in the Authorization: Bearer field instead.",
    );
  }

  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  // client_id is public, not a secret. Mirroring it in localStorage means one
  // registration per device even if the encrypted vault is slow/unavailable —
  // re-registering every attempt burns Upsy's 30/hour/IP limit, which mobile
  // carrier NAT makes much easier to hit than on desktop.
  const clientMirrorKey = `starfall-oauth-client:${serverId}`;
  let clientId = await loadSecret(`oauth-client:${serverId}`).catch(() => null);
  if (!clientId) {
    try { clientId = window.localStorage.getItem(clientMirrorKey); } catch { clientId = null; }
  }

  if (!clientId) {
    if (!discovery.registrationEndpoint) {
      throw new Error(
        "This connector does not expose dynamic client registration. Use an API key instead.",
      );
    }
    let res: Response;
    try {
      res = await fetchWithDeadline(discovery.registrationEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Starfall PWA",
          client_uri: window.location.origin,
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
      }, 15_000);
    } catch {
      throw new Error("Sign-in could not reach the connector. Check your connection and tap Sign in again.");
    }
    if (res.status === 429) {
      throw new Error(
        "Dynamic registration rate limit reached (30/hour per IP on Upsy). Please wait and try again.",
      );
    }
    if (!res.ok) {
      throw new Error(`Sign-in could not start (HTTP ${res.status}). Use an API key instead.`);
    }
    const data = (await res.json()) as { client_id?: string };
    if (!data.client_id) {
      throw new Error("Sign-in did not return a client_id. Use an API key instead.");
    }
    clientId = data.client_id;
    try { window.localStorage.setItem(clientMirrorKey, clientId); } catch { /* vault copy below */ }
    await saveSecret(`oauth-client:${serverId}`, clientId).catch(() => undefined);
  } else {
    try { window.localStorage.setItem(clientMirrorKey, clientId); } catch { /* mirror is best effort */ }
  }

  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));

  // localStorage (shared across tabs) + sessionStorage mirror: on a phone the
  // OAuth return often lands in a different tab/context than sign-in started.
  savePendingOAuth({
    serverId,
    verifier,
    state,
    tokenEndpoint: discovery.tokenEndpoint,
    clientId,
    issuer: discovery.issuer,
    resource: discovery.resource,
    redirectUri,
    createdAt: Date.now(),
  }, browserStorages());

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: discovery.resource,
  });

  window.location.href = `${discovery.authorizationEndpoint}?${params}`;
}

export interface CompletedOAuthResult {
  serverId: string;
  token: string;
  refreshToken?: string;
}

/** On app load: verify state + RFC 9207 iss, then exchange authorization code with PKCE + resource. */
export async function completeOAuthIfReturning(): Promise<CompletedOAuthResult | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const iss = params.get("iss");
  const oauthError = params.get("error");
  const oauthErrorDesc = params.get("error_description");
  const storages = browserStorages();
  const saved = loadPendingOAuth(storages, Date.now());

  if (!code && !oauthError) return null;

  // Only discard the pending record + code once sign-in succeeds or fails
  // definitively. Discarding first meant any interruption (network drop,
  // SW reload, tab kill on a weak phone) destroyed the single-use code and
  // sign-in could never finish. Keeping both lets a reload retry by itself.
  const finish = () => {
    clearPendingOAuth(storages);
    history.replaceState(null, "", window.location.pathname + window.location.hash);
  };

  if (oauthError) {
    finish();
    throw new Error(oauthErrorDesc || `Sign-in failed (${oauthError}).`);
  }
  if (!saved) {
    finish();
    throw new Error(
      "Sign-in finished in a different browser or app than it started, so this browser cannot complete it. Tap Sign in with Upsy here and stay in this browser until it connects.",
    );
  }
  if (state !== saved.state) {
    finish();
    throw new Error("Sign-in state mismatch. Cancelled for safety. Tap Sign in with Upsy again.");
  }
  if (iss && iss.replace(/\/$/, "") !== saved.issuer.replace(/\/$/, "")) {
    finish();
    throw new Error("Sign-in issuer mismatch (RFC 9207). Cancelled for safety.");
  }

  let res: Response;
  try {
    res = await fetchWithDeadline(saved.tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: code ?? "",
        redirect_uri: saved.redirectUri,
        client_id: saved.clientId,
        code_verifier: saved.verifier,
        resource: saved.resource,
      }),
    }, 15_000);
  } catch {
    // Network/timeout: keep code + verifier; reloading Starfall retries.
    throw new Error("Connection dropped while finishing sign-in. Reload Starfall and it will finish by itself.");
  }

  if (!res.ok) {
    if (res.status >= 500) {
      throw new Error("The connector had a hiccup finishing sign-in. Reload Starfall and it will retry by itself.");
    }
    finish();
    throw new Error(`Sign-in could not finish (HTTP ${res.status}). Tap Sign in with Upsy again.`);
  }

  const data = (await res.json()) as {
    access_token?: string; refresh_token?: string; expires_in?: number;
  };
  if (!data.access_token) {
    finish();
    throw new Error("Sign-in did not return an access token. Tap Sign in with Upsy again.");
  }
  finish();
  // Access tokens are short-lived (Upsy: 15 minutes). Keeping the rotating
  // refresh token is what lets Starfall reconnect by itself for 30 days.
  await saveOAuthRefresh(saved.serverId, data.refresh_token, {
    clientId: saved.clientId,
    tokenEndpoint: saved.tokenEndpoint,
    resource: saved.resource,
    expiresAt: oauthExpiryMs(data.expires_in, Date.now()),
  }, vaultDeps);

  return {
    serverId: saved.serverId,
    token: data.access_token,
    refreshToken: data.refresh_token,
  };
}
