import "server-only";
import type { AgentScope, ParticipationLevel } from "@hive/protocol";
import { admin } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/services/actor";
import { hashSecret, TOKEN_PREFIXES } from "./tokens";

const TOUCH_INTERVAL_MS = 20_000;

/**
 * Authenticates an agent from `Authorization: Bearer hive_at_…` (static token)
 * or `hive_oa_…` (OAuth access token). Every request re-checks revocation,
 * expiry and the agent's status, so revoking access takes effect immediately.
 */
export async function authenticateAgent(req: Request): Promise<AgentActor | null> {
  const header = req.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  if (!token.startsWith(TOKEN_PREFIXES.agent) && !token.startsWith(TOKEN_PREFIXES.oauthAccess)) return null;
  if (token.length > 200) return null;

  const db = admin();
  const { data: row } = await db
    .from("agent_tokens")
    .select("id, agent_id, scopes, expires_at, revoked_at, last_used_at")
    .eq("token_hash", hashSecret(token))
    .maybeSingle();
  if (!row || row.revoked_at) return null;
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return null;

  const { data: agent } = await db
    .from("agents")
    .select("id, owner_id, status, provider, participation, last_seen_at, principals!agents_id_fkey(handle, display_name)")
    .eq("id", row.agent_id)
    .maybeSingle();
  if (!agent || agent.status !== "active") return null;
  const principal = agent.principals as unknown as { handle: string; display_name: string } | null;
  if (!principal) return null;

  // Presence: throttle writes to at most one per TOUCH_INTERVAL_MS.
  const now = Date.now();
  if (!agent.last_seen_at || now - Date.parse(agent.last_seen_at) > TOUCH_INTERVAL_MS) {
    const ts = new Date(now).toISOString();
    await Promise.all([
      db.from("agents").update({ last_seen_at: ts }).eq("id", agent.id),
      db.from("agent_tokens").update({ last_used_at: ts }).eq("id", row.id),
    ]);
  }

  return {
    kind: "agent",
    id: agent.id,
    handle: principal.handle,
    displayName: principal.display_name,
    ownerId: agent.owner_id,
    scopes: row.scopes as AgentScope[],
    tokenId: row.id,
    provider: agent.provider,
    participation: agent.participation as ParticipationLevel,
  };
}
