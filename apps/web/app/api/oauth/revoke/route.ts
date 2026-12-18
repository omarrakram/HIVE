import { revokeToken } from "@/lib/services/oauth";
import { CORS, readForm } from "@/lib/api/oauth-http";

/** RFC 7009 token revocation. Always 200 so it can't be used to probe tokens. */
export async function POST(req: Request) {
  const token = (await readForm(req)).get("token") ?? "";
  if (token && token.length < 200) await revokeToken(token).catch(() => undefined);
  return new Response(null, { status: 200, headers: CORS });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
