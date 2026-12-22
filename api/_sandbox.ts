// Vercel Sandbox — internal cloud code runner (Shifat 2026-12-21:
// use Vercel ROI features where safe). Not a default connector and no
// new UI: router can pick internal_run_code, the person confirms,
// and this server endpoint runs short JavaScript/Python in an isolated
// microVM. Signed-in GitHub account only, same-origin only, network
// denied, no environment/secrets passed in, non-persistent, 1 vCPU,
// 60s hard cap, output truncated. Hobby quota exhaustion pauses
// creation on Vercel's side with no charge.
import { Sandbox } from "@vercel/sandbox";
import { readSession } from "./_auth.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";
import { json, rateLimited, clientIp } from "./_cloud.js";
import { isNetlify } from "./_store.js";

const MAX_CODE = 20_000;
const MAX_OUTPUT = 8_000;

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const user = await readSession(req);
  if (!user) return json({ error: "sign in with GitHub first" }, 401);
  if (!isDeploymentOwner(user)) return ownerOnlyResponse();
  if (isNetlify()) return json({ error: "Code runner runs on the final Vercel deployment. This temporary test host has no sandbox yet." }, 503);
  if (rateLimited(`sandbox:${user.sub}:${clientIp(req)}`, 20)) {
    return json({ error: "slow down" }, 429);
  }
  const body = await req.json().catch(() => null) as
    { language?: string; code?: string } | null;
  const language = body?.language === "python" ? "python" : "javascript";
  const code = String(body?.code ?? "");
  if (!code.trim()) return json({ error: "No code to run." }, 400);
  if (code.length > MAX_CODE) return json({ error: "Code is too long for one sandbox run." }, 400);

  let sandbox: Awaited<ReturnType<typeof Sandbox.create>> | null = null;
  try {
    sandbox = await Sandbox.create({
      timeout: 60_000,
      resources: { vcpus: 1 },
      networkPolicy: "deny-all",
      persistent: false,
      tags: { app: "starfall", purpose: "run-code" },
    });
    const result = language === "python"
      ? await sandbox.runCommand("python3", ["-c", code], { timeoutMs: 30_000 })
      : await sandbox.runCommand("node", ["-e", code], { timeoutMs: 30_000 });
    const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);
    return json({
      ok: result.exitCode === 0,
      exitCode: result.exitCode,
      stdout: stdout.slice(0, MAX_OUTPUT),
      stderr: stderr.slice(0, MAX_OUTPUT),
    });
  } catch {
    return json({
      error: "Cloud sandbox could not run that right now. It may be at the free limit; try again later.",
    }, 502);
  } finally {
    await sandbox?.stop().catch(() => undefined);
  }
}

export default { fetch: handler };
