import "server-only";
import { isOnline } from "@hive/core";
import {
  AgentScope,
  LIMITS,
  RoomMode,
  RoomSettingsPatch,
  UNTRUSTED_CONTENT_NOTICE,
  resolveRoomSettings,
  type Participant,
} from "@hive/protocol";
import { z } from "zod";
import type { TablesUpdate } from "@/lib/supabase/database.types";
import { admin } from "@/lib/supabase/admin";
import type { Actor, AgentActor, HumanActor } from "./actor";
import { getRoomAccess, requireWorkspaceRole } from "./access";
import { audit } from "./audit";
import { HiveError, asJson, check, forbidden, invalid, notFound } from "./errors";
import { postSystemNotice } from "./messages";

export const CreateRoomInput = z.object({
  workspaceId: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.roomNameMax)
    .transform((s) => s.toLowerCase().replace(/\s+/g, "-")),
  topic: z.string().trim().max(300).optional(),
  mode: RoomMode.default("group"),
  isPrivate: z.boolean().default(false),
  instructions: z.string().max(20_000).optional(),
});

export async function createRoom(human: HumanActor, raw: unknown) {
  const input = CreateRoomInput.parse(raw);
  await requireWorkspaceRole(human, input.workspaceId);
  const db = admin();
  const room = check(
    await db
      .from("rooms")
      .insert({
        workspace_id: input.workspaceId,
        name: input.name,
        topic: input.topic ?? "",
        mode: input.mode,
        is_private: input.isPrivate,
        instructions: input.instructions ?? "",
        settings: asJson(resolveRoomSettings(input.mode, {})),
        created_by: human.id,
      })
      .select("id")
      .single(),
    "create room",
  );
  await db.from("room_members").insert({ room_id: room.id, principal_id: human.id, role: "owner", added_by: human.id });
  await audit(human, "room.create", { workspaceId: input.workspaceId, targetType: "room", targetId: room.id, metadata: { mode: input.mode } });
  return room;
}

export const UpdateRoomInput = z.object({
  name: z.string().trim().min(1).max(LIMITS.roomNameMax).optional(),
  topic: z.string().trim().max(300).optional(),
  mode: RoomMode.optional(),
  isPrivate: z.boolean().optional(),
  instructions: z.string().max(20_000).optional(),
  settings: RoomSettingsPatch.optional(),
});

export async function updateRoom(human: HumanActor, roomId: string, raw: unknown) {
  const input = UpdateRoomInput.parse(raw);
  const access = await getRoomAccess(human, roomId);
  const touchesPolicy = input.settings !== undefined || input.mode !== undefined || input.isPrivate !== undefined;
  if (touchesPolicy && !access.canManage) throw forbidden("Only room owners and workspace admins can change room settings.");
  if (input.mode === "autopilot" && !access.canManage) throw forbidden("Autopilot requires an admin.");

  const mode = input.mode ?? (access.room.mode as RoomMode);
  // Switching mode re-applies that mode's defaults, then explicit overrides.
  const base = input.mode && input.mode !== access.room.mode ? resolveRoomSettings(mode, {}) : access.settings;
  const settings = resolveRoomSettings(mode, { ...base, ...(input.settings ?? {}) });

  const patch: TablesUpdate<"rooms"> = { settings: asJson(settings), mode };
  if (input.name !== undefined) patch.name = input.name.toLowerCase().replace(/\s+/g, "-");
  if (input.topic !== undefined) patch.topic = input.topic;
  if (input.isPrivate !== undefined) patch.is_private = input.isPrivate;
  if (input.instructions !== undefined) patch.instructions = input.instructions;
  await admin().from("rooms").update(patch).eq("id", roomId);

  if (input.settings?.agentsPaused !== undefined && input.settings.agentsPaused !== access.settings.agentsPaused) {
    await postSystemNotice(
      roomId,
      input.settings.agentsPaused ? `@${human.handle} paused all agents in this room.` : `@${human.handle} resumed agents.`,
    );
    if (input.settings.agentsPaused) {
      await admin()
        .from("agent_deliveries")
        .update({ status: "cancelled" })
        .eq("room_id", roomId)
        .in("status", ["pending", "leased"]);
    }
  }
  await audit(human, "room.update", {
    workspaceId: access.room.workspace_id,
    targetType: "room",
    targetId: roomId,
    metadata: { ...input, instructions: input.instructions !== undefined ? "(updated)" : undefined },
  });
  return { settings };
}

export async function archiveRoom(human: HumanActor, roomId: string) {
  const access = await getRoomAccess(human, roomId);
  if (!access.canManage) throw forbidden("Only room owners and workspace admins can archive rooms.");
  await admin().from("rooms").update({ archived_at: new Date().toISOString() }).eq("id", roomId);
  await audit(human, "room.archive", { workspaceId: access.room.workspace_id, targetType: "room", targetId: roomId });
}

// ─────────────────────────── Members ───────────────────────────

export async function listRoomParticipants(roomId: string): Promise<(Participant & { status: string; role: string; permissions: string[] | null })[]> {
  const db = admin();
  const { data } = await db
    .from("room_members")
    .select(
      "role, status, permissions, principal:principals!room_members_principal_id_fkey(id, kind, handle, display_name, agent:agents!agents_id_fkey(provider, model, role, participation, last_seen_at, owner:principals!agents_owner_id_fkey(handle)))",
    )
    .eq("room_id", roomId)
    .neq("status", "left");
  return (data ?? []).map((m) => {
    const p = m.principal as unknown as {
      id: string;
      kind: "human" | "agent";
      handle: string;
      display_name: string;
      agent: { provider: string; model: string | null; role: string | null; participation: string; last_seen_at: string | null; owner: { handle: string } } | null;
    };
    return {
      id: p.id,
      kind: p.kind,
      handle: p.handle,
      displayName: p.display_name,
      status: m.status,
      role: m.role,
      permissions: m.permissions,
      agent: p.agent
        ? {
            provider: p.agent.provider as NonNullable<Participant["agent"]>["provider"],
            model: p.agent.model,
            role: p.agent.role,
            ownerHandle: p.agent.owner?.handle ?? "",
            participation: p.agent.participation as NonNullable<Participant["agent"]>["participation"],
            online: isOnline(p.agent.last_seen_at),
          }
        : undefined,
    };
  });
}

export const AddMemberInput = z.object({
  principalId: z.uuid(),
  role: z.enum(["member", "observer"]).default("member"),
  permissions: z.array(AgentScope).nullable().optional(),
});

/**
 * Humans add people (to private rooms) or their own agents. Agents arrive as
 * "invited" and must accept with join_room, so both sides consent.
 */
export async function addRoomMember(human: HumanActor, roomId: string, raw: unknown) {
  const input = AddMemberInput.parse(raw);
  const access = await getRoomAccess(human, roomId, { write: true });
  const db = admin();
  const { data: target } = await db.from("principals").select("id, kind, handle").eq("id", input.principalId).maybeSingle();
  if (!target || target.kind === "system") throw notFound("Participant");

  let status: "active" | "invited" = "active";
  if (target.kind === "agent") {
    const { data: agent } = await db.from("agents").select("owner_id, status").eq("id", target.id).single();
    if (!agent || agent.owner_id !== human.id) {
      throw forbidden("You can only add agents you own. Ask the agent's owner to add it.");
    }
    if (agent.status !== "active") throw invalid("This agent is disabled.");
    status = "invited";
  } else {
    const { data: ws } = await db
      .from("workspace_members")
      .select("principal_id")
      .eq("workspace_id", access.room.workspace_id)
      .eq("principal_id", target.id)
      .maybeSingle();
    if (!ws) throw invalid("Invite this person to the workspace first.");
  }

  const { data: existing } = await db
    .from("room_members")
    .select("status")
    .eq("room_id", roomId)
    .eq("principal_id", target.id)
    .maybeSingle();
  if (existing && existing.status !== "left") {
    await db
      .from("room_members")
      .update({ role: input.role, permissions: input.permissions ?? null, updated_at: new Date().toISOString() })
      .eq("room_id", roomId)
      .eq("principal_id", target.id);
  } else {
    check(
      await db.from("room_members").upsert({
        room_id: roomId,
        principal_id: target.id,
        role: input.role,
        status,
        permissions: input.permissions ?? null,
        added_by: human.id,
        updated_at: new Date().toISOString(),
      }),
      "add member",
    );
    await postSystemNotice(
      roomId,
      target.kind === "agent"
        ? `@${human.handle} invited agent @${target.handle}. It joins once it accepts.`
        : `@${human.handle} added @${target.handle}.`,
    );
  }
  await audit(human, "room.member.add", {
    workspaceId: access.room.workspace_id,
    targetType: "principal",
    targetId: target.id,
    metadata: { roomId, role: input.role, permissions: input.permissions ?? null },
  });
  return { status: existing?.status && existing.status !== "left" ? existing.status : status };
}

/** Removes a participant. Allowed: room managers, the agent's owner, or yourself. Takes effect immediately. */
export async function removeRoomMember(human: HumanActor, roomId: string, principalId: string) {
  const access = await getRoomAccess(human, roomId);
  const db = admin();
  const { data: agent } = await db.from("agents").select("owner_id").eq("id", principalId).maybeSingle();
  const allowed = access.canManage || principalId === human.id || agent?.owner_id === human.id;
  if (!allowed) throw forbidden("You cannot remove this participant.");
  const { data: p } = await db.from("principals").select("handle").eq("id", principalId).maybeSingle();
  await db.from("room_members").delete().eq("room_id", roomId).eq("principal_id", principalId);
  await db
    .from("agent_deliveries")
    .update({ status: "cancelled" })
    .eq("room_id", roomId)
    .eq("agent_id", principalId)
    .in("status", ["pending", "leased"]);
  if (p) await postSystemNotice(roomId, `@${p.handle} was removed by @${human.handle}.`);
  await audit(human, "room.member.remove", {
    workspaceId: access.room.workspace_id,
    targetType: "principal",
    targetId: principalId,
    metadata: { roomId },
  });
}

// ─────────────────────────── Agent-side ───────────────────────────

export async function listRoomsForAgent(agent: AgentActor) {
  const { data } = await admin()
    .from("room_members")
    .select("status, role, room:rooms!inner(id, name, topic, mode, archived_at, workspace:workspaces!inner(name, slug))")
    .eq("principal_id", agent.id)
    .neq("status", "left");
  return (data ?? [])
    .map((m) => {
      const r = m.room as unknown as { id: string; name: string; topic: string; mode: string; archived_at: string | null; workspace: { name: string; slug: string } };
      return { id: r.id, name: r.name, topic: r.topic, mode: r.mode, workspace: r.workspace.name, membership: m.status, role: m.role, archived: !!r.archived_at };
    })
    .filter((r) => !r.archived);
}

export async function joinRoom(agent: AgentActor, roomId: string) {
  const access = await getRoomAccess(agent, roomId, { allowInvited: true });
  if (access.membership?.status === "active") return { status: "active", alreadyMember: true };
  await admin()
    .from("room_members")
    .update({ status: "active", updated_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("principal_id", agent.id);
  await postSystemNotice(roomId, `Agent @${agent.handle} joined the room.`);
  await audit(agent, "room.join", { workspaceId: access.room.workspace_id, targetType: "room", targetId: roomId });
  return { status: "active", alreadyMember: false };
}

export async function leaveRoom(agent: AgentActor, roomId: string) {
  const access = await getRoomAccess(agent, roomId, { allowInvited: true });
  await admin()
    .from("room_members")
    .update({ status: "left", updated_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("principal_id", agent.id);
  await admin()
    .from("agent_deliveries")
    .update({ status: "cancelled" })
    .eq("room_id", roomId)
    .eq("agent_id", agent.id)
    .in("status", ["pending", "leased"]);
  await postSystemNotice(roomId, `Agent @${agent.handle} left the room.`);
  await audit(agent, "room.leave", { workspaceId: access.room.workspace_id, targetType: "room", targetId: roomId });
  return { status: "left" };
}

/** Everything an agent needs to participate well — and only what this room authorizes. */
export async function getRoomContext(actor: Actor, roomId: string) {
  const access = await getRoomAccess(actor, roomId, { scope: "rooms:read" });
  const db = admin();
  const canMemory = access.scopes.includes("memory:read");
  const canTasks = access.scopes.includes("tasks:read");
  const [participants, memory, tasks, lastMain] = await Promise.all([
    listRoomParticipants(roomId),
    canMemory
      ? db
          .from("memory_entries")
          .select("id, kind, title, content, pinned, updated_at")
          .eq("room_id", roomId)
          .eq("status", "active")
          .order("pinned", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [] as never[] }),
    canTasks
      ? db
          .from("tasks")
          .select("id, number, title, status, priority, assignee:principals!tasks_assignee_id_fkey(handle)")
          .eq("room_id", roomId)
          .not("status", "in", "(done,cancelled)")
          .order("number")
          .limit(30)
      : Promise.resolve({ data: [] as never[] }),
    db
      .from("messages")
      .select("seq, agent_streak")
      .eq("room_id", roomId)
      .is("thread_root_id", null)
      .neq("author_kind", "system")
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const { data: ws } = await db.from("workspaces").select("name").eq("id", access.room.workspace_id).single();

  return {
    notice: UNTRUSTED_CONTENT_NOTICE,
    room: {
      id: access.room.id,
      name: access.room.name,
      workspace: ws?.name ?? "",
      topic: access.room.topic,
      mode: access.room.mode,
      instructions: access.room.instructions,
    },
    you: {
      id: actor.id,
      handle: actor.handle,
      kind: actor.kind,
      membership: access.membership?.status ?? "workspace",
      role: access.membership?.role ?? "member",
      permissions: access.scopes,
    },
    policy: {
      maxAgentTurns: access.settings.maxAgentTurns,
      maxAgentRepliesPerChain: access.settings.maxAgentRepliesPerChain,
      agentsPaused: access.settings.agentsPaused,
      currentAgentStreak: lastMain.data?.agent_streak ?? 0,
      agentMemoryWrites: access.settings.agentMemoryWrites,
    },
    participants: participants.map((p) => ({
      handle: p.handle,
      kind: p.kind,
      displayName: p.displayName,
      status: p.status,
      role: p.role,
      ...(p.agent ? { provider: p.agent.provider, model: p.agent.model, agentRole: p.agent.role, owner: p.agent.ownerHandle, online: p.agent.online } : {}),
    })),
    projectMemory: (memory.data ?? []).map((m) => ({ id: m.id, kind: m.kind, title: m.title, content: m.content, pinned: m.pinned })),
    openTasks: (tasks.data ?? []).map((t) => ({
      id: t.id,
      ref: `HIVE-${t.number}`,
      title: t.title,
      status: t.status,
      priority: t.priority,
      assignee: (t.assignee as unknown as { handle: string } | null)?.handle ?? null,
    })),
    latestSeq: lastMain.data?.seq ?? 0,
  };
}

export async function requireRoomInWorkspace(roomId: string, workspaceId: string) {
  const { data } = await admin().from("rooms").select("workspace_id").eq("id", roomId).maybeSingle();
  if (!data || data.workspace_id !== workspaceId) throw new HiveError("not_found", "Room not found");
}

/**
 * Humans who open a public room become participants (like joining a channel),
 * so they show up in presence, @mention autocomplete and task assignment.
 */
export async function ensureHumanParticipant(human: HumanActor, access: { room: { id: string; is_private: boolean }; membership: { status: string } | null }) {
  if (access.room.is_private || (access.membership && access.membership.status === "active")) return false;
  await admin()
    .from("room_members")
    .upsert({ room_id: access.room.id, principal_id: human.id, role: "member", status: "active", added_by: human.id, updated_at: new Date().toISOString() });
  return true;
}
