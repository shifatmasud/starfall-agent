// Temporary Netlify scheduled executor (24/7 schedules machine-off).
// Mirrors the GitHub-Actions /api/cron/run cadence on Vercel. The
// CRON_SECRET never leaves the server: it is attached here, in-process.
import { GET as runGet } from "../../api/cron/_run.ts";

export default async function handler(req: Request): Promise<Response> {
  const origin = new URL(req.url).origin;
  const headers: Record<string, string> = {};
  if (process.env.CRON_SECRET) {
    headers.authorization = `Bearer ${process.env.CRON_SECRET}`;
  }
  return runGet(new Request(`${origin}/api/cron/run`, { headers }));
}

export const config = { schedule: "*/5 * * * *" };
