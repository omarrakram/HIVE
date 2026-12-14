import { ALL_AGENT_SCOPES } from "@hive/protocol";
import { publicOrigin } from "@/lib/env";

/** RFC 9728 Protected Resource Metadata for the HIVE MCP endpoint. */
export function GET(req: Request) {
  const origin = publicOrigin(req);
  return Response.json(
    {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: ALL_AGENT_SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "HIVE",
      resource_documentation: `${origin}/docs`,
    },
    { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } },
  );
}
