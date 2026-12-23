// Resume-after-connect (pattern idea from Botstack waitForConnections,
// MIT; original code): if the person had a request typed when OAuth
// sign-in started, carry on with it once that connector connects —
// instead of dropping the turn. Once only, matching connector only,
// short TTL, never secrets.
import type { KeyValueStorage } from "./oauth-pending.ts";
export const CONNECT_RESUME_KEY = "starfall.connectResume.v1";
export const CONNECT_RESUME_TTL_MS = 30 * 60_000;
const SECRET = /\b(api[_-]?key|password|token|secret|bearer)\b\s*[:=]/i;
export function savePendingIntent(s: KeyValueStorage, x: { serverId: string; text: string; now: number }): boolean {
  const text = x.text.trim().slice(0, 500);
  if (!x.serverId || !text || SECRET.test(text)) return false;
  try { s.setItem(CONNECT_RESUME_KEY, JSON.stringify({ serverId: x.serverId, text, at: x.now })); return true; }
  catch { return false; }
}
export function takePendingIntent(s: KeyValueStorage, serverId: string, now: number): string | null {
  let raw: string | null = null;
  try { raw = s.getItem(CONNECT_RESUME_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as { serverId?: string; text?: string; at?: number };
    if (p.serverId !== serverId) return null; // other connector: keep waiting
    s.removeItem(CONNECT_RESUME_KEY); // once only, even if expired
    if (!p.text || typeof p.at !== "number" || now - p.at > CONNECT_RESUME_TTL_MS) return null;
    return p.text;
  } catch { try { s.removeItem(CONNECT_RESUME_KEY); } catch {} return null; }
}
