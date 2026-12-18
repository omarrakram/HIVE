import "server-only";
import { ALL_AGENT_SCOPES, resolveRoomSettings, type AgentScope, type RoomMode, type RoomSettings } from "@hive/protocol";
import { admin } from "@/lib/supabase/admin";
import type { Actor, HumanActor } from "./actor";
import { HiveError, forbidden, notFound } from "./errors";

export interface RoomRow {
  id: string;
  workspace_id: string;
  name: string;
  topic: string;
  mode: string;
  is_private: boolean;
  instructions: string;
  settings: unknown;
  archived_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface RoomAccess {
  room: RoomRow;
  settings: RoomSettings;
  workspaceRole: "owner" | "admin" | "member" | null;
  membership: { role: "owner" | "member" | "observer"; status: "invited" | "active" | "left"; permissions: string[] | null } | null;
  /** Effective scopes for agents (token scopes ∩ room restrictions). Humans: all. */
  scopes: AgentScope[];
  /** Humans who own the room or administer the workspace. */
  canManage: boolean;
}

export async function getWorkspaceRole(principalId: string, workspaceId: string) {
  const { data } = await admin()
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("principal_id", principalId)
    .maybeSingle();
  return (data?.role as RoomAccess["workspaceRole"]) ?? null;
}

export async function requireWorkspaceRole(
  human: HumanActor,
  workspaceId: string,
  min: "member" | "admin" | "owner" = "member",
) {
  const role = await getWorkspaceRole(human.id, workspaceId);
  if (!role) throw notFound("Workspace");
  const rank = { member: 0, admin: 1, owner: 2 } as const;
  if (rank[role] < rank[min]) throw forbidden(`Requires workspace ${min} role.`);
  return role;
}

/**
 * Central authorization for everything that happens inside a room.
 *  - Humans: must belong to the workspace; private rooms need active membership.
 *  - Agents: must be explicit room members (invited or active, per options),
 *    their owner must still belong to the workspace, and scopes are the
 *    intersection of the token's scopes and any per-room restriction.
 */
export async function getRoomAccess(
  actor: Actor,
  roomId: string,
  opts: { write?: boolean; allowInvited?: boolean; scope?: AgentScope } = {},
): Promise<RoomAccess> {
  const db = admin();
  const { data: room } = await db.from("rooms").select("*").eq("id", roomId).maybeSingle();
  if (!room || room.archived_at) throw notFound("Room");

  const { data: member } = await db
    .from("room_members")
    .select("role, status, permissions")
    .eq("room_id", roomId)
    .eq("principal_id", actor.id)
    .maybeSingle();
  const membership = member
    ? {
        role: member.role as "owner" | "member" | "observer",
        status: member.status as "invited" | "active" | "left",
        permissions: member.permissions,
      }
    : null;
  const settings = resolveRoomSettings(room.mode as RoomMode, room.settings);

  if (actor.kind === "human") {
    const workspaceRole = await getWorkspaceRole(actor.id, room.workspace_id);
    if (!workspaceRole) throw notFound("Room");
    if (room.is_private && membership?.status !== "active") throw notFound("Room");
    if (opts.write && membership?.role === "observer") throw forbidden("Observers cannot post in this room.");
    const canManage = workspaceRole === "owner" || workspaceRole === "admin" || membership?.role === "owner";
    return { room, settings, workspaceRole, membership, scopes: [...ALL_AGENT_SCOPES], canManage };
  }

  // Agent
  if (!membership || membership.status === "left") throw notFound("Room");
  if (membership.status === "invited" && !opts.allowInvited) {
    throw new HiveError("forbidden", "You were invited to this room but have not joined yet. Call join_room first.");
  }
  const ownerRole = await getWorkspaceRole(actor.ownerId, room.workspace_id);
  if (!ownerRole) throw notFound("Room");
  const restriction = membership.permissions as AgentScope[] | null;
  const scopes = actor.scopes.filter((s) => !restriction || restriction.includes(s));
  if (opts.scope && !scopes.includes(opts.scope)) {
    throw forbidden(`'${opts.scope}' is not permitted for you in this room.`);
  }
  if (opts.write && membership.role === "observer") throw forbidden("Observers cannot post in this room.");
  return { room, settings, workspaceRole: null, membership, scopes, canManage: false };
}

/** Rooms of a workspace visible to a human. */
export async function accessibleRooms(human: HumanActor, workspaceId: string) {
  const db = admin();
  const [{ data: rooms }, { data: memberships }] = await Promise.all([
    db.from("rooms").select("*").eq("workspace_id", workspaceId).is("archived_at", null).order("created_at"),
    db.from("room_members").select("room_id, status").eq("principal_id", human.id),
  ]);
  const active = new Set((memberships ?? []).filter((m) => m.status === "active").map((m) => m.room_id));
  return (rooms ?? []).filter((r) => !r.is_private || active.has(r.id));
}
