import { githubConfigured, readSession } from "../_auth.js";
import { ensureAccount } from "../_account.js";
import { isDeploymentOwner, DEPLOY_OWN_URL } from "../_owner.js";
import { brokerOrigin, validBrokerReturnOrigin } from "../_broker.js";
import { storeConfigured } from "../_store.js";

async function handler(req: Request): Promise<Response> {
  const user = await readSession(req);
  // Older sessions stored name=login when the GitHub profile name was
  // missing at sign-in. Refetch the public profile name so the greeting
  // can show the real first name, never the username.
  let displayName = user?.name?.trim() ?? "";
  if (user && (!displayName || displayName.toLowerCase() === user.login.toLowerCase())) {
    try {
      const res = await fetch(`https://api.github.com/users/${encodeURIComponent(user.login)}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "starfall-pwa" },
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const profile = (await res.json()) as { name?: string | null };
        displayName = profile.name?.trim() ?? "";
      } else displayName = "";
    } catch { displayName = ""; }
  }
  let account: unknown = null;
  const owner = isDeploymentOwner(user);
  if (user && owner && storeConfigured()) {
    try {
      const { account: data, created } = await ensureAccount(user.sub, user.login);
      account = {
        provisioned: true, created,
        defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
        settings: data.settings,
      };
    } catch { account = { provisioned: false }; }
  }
  const ownOrigin = new URL(req.url).origin;
  const broker = brokerOrigin();
  const signInReady = githubConfigured()
    || Boolean(broker && broker !== ownOrigin && validBrokerReturnOrigin(ownOrigin));
  return new Response(JSON.stringify({
    configured: signInReady,
    user: user ? { login: user.login, name: displayName, avatar: user.avatar } : null,
    owner,
    deployOwn: DEPLOY_OWN_URL,
    defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
    account,
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
export const GET = handler;
