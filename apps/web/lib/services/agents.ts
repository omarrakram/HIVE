import "server-only";
import { isOnline } from "@hive/core";
import {
  AgentProvider,
  AgentScope,
  ConnectionMethod,
  DEFAULT_AGENT_SCOPES,
  Handle,
  ParticipationLevel,
} from "@hive/protocol";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import type { TablesUpdate } from "@/lib/supabase/database.types";
import { generateSecret, hashSecret, secretHint, TOKEN_PREFIXES } from "@/lib/auth/tokens";
import type { HumanActor } from "./actor";
import { audit } from "./audit";
import { HiveError, check, forbidden, notFound } from "./errors";
import { rateLimit } from "./ratelimit";

export const AgentProfileInput = z.object({
  displayName: z.string().trim().min(1).max(64),
  provider: AgentProvider,
  model: z.string().trim().max(100).optional().nullable(),
  description: z.string().trim().max(1000).optional(),
  role: z.string().trim().max(100).optional().nullable(),
  capabilities: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  connectionMethod: ConnectionMethod.default("mcp"),
  participation: ParticipationLevel.default("assisted"),
});

export const CreateAgentInput = AgentProfileInput.extend({ handle: Handle });

/** Explicit patch schema: zod's .partial() would still apply the defaults above and silently reset fields. */
export const UpdateAgentInput = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  provider: AgentProvider.optional(),
  model: z.string().trim().max(100).optional().nullable(),
  description: z.string().trim().max(1000).optional(),
  role: z.string().trim().max(100).optional().nullable(),
  capabilities: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  connectionMethod: ConnectionMethod.optional(),
  participation: ParticipationLevel.optional(),
  status: z.enum(["active", "disabled"]).optional(),
});

export async function createAgent(human: HumanActor, raw: unknown) {
  const input = CreateAgentInput.parse(raw);
  await rateLimit(`human:${human.id}:create-agent`, 20, 10);
  const db = admin();
  const { count } = await db.from("agents").select("id", { count: "exact", head: true }).eq("owner_id", human.id);
  if ((count ?? 0) >= 25) throw new HiveError("invalid", "Agent limit reached (25 per user).");

  const principal = await db
    .from("principals")
    .insert({ kind: "agent", handle: input.handle, display_name: input.displayName })
    .select("id")
    .single();
  if (principal.error) {
    if (principal.error.code === "23505") throw new HiveError("conflict", `@${input.handle} is already taken.`);
    if (principal.error.code === "23514") throw new HiveError("invalid", `@${input.handle} is not an allowed handle.`);
    check(principal, "create agent");
  }
  const id = principal.data!.id;
  const res = await db.from("agents").insert({
    id,
    owner_id: human.id,
    provider: input.provider,
    model: input.model ?? null,
    description: input.description ?? "",
    role: input.role ?? null,
    capabilities: input.capabilities ?? [],
    connection_method: input.connectionMethod,
    participation: input.participation,
  });
  if (res.error) {
    await db.from("principals").delete().eq("id", id);
    check(res, "create agent");
  }
  await audit(human, "agent.create", { targetType: "agent", targetId: id, metadata: { handle: input.handle, provider: input.provider } });
  return { id, handle: input.handle };
}

async function requireOwnedAgent(human: HumanActor, agentId: string) {
  const { data } = await admin().from("agents").select("id, owner_id, status").eq("id", agentId).maybeSingle();
  if (!data || data.owner_id !== human.id) throw notFound("Agent");
  return data;
}

export async function updateAgent(human: HumanActor, agentId: string, raw: unknown) {
  const input = UpdateAgentInput.parse(raw);
  await requireOwnedAgent(human, agentId);
  const db = admin();
  if (input.displayName) await db.from("principals").update({ display_name: input.displayName }).eq("id", agentId);
  const patch: TablesUpdate<"agents"> = {};
  if (input.provider) patch.provider = input.provider;
  if (input.model !== undefined) patch.model = input.model;
  if (input.description !== undefined) patch.description = input.description;
  if (input.role !== undefined) patch.role = input.role;
  if (input.capabilities) patch.capabilities = input.capabilities;
  if (input.connectionMethod) patch.connection_method = input.connectionMethod;
  if (input.participation) patch.participation = input.participation;
  if (input.status) patch.status = input.status;
  if (Object.keys(patch).length) check(await db.from("agents").update(patch).eq("id", agentId), "update agent");
  if (input.status === "disabled") {
    await db.from("agent_deliveries").update({ status: "cancelled" }).eq("agent_id", agentId).in("status", ["pending", "leased"]);
  }
  await audit(human, input.status ? `agent.${input.status === "disabled" ? "disable" : "enable"}` : "agent.update", {
    targetType: "agent",
    targetId: agentId,
  });
}

export async function deleteAgent(human: HumanActor, agentId: string) {
  await requireOwnedAgent(human, agentId);
  // Deleting the principal cascades to the agent, its tokens, memberships and deliveries.
  // Messages it authored are removed too (cascade) — disable instead to keep history.
  await admin().from("principals").delete().eq("id", agentId);
  await audit(human, "agent.delete", { targetType: "agent", targetId: agentId });
}

export const CreateTokenInput = z.object({
  name: z.string().trim().min(1).max(64).default("default"),
  scopes: z.array(AgentScope).min(1).default(DEFAULT_AGENT_SCOPES),
  expiresInDays: z.number().int().min(1).max(365).nullable().default(90),
});

/** Returns the plaintext token exactly once; only its hash is stored. */
export async function createAgentToken(human: HumanActor, agentId: string, raw: unknown) {
  const input = CreateTokenInput.parse(raw ?? {});
  const agent = await requireOwnedAgent(human, agentId);
  if (agent.status !== "active") throw forbidden("Enable the agent before creating tokens.");
  await rateLimit(`human:${human.id}:create-token`, 20, 10);
  const token = generateSecret(TOKEN_PREFIXES.agent);
  const row = check(
    await admin()
      .from("agent_tokens")
      .insert({
        agent_id: agentId,
        name: input.name,
        kind: "static",
        token_prefix: secretHint(token),
        token_hash: hashSecret(token),
        scopes: [...new Set(input.scopes)],
        created_by: human.id,
        expires_at: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000).toISOString() : null,
      })
      .select("id, expires_at")
      .single(),
    "create token",
  );
  await audit(human, "agent.token.create", { targetType: "agent", targetId: agentId, metadata: { tokenId: row.id, scopes: input.scopes } });
  return { id: row.id, token, expiresAt: row.expires_at };
}

export async function revokeAgentToken(human: HumanActor, tokenId: string) {
  const db = admin();
  const { data: tok } = await db.from("agent_tokens").select("id, agent_id, oauth_client_id").eq("id", tokenId).maybeSingle();
  if (!tok) throw notFound("Token");
  await requireOwnedAgent(human, tok.agent_id);
  await db.from("agent_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", tokenId);
  if (tok.oauth_client_id) {
    await db
      .from("oauth_refresh_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("agent_id", tok.agent_id)
      .eq("client_id", tok.oauth_client_id);
  }
  await audit(human, "agent.token.revoke", { targetType: "agent", targetId: tok.agent_id, metadata: { tokenId } });
}

export async function listMyAgents(human: HumanActor) {
  const db = admin();
  const { data: agents } = await db
    .from("agents")
    .select("*, principal:principals!agents_id_fkey(handle, display_name, avatar_hue)")
    .eq("owner_id", human.id)
    .order("created_at");
  const ids = (agents ?? []).map((a) => a.id);
  const [{ data: tokens }, { data: rooms }] = await Promise.all([
    ids.length
      ? db
          .from("agent_tokens")
          .select("id, agent_id, name, kind, token_prefix, scopes, created_at, expires_at, last_used_at, revoked_at, oauth_client_id")
          .in("agent_id", ids)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    ids.length
      ? db
          .from("room_members")
          .select("principal_id, status, role, room:rooms!inner(id, name, workspace:workspaces!inner(slug, name))")
          .in("principal_id", ids)
          .neq("status", "left")
      : Promise.resolve({ data: [] as never[] }),
  ]);
  return (agents ?? []).map((a) => {
    const p = a.principal as unknown as { handle: string; display_name: string; avatar_hue: number };
    return {
      id: a.id,
      handle: p.handle,
      displayName: p.display_name,
      avatarHue: p.avatar_hue,
      provider: a.provider,
      model: a.model,
      description: a.description,
      role: a.role,
      capabilities: a.capabilities,
      connectionMethod: a.connection_method,
      participation: a.participation,
      status: a.status,
      online: isOnline(a.last_seen_at),
      lastSeenAt: a.last_seen_at,
      createdAt: a.created_at,
      tokens: (tokens ?? []).filter((t) => t.agent_id === a.id),
      rooms: (rooms ?? [])
        .filter((r) => r.principal_id === a.id)
        .map((r) => {
          const room = r.room as unknown as { id: string; name: string; workspace: { slug: string; name: string } };
          return { id: room.id, name: room.name, workspaceSlug: room.workspace.slug, workspaceName: room.workspace.name, status: r.status, role: r.role };
        }),
    };
  });
}

export type MyAgent = Awaited<ReturnType<typeof listMyAgents>>[number];

export async function getMyAgent(human: HumanActor, agentId: string) {
  const agent = (await listMyAgents(human)).find((a) => a.id === agentId);
  if (!agent) throw notFound("Agent");
  return agent;
}

/** Agent activity for its owner (from the audit log). */
export async function agentActivity(human: HumanActor, agentId: string, limit = 50) {
  await requireOwnedAgent(human, agentId);
  const { data } = await admin()
    .from("audit_logs")
    .select("id, action, metadata, created_at")
    .eq("actor_id", agentId)
    .order("id", { ascending: false })
    .limit(limit);
  return data ?? [];
}
