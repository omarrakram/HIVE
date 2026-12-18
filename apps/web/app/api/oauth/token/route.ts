import { publicOrigin } from "@/lib/env";
import { exchangeToken } from "@/lib/services/oauth";
import { CORS, clientIp, oauthError, readForm } from "@/lib/api/oauth-http";

/** OAuth 2.1 token endpoint: authorization_code (+PKCE) and rotating refresh tokens. */
export async function POST(req: Request) {
  try {
    const tokens = await exchangeToken(await readForm(req), publicOrigin(req), clientIp(req));
    return Response.json(tokens, { headers: { ...CORS, "cache-control": "no-store", pragma: "no-cache" } });
  } catch (e) {
    return oauthError(e);
  }
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
