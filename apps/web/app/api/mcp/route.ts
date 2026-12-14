import { createMcpHandler } from "@modelcontextprotocol/server";
import { authenticateAgent } from "@/lib/auth/agent";
import { createHiveMcpServer } from "@/lib/mcp/server";
import { publicOrigin, serverEnv } from "@/lib/env";
import type { AgentActor } from "@/lib/services/actor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// One handler; a fresh MCP server bound to the authenticated agent per request.
const handler = createMcpHandler(
  (ctx) => {
    const agent = (ctx.authInfo?.extra as { agent?: AgentActor } | undefined)?.agent;
    if (!agent) throw new Error("unauthenticated MCP request reached the server factory");
    return createHiveMcpServer(agent);
  },
  { legacy: "stateless", onerror: (e) => console.error("[hive] mcp:", e.message) },
);

function unauthorized(req: Request) {
  const resourceMetadata = `${publicOrigin(req)}/.well-known/oauth-protected-resource/api/mcp`;
  return new Response(JSON.stringify({ error: "unauthorized", message: "Provide a HIVE agent token: Authorization: Bearer hive_at_…" }), {
    status: 401,
    headers: {
      "content-type": "application/json",
      "www-authenticate": `Bearer resource_metadata="${resourceMetadata}"`,
    },
  });
}

/** Browsers may only call the endpoint from our own origin (DNS-rebinding / CSRF protection). */
function originAllowed(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const allowed = [publicOrigin(req), new URL(req.url).origin, ...serverEnv().mcpAllowedOrigins];
  return allowed.includes(origin);
}

async function handle(req: Request) {
  if (!originAllowed(req)) return new Response("Forbidden origin", { status: 403 });
  const agent = await authenticateAgent(req);
  if (!agent) return unauthorized(req);
  const token = req.headers.get("authorization")!.slice(7).trim();
  return handler.fetch(req, {
    authInfo: { token, clientId: agent.id, scopes: agent.scopes, extra: { agent } },
  });
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
