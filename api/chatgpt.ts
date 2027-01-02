// Continue with ChatGPT — optional GPT lane beside Gemini.
// GET  /api/chatgpt           -> { connected, email, model, modelName }
// POST /api/chatgpt/start     -> { authorizeUrl } loopback PKCE flow
// POST /api/chatgpt/complete  -> pasted loopback callback, exchange
// GET  /api/chatgpt/callback  -> legacy, plain redirect back (no raw JSON)
// DELETE /api/chatgpt         -> revoke + disconnect
// Tokens never reach the browser; typed replies use GPT only when
// connected (api/gemini.ts text-reply checks this grant first).
import {
  writeProfile, encryptSecret, decryptSecret, json, rateLimited, clientIp,
} from "./_cloud.js";
import { profileFor } from "./_profile.js";
import { ownerOnlyResponse } from "./_owner.js";
import { storeConfigured } from "./_store.js";
import { sha256Hex } from "./_auth.js";
import {
  buildAuthorizeUrl, chatgptNoteMessage, CHATGPT_REDIRECT_URI, exchangeCode,
  hasPlanScope, listModels, parseChatgptCallback, pickModel,
  revokeRefresh, verifyIdToken, type ChatgptGrant,
} from "./_chatgpt.js";

const rand = (n = 32) => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};
async function pkce(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
const back = (origin: string, note: string) =>
  new Response(null, { status: 302, headers: { Location: `${origin}/#/settings/key?chatgpt=${note}` } });

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const route = url.searchParams.get("__route") ?? "";
  if (!storeConfigured()) return json({ error: "server not configured" }, 503);
  if (rateLimited(`chatgpt:${clientIp(req)}`, 60)) return json({ error: "slow down" }, 429);
  const ctx = await profileFor(req);
  if (!ctx) return ownerOnlyResponse();
  // No hosted cap here: a ChatGPT plan is the user's own credit,
  // exactly like their own Gemini key (api/gemini.ts BYOK). Hosted
  // (Google sign-in) users — owner included — must reach start;
  // capping it made Continue fail for every Google user.
  const grant: ChatgptGrant = ctx.profile.chatgpt ?? { hostId: `urn:uuid:${crypto.randomUUID()}` };

  const finish = async (params: {
    code: string; state: string; clientId: string; error: string;
  }): Promise<string> => {
    const pendingRaw = await decryptSecret(grant.pendingEnc);
    grant.pendingEnc = undefined;
    ctx.profile.chatgpt = grant;
    await writeProfile(ctx.vault, ctx.profile);
    let pending: { stateHash: string; nonce: string; verifier: string; redirectUri: string; exp: number } | null = null;
    try { pending = JSON.parse(pendingRaw); } catch { /* invalid */ }
    if (!pending || pending.exp < Date.now()
      || await sha256Hex(params.state) !== pending.stateHash) return "expired";
    if (params.error) return "declined";
    const clientId = grant.clientId || params.clientId;
    if (!params.code || !clientId || clientId === "dynamic_agent_client") return "incomplete";
    if (grant.clientId && params.clientId && params.clientId !== grant.clientId) return "mismatch";
    const tokens = await exchangeCode({
      clientId, code: params.code, codeVerifier: pending.verifier,
      redirectUri: pending.redirectUri,
    }).catch(() => null);
    if (!tokens?.access_token || !tokens.id_token) return "failed";
    if (!hasPlanScope(tokens.scope)) return "no-plan";
    const identity = await verifyIdToken(tokens.id_token, clientId, pending.nonce);
    if (!identity) return "unverified";
    if (grant.subject && grant.subject !== identity.sub) return "mismatch";
    let model = grant.model ?? "", modelName = grant.modelName ?? "";
    let models = grant.models ?? [];
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        const catalog = await res.json().catch(() => null);
        models = listModels(catalog);
        const picked = pickModel(catalog);
        if (picked) { model = picked.slug; modelName = picked.display_name ?? picked.slug; }
      }
    } catch { /* model resolved on first reply */ }
    ctx.profile.chatgpt = {
      hostId: grant.hostId, clientId,
      email: identity.email ?? grant.email, subject: identity.sub,
      scopes: tokens.scope,
      accessEnc: await encryptSecret(tokens.access_token),
      refreshEnc: tokens.refresh_token ? await encryptSecret(tokens.refresh_token) : undefined,
      idTokenEnc: await encryptSecret(tokens.id_token),
      expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      model: model || undefined, modelName: modelName || undefined, models,
    };
    await writeProfile(ctx.vault, ctx.profile);
    return "connected";
  };

  if (route === "start") {
    // Never redirect the browser straight to OpenAI with a hosted
    // redirect_uri: OpenAI answers raw JSON. Loopback + paste-back,
    // plain words in Starfall at every step.
    if (req.method !== "POST") return back(url.origin, "paste");
    const state = rand(), nonce = rand(), verifier = rand(48);
    const redirectUri = CHATGPT_REDIRECT_URI;
    grant.pendingEnc = await encryptSecret(JSON.stringify({
      stateHash: await sha256Hex(state), nonce, verifier, redirectUri,
      exp: Date.now() + 10 * 60_000,
    }));
    ctx.profile.chatgpt = grant;
    await writeProfile(ctx.vault, ctx.profile);
    const idTokenHint = grant.clientId ? await decryptSecret(grant.idTokenEnc) : "";
    return json({ authorizeUrl: buildAuthorizeUrl({
      clientId: grant.clientId || "dynamic_agent_client",
      hostId: grant.hostId, redirectUri, state, nonce,
      codeChallenge: await pkce(verifier),
      idTokenHint: idTokenHint || undefined,
      loginHint: grant.email || undefined,
    }) });
  }

  if (req.method === "POST" && route === "complete") {
    const body = await req.json().catch(() => ({})) as { callbackUrl?: string };
    const parsed = parseChatgptCallback(String(body.callbackUrl ?? ""));
    if (!parsed) return json({ ok: false, message: chatgptNoteMessage("paste") });
    const note = await finish(parsed);
    return json({ ok: note === "connected", message: chatgptNoteMessage(note) });
  }

  if (req.method === "GET" && route === "callback") {
    const note = await finish({
      code: url.searchParams.get("code") ?? "",
      state: url.searchParams.get("state") ?? "",
      clientId: url.searchParams.get("client_id") ?? "",
      error: url.searchParams.get("error") ?? "",
    });
    return back(url.origin, note);
  }

  if (req.method === "DELETE") {
    const refresh = await decryptSecret(grant.refreshEnc);
    if (grant.clientId && refresh) await revokeRefresh(grant.clientId, refresh);
    // Keep host/client mapping for a later sign-in; clear tokens.
    ctx.profile.chatgpt = { hostId: grant.hostId, clientId: grant.clientId, email: grant.email, subject: grant.subject };
    await writeProfile(ctx.vault, ctx.profile);
    return json({ ok: true, connected: false });
  }

  if (req.method === "GET") {
    return json({
      connected: Boolean(grant.accessEnc && hasPlanScope(grant.scopes)),
      email: grant.email ?? null,
      model: grant.model ?? null,
      modelName: grant.modelName ?? null,
      models: grant.models ?? [],
    });
  }
  return json({ error: "method not allowed" }, 405);
}
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
