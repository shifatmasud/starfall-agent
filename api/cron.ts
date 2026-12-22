// Starfall store-health & scheduled executor cron endpoint (Cloudflare).
import { list, storeConfigured } from "./_store.js";
import { GET as runGet, POST as runPost } from "./cron/_run.js";

async function handler(req: Request): Promise<Response> {
  if (new URL(req.url).searchParams.get("__route") === "run") {
    return req.method === "POST" ? runPost(req) : runGet(req);
  }
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401, headers: { "Content-Type": "application/json" },
    });
  }
  let vaults: number | null = null;
  let storeOk = false;
  try {
    if (storeConfigured()) {
      const [memory, accounts, automation] = await Promise.all([
        list({ prefix: "memory/", limit: 1000 }),
        list({ prefix: "accounts/", limit: 1000 }),
        list({ prefix: "automation/", limit: 1000 }),
      ]);
      vaults = memory.blobs.length + accounts.blobs.length + automation.blobs.length;
      storeOk = true;
    }
  } catch {
    storeOk = false;
  }
  return new Response(JSON.stringify({
    ok: true,
    storeOk,
    vaults,
    at: new Date().toISOString(),
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export const GET = handler;
export const POST = handler;
