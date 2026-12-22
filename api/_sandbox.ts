// No shell/container on Cloudflare Free. Plain unavailable, never fake.
import { readSession } from "./_auth.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";
import { json } from "./_cloud.js";
async function handler(req:Request):Promise<Response>{
  const user=await readSession(req);
  if(!user) return json({error:"sign in with Cloudflare first"},401);
  if(!isDeploymentOwner(user)) return ownerOnlyResponse();
  return json({error:"No shell here by design. Workspace files, snapshots, Browser Run and remote MCP hands are the computer. InstaBox free cloud computer is a default connector — connect it in Connectors.",code:"shell-not-free"},503);
}
export default {fetch:handler};
