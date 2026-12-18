import "server-only";
import { OAuthError } from "@/lib/services/oauth";

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, mcp-protocol-version",
};

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || "local";
}

/** Reads an OAuth request body (form-encoded per spec; JSON tolerated). */
export async function readForm(req: Request): Promise<URLSearchParams> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const json = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(json).map(([k, v]) => [k, String(v)]));
  }
  return new URLSearchParams(await req.text());
}

export function oauthError(e: unknown) {
  if (e instanceof OAuthError) {
    return Response.json({ error: e.error, error_description: e.description }, { status: e.status, headers: { ...CORS, "cache-control": "no-store" } });
  }
  console.error("[hive] oauth error:", e);
  return Response.json({ error: "server_error" }, { status: 500, headers: CORS });
}
