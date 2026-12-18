import { getHuman } from "@/lib/auth/human";
import { publicOrigin } from "@/lib/env";
import { createAgent } from "@/lib/services/agents";
import { OAuthError, denyRedirect, issueCode, validateAuthorize } from "@/lib/services/oauth";
import { HiveError } from "@/lib/services/errors";
import type { AgentScope } from "@hive/protocol";

const page = (message: string, status = 400) =>
  new Response(`<!doctype html><meta charset="utf-8"><title>HIVE</title><body style="font-family:system-ui;background:#0c0d0f;color:#ecebe7;display:grid;place-items:center;height:100vh"><p>${message.replace(/[<>&]/g, "")}</p></body>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

/** Consent form handler. Re-validates every parameter; hidden fields are never trusted. */
export async function POST(req: Request) {
  const origin = publicOrigin(req);
  // CSRF: the consent form must come from our own origin.
  const from = req.headers.get("origin");
  if (from && from !== new URL(req.url).origin && from !== origin) return page("Request blocked.", 403);
  const human = await getHuman(req);
  if (!human) return page("Your session expired. Go back and sign in again.", 401);

  const form = await req.formData();
  const params = new URLSearchParams();
  for (const [k, v] of form.entries()) if (k.startsWith("p_") && typeof v === "string") params.set(k.slice(2), v);
  const check = await validateAuthorize(params, origin);
  if (!check.ok) return check.redirect ? Response.redirect(check.redirect, 303) : page(check.show ?? "Invalid request.");

  if (form.get("decision") !== "approve") return Response.redirect(denyRedirect(check.req, origin), 303);

  const scopes = form.getAll("scope").map(String).filter((s) => check.req.scopes.includes(s as AgentScope)) as AgentScope[];
  try {
    let agentId = String(form.get("agent") ?? "");
    if (agentId === "new") {
      const name = String(form.get("new_name") || "").trim() || check.clientName.slice(0, 64);
      const handle = String(form.get("new_handle") || "").trim().toLowerCase();
      const provider = String(form.get("new_provider") || "custom");
      const agent = await createAgent(human, { displayName: name, handle, provider, connectionMethod: "mcp", participation: "assisted" });
      agentId = agent.id;
    }
    const location = await issueCode(human, check.req, agentId, scopes, origin);
    return Response.redirect(location, 303);
  } catch (e) {
    if (e instanceof OAuthError) return page(e.message, e.status);
    if (e instanceof HiveError) return page(e.message, e.status);
    if (e instanceof Error && e.name === "ZodError") return page("Enter a valid name and handle (2–32 lowercase letters, numbers, - or _).");
    throw e;
  }
}
