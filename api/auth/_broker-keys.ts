// Public broker signing key. User deployments fetch this to verify
// identity assertions; the private key never leaves the hosted
// instance. Cacheable — assertions live 2 minutes, keys rotate only
// with the hosted secret.
import { brokerPublicJwk } from "../_broker.js";
import { serverSecret } from "../_auth.js";

async function handler(): Promise<Response> {
  if (!serverSecret()) {
    return new Response(JSON.stringify({ error: "broker not configured" }),
      { status: 503, headers: { "Content-Type": "application/json" } });
  }
  return new Response(JSON.stringify({ keys: [brokerPublicJwk()] }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=300",
    },
  });
}
export const GET = handler;
