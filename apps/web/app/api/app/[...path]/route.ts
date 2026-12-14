import { ZodError } from "zod";
import { requireHuman } from "@/lib/auth/human";
import { matchRoute } from "@/lib/api/routes";
import { HiveError } from "@/lib/services/errors";
import { publicOrigin } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function dispatch(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await ctx.params;
    const url = new URL(req.url);
    // CSRF: cookie-authenticated mutations must come from our own origin.
    if (req.method !== "GET" && !req.headers.get("authorization")) {
      const origin = req.headers.get("origin");
      if (!origin || (origin !== url.origin && origin !== publicOrigin(req))) {
        throw new HiveError("forbidden", "Cross-origin request rejected.");
      }
    }
    const match = matchRoute(req.method, `/${path.join("/")}`);
    if (!match) throw new HiveError("not_found", "Unknown endpoint");
    const human = await requireHuman(req);
    let parsed: unknown;
    const body = async () => {
      if (parsed === undefined) {
        try {
          parsed = await req.json();
        } catch {
          throw new HiveError("invalid", "Expected a JSON body.");
        }
      }
      return parsed;
    };
    const data = await match.handler({ req, url, params: match.params, human, body });
    return Response.json({ data: data ?? null });
  } catch (e) {
    if (e instanceof HiveError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    if (e instanceof ZodError) {
      return Response.json(
        { error: { code: "invalid", message: e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ") } },
        { status: 400 },
      );
    }
    console.error("[hive] api error:", e);
    return Response.json({ error: { code: "internal", message: "Something went wrong." } }, { status: 500 });
  }
}

export const GET = dispatch;
export const POST = dispatch;
export const PATCH = dispatch;
export const DELETE = dispatch;
