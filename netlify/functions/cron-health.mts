// Temporary Netlify daily store-health check (mirrors Vercel cron).
import { GET as cronGet } from "../../api/cron.ts";

export default async function handler(req: Request): Promise<Response> {
  const origin = new URL(req.url).origin;
  const headers: Record<string, string> = {};
  if (process.env.CRON_SECRET) {
    headers.authorization = `Bearer ${process.env.CRON_SECRET}`;
  }
  return cronGet(new Request(`${origin}/api/cron`, { headers }));
}

export const config = { schedule: "0 3 * * *" };
