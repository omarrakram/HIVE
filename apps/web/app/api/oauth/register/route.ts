import { registerClient } from "@/lib/services/oauth";
import { CORS, clientIp, oauthError } from "@/lib/api/oauth-http";

/** RFC 7591 Dynamic Client Registration (public clients only). */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const client = await registerClient(body, clientIp(req));
    return Response.json(client, { status: 201, headers: { ...CORS, "cache-control": "no-store" } });
  } catch (e) {
    return oauthError(e);
  }
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
