import { motion, MotionConfig } from "framer-motion";
import { Button } from "./core/Button";
import { gentleSpring, appearTransition } from "../motion";
import { shadeTokens } from "../theme";

/** MCP OAuth consent (Shifat, 2026-12-22): exact codebase Button only —
 * same primary/secondary, size M, Radius.L pattern as AuthGate/App.
 * No invented button styles. Server validates before redirecting here
 * and again on POST; this page only renders the one-tap choice. */
export function McpConsent() {
  const q = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
  const clientName = q.get("client_name") || "MCP agent";
  const signedIn = q.get("signed_in") === "1";
  const fields: [string, string][] = [
    ["response_type", "code"],
    ["client_id", q.get("client_id") ?? ""],
    ["redirect_uri", q.get("redirect_uri") ?? ""],
    ["code_challenge", q.get("code_challenge") ?? ""],
    ["code_challenge_method", "S256"],
    ["state", q.get("state") ?? ""],
    ["resource", q.get("resource") ?? ""],
  ];
  const authorizeUrl = `/api/oauth/authorize?${new URLSearchParams({
    ...Object.fromEntries(fields),
    ...(q.get("sf_consent") ? { sf_consent: q.get("sf_consent")! } : {}),
  })}`;
  const cancel = () => {
    try {
      const back = new URL(q.get("redirect_uri") ?? "");
      const ok = back.protocol === "https:" ||
        (back.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(back.hostname));
      if (!ok) return;
      back.searchParams.set("error", "access_denied");
      if (q.get("state")) back.searchParams.set("state", q.get("state")!);
      window.location.assign(back.toString());
    } catch { /* invalid redirect: stay, server would reject it too */ }
  };
  return (
    <MotionConfig transition={gentleSpring}>
      <main className="auth-gate">
        <motion.section className="auth-gate-card" initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }} transition={appearTransition}
          aria-labelledby="mcp-consent-title">
          <svg className="auth-gate-star" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
            <path d="M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z" />
          </svg>
          <h1 id="mcp-consent-title" className="mcp-consent-title">Connect {clientName} to Starfall?</h1>
          <p className="auth-gate-copy">
            It will be able to use your Starfall — memory, schedules, connectors and agent — as you.
            You can revoke it anytime in Settings → MCP.
          </p>
          <div className="mcp-consent-actions">
            {signedIn ? (
              <form method="post" action="/api/oauth/authorize">
                {fields.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                <Button type="submit" variant="primary" size="M" transition={gentleSpring}
                  customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn">
                  Connect
                </Button>
              </form>
            ) : (
              <Button type="button" variant="primary" size="M" transition={gentleSpring}
                customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
                onClick={() => window.location.assign(
                  `/api/auth/cloudflare?return=${encodeURIComponent(authorizeUrl)}`)}>
                Sign in &amp; connect
              </Button>
            )}
            <Button type="button" variant="secondary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={cancel}>
              Cancel
            </Button>
          </div>
        </motion.section>
      </main>
    </MotionConfig>
  );
}
