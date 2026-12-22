// Daily memory consolidation, cloud-offline resilient.
//
// The daily cron is one trigger, not the only one: if that tick is
// missed (deploy, config loss), the 5-minute executor notices the
// stamp is overdue and consolidates then. Deterministic, idempotent
// — unchanged vaults are not rewritten (Muse memory-job pattern).
import { get, put, storeConfigured } from "./_store.js";
import { listProfiles } from "./_cloud.js";
import { readAccount, writeAccount } from "./_account.js";
import { isOwnerProfile } from "./_owner.js";
import { consolidateRecords } from "./_memory-policy.js";

const STAMP_KEY = "meta/last-consolidation.json";
const DAY_MS = 86_400_000;

export async function consolidateAll(now = Date.now()): Promise<number> {
  let done = 0;
  if (!storeConfigured()) return 0;
  for (const { profile } of await listProfiles()) {
    if (!isOwnerProfile(profile) || !profile.ownerSub) continue;
    const account = await readAccount(profile.ownerSub).catch(() => null);
    if (!account || account.settings.memoryEnabled === false) continue;
    const out = consolidateRecords(account.records as unknown[], now);
    if (out.changed) {
      await writeAccount(profile.ownerSub,
        { ...account, records: out.records as never[] });
      done += 1;
    }
  }
  await put(STAMP_KEY, JSON.stringify({ at: now })).catch(() => undefined);
  return done;
}

/** Run consolidation only when the stamp says it is overdue. */
export async function consolidateIfOverdue(now = Date.now()): Promise<number> {
  if (!storeConfigured()) return 0;
  let last = 0;
  try {
    const result = await get(STAMP_KEY);
    if (result?.stream) {
      last = Number(JSON.parse(await new Response(result.stream).text())?.at ?? 0);
    }
  } catch { last = 0; }
  if (last && now - last < DAY_MS) return 0;
  return consolidateAll(now);
}
