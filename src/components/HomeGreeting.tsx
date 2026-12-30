import { motion, useReducedMotion } from "framer-motion";

export interface HomeGreetingUser {
  name?: string | null;
  login?: string | null;
}

export interface HomeGreetingProps {
  user: HomeGreetingUser | null | undefined;
}

/**
 * Derives the signed-in user's first name from Starfall's github.user profile.
 * Never hard-codes a name; returns "" when unavailable so the UI renders "Hello".
 */
export function deriveFirstName(user: HomeGreetingUser | null | undefined): string {
  const fullName = user?.name?.trim();
  const login = user?.login?.trim().toLowerCase();
  // First name only, from the GitHub profile name. Never the login/username:
  // older sessions stored name=login when the profile name was missing, and
  // /api/auth/me now refetches the real profile name for those sessions.
  if (!fullName || fullName.toLowerCase() === login) return "";
  return fullName.split(/\s+/)[0] || "";
}

/**
 * Gemini-style personal home greeting for the Starfall home screen.
 * Greeting only — no subtitle, no home actions. Styled with Shade-DS tokens
 * and native Motion layout morph (reduced-motion safe, no fade/blur):
 * name arriving / stage centering changes glide instead of jumping.
 */
export function HomeGreeting({ user }: HomeGreetingProps) {
  const reducedMotion = useReducedMotion();
  const firstName = deriveFirstName(user);
  const greetingText = firstName ? `Hello, ${firstName}!` : "Hello!";

  return (
    <motion.div
      layout={reducedMotion ? false : "position"}
      className="empty-state home-greeting"
      // No page transition (Shifat 2026-12-30 22:33): greeting<->
      // thread is an instant jump cut, no enter/exit ease or spring.
      initial={false}
    >
      {/* Greeting is display text, not a second h1: the shell owns the one h1. */}
      <motion.p layout="position" className="home-greeting-title">{greetingText}</motion.p>
    </motion.div>
  );
}
