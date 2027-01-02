import { useEffect, useState, type ReactNode } from "react";
import { motion, MotionConfig } from "framer-motion";
import { MorphPresence } from "./primitives";
import { Button } from "./core/Button";
import { fetchWithTimeout } from "../connecting";

type AuthState = { configured?: boolean; hostedConfigured?: boolean; googleConfigured?: boolean; user?: unknown; owner?: boolean; hosted?: boolean; mode?: string; entryUrl?: string } | null;

/** Zero signed-out (Shifat, 2026-12-22): Cloudflare sign-in first. App, key,
 * memory, chats, connectors and settings never mount signed out. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>(null);
  const [failed, setFailed] = useState(false);
  // Functional loader (Shifat 2027-01-01): stays until page load fully
  // done (window load), then goes. Never decorative timing.
  const [pageLoaded, setPageLoaded] = useState(() => document.readyState === "complete");
  useEffect(() => {
    if (document.readyState === "complete") { setPageLoaded(true); return; }
    const done = () => setPageLoaded(true);
    window.addEventListener("load", done, { once: true });
    return () => window.removeEventListener("load", done);
  }, []);
  useEffect(() => {
    // Legacy door: pages on start.* go to the one link. (Worker
    // redirects deep paths; the root shell is asset-served, so the
    // gate finishes the job. Auth API on start.* stays alive.)
    if (window.location.hostname === "start.starfall.page") {
      window.location.replace(`https://starfall.page${window.location.pathname}${window.location.search}${window.location.hash}`);
      return;
    }
    let live = true;
    // Deadline (audit 2027-01-02): a hung sign-in check trapped the
    // loader forever — sign-in never started and Try again never
    // showed. Fail honest at 15s so the recoverable state appears.
    void fetchWithTimeout("/api/auth/me", { credentials: "same-origin" }, 15_000)
      .then(async (r) => { if (!r.ok) throw new Error("auth"); return r.json(); })
      .then((d) => { if (live) setAuth(d as AuthState); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  // One link for all (2027-01-01): same gate every host. Only the
  // deployment owner is signed in here; anyone else creates/opens
  // their own home, never a broken signed-in shell on this one.
  const user = auth?.owner || auth?.hosted ? auth?.user : null;
  const provisionFailed = new URLSearchParams(window.location.search).get("provision") === "failed";
  if (user && pageLoaded) return <>{children}</>;
  // One preloader only (Shifat 2026-12-27): while sign-in checks,
  // keep the exact metallic 3D logo from index.html #boot — same
  // markup/classes/versioned URLs, seamless handoff, no second
  // flat-star "Opening…" card, no fade. Version sync is test-locked
  // and scripts/render-loader-frames.mjs re-stamps both files.
  if ((!auth || !pageLoaded) && !failed) return (
    <div id="boot" role="status" aria-label="Loading Starfall"><div className="boot-stage"><picture><source media="(prefers-reduced-motion: reduce)" srcSet="/loader-static.webp?v=4b5543b5" /><img className="boot-img" src="/loader.webp?v=ba76f841" width={168} height={168} alt="" fetchPriority="high" decoding="sync" /></picture></div></div>
  );
  return (
    <MotionConfig reducedMotion="user">
      <main className="auth-gate">
        <motion.section layout="position" className="auth-gate-card" aria-labelledby="auth-gate-title">
          <svg className="auth-gate-star" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
            <path d="M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z" />
          </svg>
          <motion.h1 layout="position" id="auth-gate-title" className="auth-gate-title">Starfall</motion.h1>
          <motion.p layout="position" className="auth-gate-copy">
            {failed ? "Could not check sign-in."
              : provisionFailed ? "Could not create your Starfall. Tap again and allow Workers access."
              : new URLSearchParams(window.location.search).get("hosted") === "invite-only" ? "Hosted Starfall is invite-only for now. You can still own your Starfall on Cloudflare."
              : auth?.googleConfigured ? "Your quiet Starfall. Continue with Google; add your own free Gemini key for AI." : auth?.hostedConfigured ? "Your quiet Starfall. Sign in with Cloudflare; add your own free Gemini key for AI."
              : "Your own quiet Starfall, free on your Cloudflare."}
          </motion.p>
          <MorphPresence open={Boolean(auth && !failed)}>
            <Button type="button" variant="primary" size="M" fullWidth
              onClick={() => window.location.assign(auth?.googleConfigured ? "/api/auth/google"
                : auth?.entryUrl && !auth?.configured ? `${auth.entryUrl}/api/auth/cloudflare?next=provision`
                : "/api/auth/cloudflare")}>
              {auth?.googleConfigured ? "Continue with Google" : "Sign in with Cloudflare"}
            </Button>
          </MorphPresence>
          <MorphPresence open={Boolean(auth && !failed)}>
            <Button type="button" variant="secondary" size="M" fullWidth
              onClick={() => window.location.assign(auth?.entryUrl && !auth?.configured ? `${auth.entryUrl}/api/auth/cloudflare?next=provision`
                : "/api/auth/cloudflare?next=provision")}>
              {auth?.hostedConfigured ? "Own your Starfall on Cloudflare" : "Create my Starfall"}
            </Button>
          </MorphPresence>
          <MorphPresence open={failed}>
            <Button type="button" variant="primary" size="M" fullWidth
              onClick={() => window.location.reload()}>Try again</Button>
          </MorphPresence>
        </motion.section>
      </main>
    </MotionConfig>
  );
}
