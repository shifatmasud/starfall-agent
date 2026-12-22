// Starfall Computer API — persistent encrypted per-account workspace on Cloudflare.
// No shell by design (no Vercel Sandbox). File operations run directly against
// the encrypted workspace store; remote hands handle shell/browser execution.
import { del, get, put, storeConfigured } from "./_store.js";
import { readSession, sha256Hex } from "./_auth.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";
import {
  clientIp, decryptSecret, encryptSecret, json, rateLimited,
} from "./_cloud.js";
import {
  computerStatus, deleteComputerFile, exportComputer, listComputerFiles,
  readComputerFile, resetComputer, restoreComputerSnapshot,
  sanitizeComputerWorkspace, seedComputerWorkspace, snapshotComputer,
  writeComputerFile, type ComputerWorkspace,
} from "../server/computer.js";

async function computerVault(sub: string): Promise<string> {
  return (await sha256Hex(`starfall-computer:${sub}`)).slice(0, 40);
}

async function loadWorkspace(sub: string): Promise<ComputerWorkspace> {
  const vault = await computerVault(sub);
  try {
    const result = await get(`computer/${vault}.json`);
    if (result?.statusCode === 200 && result.stream) {
      const stored = JSON.parse(await new Response(result.stream).text()) as { enc?: string };
      const plain = stored.enc ? await decryptSecret(stored.enc) : "";
      if (plain) return sanitizeComputerWorkspace(JSON.parse(plain));
    }
  } catch { /* first boot seeds below */ }
  return seedComputerWorkspace();
}

async function saveWorkspace(sub: string, ws: ComputerWorkspace): Promise<void> {
  const vault = await computerVault(sub);
  const enc = await encryptSecret(JSON.stringify(ws));
  await put(`computer/${vault}.json`, JSON.stringify({ enc, updatedAt: ws.updatedAt, version: 1 }));
}

export async function deleteComputer(sub: string): Promise<void> {
  const vault = await computerVault(sub);
  await del(`computer/${vault}.json`).catch(() => undefined);
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  const user = await readSession(req);
  if (!user) return json({ error: "sign in first" }, 401);
  if (!isDeploymentOwner(user)) return ownerOnlyResponse();
  if (!storeConfigured()) {
    return json({ error: "cloud computer store is not connected yet" }, 503);
  }
  if (rateLimited(`computer:${user.sub}:${clientIp(req)}`, 30)) {
    return json({ error: "slow down" }, 429);
  }

  const ws = await loadWorkspace(user.sub);

  if (req.method === "GET") {
    return json({ ok: true, status: computerStatus(ws), files: listComputerFiles(ws) });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return json({ error: "bad json" }, 400);
  const action = String(body.action ?? "");
  const confirmed = body.confirmed === true;
  const needsYes = (what: string) => json({
    error: `Say yes first, then I will ${what}.`, needs_confirmation: true,
  }, 409);

  switch (action) {
    case "status":
      return json({ ok: true, status: computerStatus(ws), files: listComputerFiles(ws) });
    case "list":
      return json({ ok: true, files: listComputerFiles(ws), status: computerStatus(ws) });
    case "read": {
      const file = readComputerFile(ws, String(body.path ?? ""));
      return file ? json({ ok: true, file }) : json({ error: "No such file on the computer." }, 404);
    }
    case "write": {
      const result = writeComputerFile(ws, String(body.path ?? ""), String(body.text ?? ""));
      if (!result.ok) return json({ error: (result as { error: string }).error }, 400);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "delete": {
      if (!confirmed) return needsYes("delete that file from the computer");
      const result = deleteComputerFile(ws, String(body.path ?? ""));
      if (!result.ok) return json({ error: (result as { error: string }).error }, 404);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "snapshot": {
      const result = snapshotComputer(ws, String(body.label ?? "Snapshot"));
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "restore": {
      if (!confirmed) return needsYes("restore that snapshot");
      const result = restoreComputerSnapshot(ws, String(body.id ?? body.label ?? ""));
      if (!result.ok) return json({ error: (result as { error: string }).error }, 404);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "reset": {
      if (!confirmed) return needsYes("reset the computer workspace");
      const result = resetComputer(ws);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "export":
      return json({ ok: true, export: exportComputer(ws) });
    case "run":
      return json({ error: "Shell execution is disabled by design. Connect a remote MCP hand instead." }, 501);
    default:
      return json({ error: "unknown computer action" }, 400);
  }
}

export default { fetch: handler };
