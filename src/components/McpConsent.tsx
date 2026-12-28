import { useEffect, useState } from "react";
import { motion, MotionConfig } from "framer-motion";
import { Button } from "./core/Button";
import { MorphPresence } from "./primitives";
import { gentleSpring, appearTransition } from "../motion";
import { shadeTokens } from "../theme";

/** MCP OAuth consent (Shifat, 2026-12-22): exact codebase Button only —
 * same primary/secondary, size M, Radius.L pattern as AuthGate/App.
 * No invented button styles. Server validates before redirecting here
 * and again on POST; this page only renders the one-tap choice. */
export function McpConsent() {
  // Hash-only redirects (signed_in 1 -> 0 on a stale session) do not
  // remount this page; without hashchange the Connect tap looked like
  // a silent no-op and looped forever (2026-12-25).
  const [hash, setHash] = useState(window.location.hash);
  const [connecting, setConnecting] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const onHash = () => { setHash(window.location.hash); setConnecting(false); setSlow(false); };
    const onShow = () => { setConnecting(false); };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);
  // Watchdog (2026-12-25): a locked store left Connect on
  // "Connecting…" ~2 minutes with a dead button. Server deadlines
  // answer in seconds now; if anything still stalls, re-enable the
  // button with a plain notice instead of spinning forever.
  useEffect(() => {
    if (!connecting) return;
    const timer = setTimeout(() => { setConnecting(false); setSlow(true); }, 25_000);
    return () => clearTimeout(timer);
  }, [connecting]);
  const q = new URLSearchParams(hash.split("?")[1] ?? "");
  const notice = q.get("notice");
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
    <MotionConfig transition={gentleSpring} reducedMotion="user">
      <main className="auth-gate">
        <motion.section layout className="auth-gate-card" initial={{ scale: 0.98 }}
          animate={{ scale: 1 }} transition={appearTransition}
          aria-labelledby="mcp-consent-title">
          <svg className="auth-gate-star" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
            <path d="M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z" />
          </svg>
          <motion.h1 layout="position" id="mcp-consent-title" className="mcp-consent-title">Connect {clientName} to Starfall?</motion.h1>
          <motion.p layout="position" className="auth-gate-copy">
            It will be able to use your Starfall — memory, schedules, connectors and agent — as you.
            You can revoke it anytime in Settings → MCP.
          </motion.p>
          <MorphPresence open={slow}>
            <p className="auth-gate-copy" role="status">
              Still connecting — Starfall was busy. Tap Connect again; nothing was connected yet.
            </p>
          </MorphPresence>
          <MorphPresence open={notice === "session"}>
            <p className="auth-gate-copy" role="status">
              Your Starfall session expired before Connect finished. Sign in to finish connecting — nothing was connected yet.
            </p>
          </MorphPresence>
          <motion.div layout className="mcp-consent-actions">
            {signedIn ? (
              <form method="post" action="/api/oauth/authorize" onSubmit={() => setConnecting(true)}>
                {fields.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                {/* sf_consent proves the server already validated this
                    client+redirect, so the POST skips the vault read
                    and cannot queue behind the busy owner DO. */}
                {q.get("sf_consent") && <input type="hidden" name="sf_consent" value={q.get("sf_consent")!} />}
                <Button type="submit" variant="primary" size="M" transition={gentleSpring}
                  customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
                  disabled={connecting}>
                  {connecting ? "Connecting…" : "Connect"}
                </Button>
              </form>
            ) : (
              <Button type="button" variant="primary" size="M" transition={gentleSpring}
                customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
                disabled={connecting}
                onClick={() => { setConnecting(true); window.location.assign(
                  `/api/auth/cloudflare?return=${encodeURIComponent(authorizeUrl)}`); }}>
                {connecting ? "Connecting…" : <>Sign in &amp; connect</>}
              </Button>
            )}
            <Button type="button" variant="secondary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={cancel}>
              Cancel
            </Button>
          </motion.div>
        </motion.section>
      </main>
    </MotionConfig>
  );
}
