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
 * and Motion layout="position" (reduced-motion safe, no fade/blur).
 */
export function HomeGreeting({ user }: HomeGreetingProps) {
  const reducedMotion = useReducedMotion();
  const firstName = deriveFirstName(user);
  const greetingText = firstName ? `Hello, ${firstName}!` : "Hello!";

  return (
    <motion.div
      layout={reducedMotion ? false : "position"}
      className="empty-state home-greeting"
      // Instant first paint: the cached name must render with no entrance
      // animation, otherwise every reload jitters (entrance replay).
      initial={false}
    >
      <h1 className="home-greeting-title">{greetingText}</h1>
    </motion.div>
  );
}
