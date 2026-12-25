import { useEffect, useState, type ReactNode } from "react";
import { motion, MotionConfig } from "framer-motion";
import { Button } from "./core/Button";
import { gentleSpring, appearTransition } from "../motion";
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
  if (user) return <>{user ? children : null}</>;
  return (
    <MotionConfig transition={gentleSpring}>
      <main className="auth-gate">
        <motion.section className="auth-gate-card" initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }} transition={appearTransition}
          aria-labelledby="auth-gate-title">
          <svg className="auth-gate-star" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
            <path d="M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z" />
          </svg>
          <h1 id="auth-gate-title" className="auth-gate-title">Starfall</h1>
          <p className="auth-gate-copy">
            {failed ? "Could not check sign-in. Try again."
              : provisionFailed ? "Could not create your Starfall. Tap again and allow Workers access."
              : entry ? "Your own quiet Starfall, free on your Cloudflare."
              : auth ? "Sign in to your private cloud."
              : "Opening your private cloud…"}
          </p>
          {auth && !failed && (
            <Button type="button" variant="primary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={() => window.location.assign(entry ? "/api/auth/cloudflare?next=provision"
                : auth?.entryUrl && !auth?.configured ? `${auth.entryUrl}/api/auth/cloudflare?next=provision`
                : "/api/auth/cloudflare")}>
              {entry ? "Create my Starfall" : "Sign in with Cloudflare"}
            </Button>
          )}
          {auth && !failed && entry && (
            <Button type="button" variant="tertiary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={() => window.location.assign("/api/auth/cloudflare?next=provision")}>
              I already have my Starfall
            </Button>
          )}
          {failed && (
            <Button type="button" variant="primary" size="M" transition={gentleSpring}
              customRadius={shadeTokens.Radius.L} className="btn-tap auth-gate-btn"
              onClick={() => window.location.reload()}>Try again</Button>
          )}
        </motion.section>
      </main>
    </MotionConfig>
  );
}
