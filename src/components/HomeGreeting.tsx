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
  // Never greet with raw email/@handle (stored preferredName may hold
  // one): fall back to prettified local-part, trailing digits stripped.
  if (fullName.includes("@")) {
    const local = fullName.replace(/^@+/, "").split("@")[0]?.split("+")[0] ?? "";
    const part = local.split(/[._-]+/).map((p) => p.replace(/\d+$/, "")).find((p) => /[a-z]/i.test(p)) ?? "";
    return part ? part.charAt(0).toUpperCase() + part.slice(1) : "";
  }
  return (fullName.split(/\s+/)[0] || "").replace(/^@+/, "").replace(/\d+$/, "");
}

/**
 * Gemini-style personal home greeting. No appear animation
 * (Shifat 2027-01-01): plain static text, instant.
 */
export function HomeGreeting({ user }: HomeGreetingProps) {
  const firstName = deriveFirstName(user);
  const greetingText = firstName ? `Hello, ${firstName}!` : "Hello!";

  return (
    <div className="empty-state home-greeting">
      {/* Greeting is display text, not a second h1: the shell owns the one h1. */}
      <p className="home-greeting-title">{greetingText}</p>
    </div>
  );
}
