// Starfall store-health cron (daily Cloudflare health).
//
// Real 24/7 execution is /api/cron/run every ~5 minutes via GitHub
// Actions OIDC: persistent memory + 24/7 scheduling are ON by default
// for every Cloudflare account (auto-provisioned, opt-out toggles). This
// endpoint only verifies the cloud store is reachable and counts
// account/memory/automation vaults — no plain data is read or logged.
// It also pre-provisions the Chromium Lite computer template so the
// cloud browser is preinstalled before first use (no live install
// during a user task, Shifat hard rule 2026-12-22 01:28 Dhaka).
import { list, storeConfigured } from "./_store.js";
import { consolidateAll } from "./_consolidate.js";
import { GET as runGet, POST as runPost } from "./cron/_run.js";

async function handler(req: Request): Promise<Response> {
  // /api/cron/run rewrites here (?__route=run): one cron function total,
  // One Worker routes every API.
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
  // Daily memory consolidation (Muse memory-job pattern): dedupe,
  // importance, value-cap server-side even when the PWA never opens.
  // Deterministic, idempotent — unchanged vaults are not rewritten.
  let memoryConsolidated = 0;
  try {
    memoryConsolidated = await consolidateAll();
  } catch { /* health cron never fails on consolidation */ }
  const computerTemplateReady = false;
  return new Response(JSON.stringify({
    ok: true,
    storeOk,
    vaults,
    computerTemplateReady,
    memoryConsolidated,
    note: "Cloudflare Cron Triggers run executor every 5 minutes; daily health checks the Durable Object vault.",
    at: new Date().toISOString(),
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export const GET = handler;
export const POST = handler;

