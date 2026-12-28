import { useEffect, useState, type ReactNode } from "react";
import { motion, MotionConfig } from "framer-motion";
import { MorphPresence } from "./primitives";
import { Button } from "./core/Button";
import { gentleSpring } from "../motion";
import { shadeTokens } from "../theme";

type AuthState = { configured?: boolean; user?: unknown; mode?: string; entryUrl?: string } | null;

/** Zero signed-out (Shifat, 2026-12-22): Cloudflare sign-in first. App, key,
 * memory, chats, connectors and settings never mount signed out. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (r) => { if (!r.ok) throw new Error("auth"); return r.json(); })
      .then((d) => { if (live) setAuth(d as AuthState); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);
  const user = auth?.user;
  const entry = auth?.mode === "entry";
  const provisionFailed = new URLSearchParams(window.location.search).get("provision") === "failed";
  if (user) return <>{children}</>;
  // One preloader only (Shifat 2026-12-27): while sign-in checks,
  // keep the exact metallic 3D logo from index.html #boot — same
  // markup/classes/versioned URLs, seamless handoff, no second
  // flat-star "Opening…" card, no fade. Version sync is test-locked
  // and scripts/render-loader-frames.mjs re-stamps both files.
  if (!auth && !failed) return (
    <div id="boot" role="status" aria-label="Loading Starfall"><div className="boot-stage"><picture><source media="(prefers-reduced-motion: reduce)" srcSet="/loader-static.webp?v=4b5543b5" /><img className="boot-img" src="/loader.webp?v=ba76f841" width={168} height={168} alt="" fetchPriority="high" decoding="sync" /></picture></div></div>
  );
  return (
    <MotionConfig transition={gentleSpring} reducedMotion="user">
      <main className="auth-gate">
        <motion.section layout className="auth-gate-card" aria-labelledby="auth-gate-title">
          <svg className="auth-gate-star" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
            <path d="M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z" />
          </svg>
          <motion.h1 layout="position" id="auth-gate-title" className="auth-gate-title">Starfall</motion.h1>
          <motion.p layout="position" className="auth-gate-copy">
            {failed ? "Could not check sign-in."
              : provisionFailed ? "Could not create your Starfall. Tap again and allow Workers access."
              : entry ? "Your own quiet Starfall, free on your Cloudflare."
              : "Sign in to your private cloud."}
          </motion.p>
          <MorphPresence open={Boolean(auth && !failed)}>
            <Button type="button" variant="primary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={() => window.location.assign(entry ? "/api/auth/cloudflare?next=provision"
                : auth?.entryUrl && !auth?.configured ? `${auth.entryUrl}/api/auth/cloudflare?next=provision`
                : "/api/auth/cloudflare")}>
              {entry ? "Create my Starfall" : "Sign in with Cloudflare"}
            </Button>
          </MorphPresence>
          <MorphPresence open={Boolean(auth && !failed && entry)}>
            <Button type="button" variant="tertiary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={() => window.location.assign("/api/auth/cloudflare?next=provision")}>
              I already have my Starfall
            </Button>
          </MorphPresence>
          <MorphPresence open={failed}>
            <Button type="button" variant="primary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={() => window.location.reload()}>Try again</Button>
          </MorphPresence>
        </motion.section>
      </main>
    </MotionConfig>
  );
}
