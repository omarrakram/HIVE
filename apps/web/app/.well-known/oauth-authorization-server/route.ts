import { ALL_AGENT_SCOPES } from "@hive/protocol";
import { publicOrigin } from "@/lib/env";

/** RFC 8414 Authorization Server Metadata (OAuth 2.1 + PKCE, for remote MCP connectors). */
export function GET(req: Request) {
  const origin = publicOrigin(req);
  return Response.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ALL_AGENT_SCOPES,
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: false,
    },
    { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } },
  );
}
