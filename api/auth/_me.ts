import { cloudflareConfigured, readSession } from "../_auth.js";
import { ensureAccount } from "../_account.js";
import { isDeploymentOwner } from "../_owner.js";
import { storeConfigured } from "../_store.js";

async function handler(req: Request): Promise<Response> {
  const user = await readSession(req);
  const owner = isDeploymentOwner(user);
  let account: unknown = null;
  if (user && owner && storeConfigured()) {
    try {
      const { account: data, created } = await ensureAccount(user.sub, user.login);
      account = {
        provisioned: true,
        created,
        defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
        settings: data.settings,
      };
    } catch {
      account = { provisioned: false };
    }
  }
  return new Response(JSON.stringify({
    configured: cloudflareConfigured(),
    user: user ? { login: user.login, name: user.name?.trim() ?? "", avatar: user.avatar } : null,
    owner,
    defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
    account,
  }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const GET = handler;
