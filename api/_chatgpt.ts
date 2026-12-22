// Sign in with ChatGPT — ChatGPT plan usage for open-source apps
// (developers.openai.com/siwc/token-sharing-open-source, verified
// 2026-12-22). Eligible Plus/Pro users authorize Starfall to run
// Responses API requests against their own ChatGPT plan; no API key,
// no token ever in chat or browser storage. Tokens live AES-GCM
// encrypted in the owner's cloud profile, server-side only.
//
// Honest limits (OpenAI docs): plan usage is Plus/Pro in the OSS
// flow — the Free plan cannot share usage. The OSS callback MUST be
// HTTP loopback on 127.0.0.1 (only the port may vary, path exactly
// /auth/callback; never localhost, never a hosted HTTPS origin).
// Sending this home's workers.dev callback made OpenAI answer raw
// JSON "Invalid authorize request / redirect_uri" (2026-12-22 RCA).
// Hosted Starfall therefore uses the loopback URI + paste-back: the
// person signs in, their browser tries the 127.0.0.1 page (nothing
// listens, that is expected), they copy that full address and paste
// it into Starfall, which exchanges the code server-side with PKCE.
// Plain words at every step, never raw JSON.
export const CHATGPT_SCOPES =
  "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
export const CHATGPT_RESOURCE = "https://api.openai.com/v1";
const AUTH = "https://auth.openai.com";
/** The only redirect_uri shape OpenAI accepts in the OSS flow. */
export const CHATGPT_REDIRECT_URI = "http://127.0.0.1:1455/auth/callback";

/** Parse a pasted loopback callback address; null = plain retry. */
export function parseChatgptCallback(raw: string):
  { code: string; state: string; clientId: string; error: string } | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" || u.hostname !== "127.0.0.1" || u.pathname !== "/auth/callback") return null;
    return {
      code: u.searchParams.get("code") ?? "",
      state: u.searchParams.get("state") ?? "",
      clientId: u.searchParams.get("client_id") ?? "",
      error: u.searchParams.get("error") ?? "",
    };
  } catch { return null; }
}

export function chatgptNoteMessage(note: string): string {
  switch (note) {
    case "connected": return "ChatGPT connected. Typed replies now use your ChatGPT plan.";
    case "no-plan": return "ChatGPT plan usage needs Plus or Pro. Free cannot share usage yet, so Gemini stays your lane.";
    case "expired": return "That ChatGPT sign-in expired. Tap Continue with ChatGPT and finish within 10 minutes.";
    case "declined": return "ChatGPT sign-in was declined. Nothing changed; Gemini stays your lane.";
    case "paste": return "That address does not look like the ChatGPT callback. Copy the full 127.0.0.1 address from your browser and paste it here.";
    default: return "ChatGPT was not connected. Nothing changed; Gemini stays your lane. Try again.";
  }
}

export interface ChatgptGrant {
  clientId?: string;
  hostId: string;
  email?: string;
  subject?: string;
  scopes?: string;
  accessEnc?: string;
  refreshEnc?: string;
  idTokenEnc?: string;
  expiresAt?: number;
  model?: string;
  modelName?: string;
  models?: { slug: string; name: string }[];
  pendingEnc?: string;
}

export function hasPlanScope(scope: string | undefined | null): boolean {
  return String(scope ?? "").split(/\s+/).includes("chatgpt.tokens.use.direct");
}

export function buildAuthorizeUrl(p: {
  clientId: string; hostId: string; redirectUri: string;
  state: string; nonce: string; codeChallenge: string;
  idTokenHint?: string; loginHint?: string;
}): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    ext_agent_host_id: p.hostId,
    response_type: "code",
    redirect_uri: p.redirectUri,
    scope: CHATGPT_SCOPES,
    resource: CHATGPT_RESOURCE,
    state: p.state,
    nonce: p.nonce,
    code_challenge_method: "S256",
    code_challenge: p.codeChallenge,
  });
  // agent_name_hint only on first dynamic registration.
  if (p.clientId === "dynamic_agent_client") q.set("agent_name_hint", "Starfall");
  if (p.idTokenHint) q.set("id_token_hint", p.idTokenHint);
  if (p.loginHint) q.set("login_hint", p.loginHint);
  return `${AUTH}/api/accounts/authorize?${q.toString()}`;
}

export function listModels(data: unknown): { slug: string; name: string }[] {
  const models = (data as { models?: { slug?: string; display_name?: string; visibility?: string }[] })?.models ?? [];
  return models.filter((m) => m?.slug && m.visibility === "list")
    .slice(0, 20).map((m) => ({ slug: String(m.slug), name: String(m.display_name ?? m.slug) }));
}
export function pickModel(data: unknown): { slug: string; display_name?: string } | null {
  const models = (data as { models?: { slug?: string; display_name?: string; visibility?: string }[] })
    ?.models ?? [];
  const listed = models.filter((m) => m?.slug && m.visibility === "list");
  return listed.length ? { slug: String(listed[0].slug), display_name: listed[0].display_name } : null;
}

export function parseResponsesStream(body: string): { text: string; completed: boolean; errorCode: string } {
  let text = "", completed = false, errorCode = "";
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === "[DONE]") continue;
    let ev: { type?: string; delta?: string; response?: { error?: { code?: string } }; error?: { code?: string } };
    try { ev = JSON.parse(raw); } catch { continue; }
    if (ev.type === "response.output_text.delta") text += String(ev.delta ?? "");
    else if (ev.type === "response.completed") completed = true;
    else if (ev.type === "response.failed" || ev.type === "error") {
      errorCode = String(ev.response?.error?.code ?? ev.error?.code ?? "response_failed");
    }
  }
  return { text: text.trim(), completed, errorCode };
}

export function chatgptErrorMessage(code: string): string {
  switch (code) {
    case "subscription_sharing_user_not_eligible":
      return "ChatGPT plan usage needs a Plus or Pro plan. The Free plan cannot share usage yet, so Gemini stays your lane.";
    case "subscription_sharing_usage_limit_exceeded":
      return "Your ChatGPT plan limit is reached for now. Manage usage in ChatGPT Settings, or try again later.";
    case "subscription_sharing_usage_unavailable":
    case "subscription_sharing_user_unavailable":
      return "ChatGPT usage could not be checked just now. Try again in a moment.";
    case "subscription_sharing_unsupported_capability":
      return "ChatGPT cannot do that part yet. Try plain text.";
    default:
      return "ChatGPT could not answer just now. Try again.";
  }
}

const b64urlBytes = (s: string) =>
  Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

let jwksCache: { at: number; keys: JsonWebKey[] } | null = null;
/** Verify ID token signature/iss/aud/exp/nonce against OpenAI JWKS. */
export async function verifyIdToken(
  idToken: string, clientId: string, nonce: string,
): Promise<{ sub: string; email?: string } | null> {
  try {
    const [head, body, sig] = idToken.split(".");
    if (!head || !body || !sig) return null;
    const header = JSON.parse(new TextDecoder().decode(b64urlBytes(head))) as { kid?: string; alg?: string };
    const claims = JSON.parse(new TextDecoder().decode(b64urlBytes(body))) as {
      iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string;
    };
    if (header.alg !== "RS256" || claims.iss !== AUTH || claims.aud !== clientId
      || !claims.sub || claims.nonce !== nonce
      || !claims.exp || claims.exp * 1000 <= Date.now()) return null;
    if (!jwksCache || Date.now() - jwksCache.at > 3_600_000) {
      const res = await fetch(`${AUTH}/.well-known/jwks.json`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return null;
      const data = await res.json() as { keys?: JsonWebKey[] };
      jwksCache = { at: Date.now(), keys: data.keys ?? [] };
    }
    const jwk = jwksCache.keys.find((k) => (k as { kid?: string }).kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, b64urlBytes(sig),
      new TextEncoder().encode(`${head}.${body}`));
    return ok ? { sub: claims.sub, email: claims.email } : null;
  } catch { return null; }
}

export interface TokenResponse {
  access_token?: string; refresh_token?: string; id_token?: string;
  expires_in?: number; scope?: string; error?: string;
}

export async function exchangeCode(p: {
  clientId: string; code: string; codeVerifier: string; redirectUri: string;
}): Promise<TokenResponse> {
  const res = await fetch(`${AUTH}/api/accounts/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", client_id: p.clientId,
      code: p.code, code_verifier: p.codeVerifier,
      redirect_uri: p.redirectUri, resource: CHATGPT_RESOURCE,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  return await res.json().catch(() => ({})) as TokenResponse;
}

export async function refreshTokens(clientId: string, refreshToken: string): Promise<TokenResponse> {
  const res = await fetch(`${AUTH}/api/accounts/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: clientId,
      refresh_token: refreshToken, resource: CHATGPT_RESOURCE,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  return await res.json().catch(() => ({})) as TokenResponse;
}

export async function revokeRefresh(clientId: string, refreshToken: string): Promise<void> {
  await fetch(`${AUTH}/api/accounts/oauth/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      token: refreshToken, token_type_hint: "refresh_token", client_id: clientId,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

/** One memory-first Responses call. store:false + stream:true per docs. */
export async function chatgptRespond(p: {
  accessToken: string; model: string; instructions: string;
  thread: { role: string; text: string }[]; text: string;
  images: { data: string; mimeType: string }[];
  params?: { reasoning: { effort: string }; text: { verbosity: string } };
}): Promise<{ reply: string } | { error: string }> {
  try {
    const res = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${p.accessToken}`,
      },
      body: JSON.stringify({
        model: p.model,
        instructions: p.instructions,
        input: [
          ...p.thread.map((m) => ({
            role: m.role === "user" ? "user" : "assistant",
            content: m.text,
          })),
          { role: "user", content: [
            ...p.images.map((i) => ({
              type: "input_image",
              image_url: `data:${i.mimeType};base64,${i.data}`,
            })),
            { type: "input_text", text: p.text },
          ] },
        ],
        store: false,
        stream: true,
        ...(p.params ?? {}),
      }),
      signal: AbortSignal.timeout(60_000),
    });
    const body = await res.text();
    if (!res.ok) {
      let code = "";
      try { code = String((JSON.parse(body) as { error?: { code?: string } })?.error?.code ?? ""); } catch { /* plain */ }
      return { error: chatgptErrorMessage(code) };
    }
    const parsed = parseResponsesStream(body);
    if (!parsed.completed || !parsed.text) {
      return { error: chatgptErrorMessage(parsed.errorCode) };
    }
    return { reply: parsed.text.slice(0, 8_000) };
  } catch {
    return { error: "Could not reach ChatGPT. Try again in a moment." };
  }
}
