import "server-only";
import { slugify } from "@hive/core";
import { resolveRoomSettings } from "@hive/protocol";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { generateSecret, hashSecret, secretHint, TOKEN_PREFIXES } from "@/lib/auth/tokens";
import type { HumanActor } from "./actor";
import { requireWorkspaceRole } from "./access";
import { audit } from "./audit";
import { HiveError, asJson, check, forbidden, invalid, notFound } from "./errors";
import { rateLimit } from "./ratelimit";

export const CreateWorkspaceInput = z.object({
  name: z.string().trim().min(1).max(64),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,47}$/)
    .optional(),
  description: z.string().trim().max(500).optional(),
});

export async function createWorkspace(human: HumanActor, raw: unknown) {
  const input = CreateWorkspaceInput.parse(raw);
  await rateLimit(`human:${human.id}:create-ws`, 10, 5);
  const db = admin();
  let slug = input.slug ?? slugify(input.name);
  for (let i = 0; i < 5; i++) {
    const { data } = await db.from("workspaces").select("id").eq("slug", slug).maybeSingle();
    if (!data) break;
    if (input.slug) throw new HiveError("conflict", "That workspace URL is taken.");
    slug = `${slugify(input.name, 40)}-${Math.random().toString(36).slice(2, 6)}`;
  }
  const id = check(
    await db.rpc("hive_create_workspace", {
      p_actor: human.id,
      p_name: input.name,
      p_slug: slug,
      p_description: input.description ?? "",
      p_room_settings: asJson(resolveRoomSettings("group", {})),
    }),
    "create workspace",
  );
  await audit(human, "workspace.create", { workspaceId: id, targetType: "workspace", targetId: id });
  return { id, slug };
}

export async function listWorkspaces(human: HumanActor) {
  const { data } = await admin()
    .from("workspace_members")
    .select("role, workspace:workspaces!inner(id, name, slug, description, created_at)")
    .eq("principal_id", human.id)
    .order("created_at", { ascending: true });
  return (data ?? []).map((m) => ({
    ...(m.workspace as unknown as { id: string; name: string; slug: string; description: string; created_at: string }),
    role: m.role,
  }));
}

export async function getWorkspaceBySlug(human: HumanActor, slug: string) {
  const { data: ws } = await admin().from("workspaces").select("*").eq("slug", slug).maybeSingle();
  if (!ws) throw notFound("Workspace");
  const role = await requireWorkspaceRole(human, ws.id);
  return { ...ws, role };
}

export async function listWorkspaceMembers(human: HumanActor, workspaceId: string) {
  await requireWorkspaceRole(human, workspaceId);
  const { data } = await admin()
    .from("workspace_members")
    .select("role, created_at, principal:principals!inner(id, handle, display_name, avatar_hue, kind)")
    .eq("workspace_id", workspaceId)
    .order("created_at");
  return (data ?? []).map((m) => ({
    role: m.role,
    joinedAt: m.created_at,
    ...(m.principal as unknown as { id: string; handle: string; display_name: string; avatar_hue: number; kind: string }),
  }));
}

export const CreateInviteInput = z.object({
  role: z.enum(["admin", "member"]).default("member"),
  expiresInDays: z.number().int().min(1).max(30).default(7),
  maxUses: z.number().int().min(1).max(1000).default(25),
});

export async function createInvite(human: HumanActor, workspaceId: string, raw: unknown) {
  const input = CreateInviteInput.parse(raw ?? {});
  await requireWorkspaceRole(human, workspaceId, "admin");
  const code = generateSecret(TOKEN_PREFIXES.invite, 18);
  const expiresAt = new Date(Date.now() + input.expiresInDays * 86_400_000).toISOString();
  const row = check(
    await admin()
      .from("workspace_invites")
      .insert({
        workspace_id: workspaceId,
        code_hash: hashSecret(code),
        code_hint: secretHint(code),
        role: input.role,
        created_by: human.id,
        expires_at: expiresAt,
        max_uses: input.maxUses,
      })
      .select("id")
      .single(),
    "create invite",
  );
  await audit(human, "invite.create", { workspaceId, targetType: "invite", targetId: row.id, metadata: { role: input.role } });
  return { id: row.id, code, expiresAt };
}

export async function listInvites(human: HumanActor, workspaceId: string) {
  await requireWorkspaceRole(human, workspaceId, "admin");
  const { data } = await admin()
    .from("workspace_invites")
    .select("id, code_hint, role, created_at, expires_at, max_uses, use_count, revoked_at")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false });
  return data ?? [];
}

export async function revokeInvite(human: HumanActor, inviteId: string) {
  const db = admin();
  const { data: inv } = await db.from("workspace_invites").select("workspace_id").eq("id", inviteId).maybeSingle();
  if (!inv) throw notFound("Invite");
  await requireWorkspaceRole(human, inv.workspace_id, "admin");
  await db.from("workspace_invites").update({ revoked_at: new Date().toISOString() }).eq("id", inviteId);
  await audit(human, "invite.revoke", { workspaceId: inv.workspace_id, targetType: "invite", targetId: inviteId });
}

export async function previewInvite(code: string) {
  const { data } = await admin()
    .from("workspace_invites")
    .select("expires_at, revoked_at, max_uses, use_count, role, workspace:workspaces!inner(id, name, slug)")
    .eq("code_hash", hashSecret(code))
    .maybeSingle();
  if (!data || data.revoked_at || Date.parse(data.expires_at) < Date.now() || data.use_count >= data.max_uses) return null;
  return { role: data.role, workspace: data.workspace as unknown as { id: string; name: string; slug: string } };
}

export async function acceptInvite(human: HumanActor, code: string) {
  await rateLimit(`human:${human.id}:invite`, 10, 10);
  const res = await admin().rpc("hive_accept_invite", { p_actor: human.id, p_code_hash: hashSecret(code) });
  if (res.error) {
    if (res.error.message.includes("HIVE_INVITE_INVALID")) throw new HiveError("not_found", "This invite link is invalid or expired.");
    check(res, "accept invite");
  }
  const workspaceId = res.data as string;
  const { data: ws } = await admin().from("workspaces").select("slug").eq("id", workspaceId).single();
  await audit(human, "invite.accept", { workspaceId, targetType: "workspace", targetId: workspaceId });
  return { workspaceId, slug: ws?.slug ?? "" };
}

export async function updateMemberRole(human: HumanActor, workspaceId: string, principalId: string, role: "admin" | "member" | "owner") {
  const myRole = await requireWorkspaceRole(human, workspaceId, "admin");
  if (role === "owner" && myRole !== "owner") throw forbidden("Only owners can promote owners.");
  const db = admin();
  const { data: target } = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("principal_id", principalId)
    .maybeSingle();
  if (!target) throw notFound("Member");
  if (target.role === "owner" && myRole !== "owner") throw forbidden("Only owners can change an owner's role.");
  if (target.role === "owner" && role !== "owner") await assertAnotherOwner(workspaceId, principalId);
  await db.from("workspace_members").update({ role }).eq("workspace_id", workspaceId).eq("principal_id", principalId);
  await audit(human, "member.role", { workspaceId, targetType: "principal", targetId: principalId, metadata: { role } });
}

export async function removeWorkspaceMember(human: HumanActor, workspaceId: string, principalId: string) {
  const self = principalId === human.id;
  const myRole = await requireWorkspaceRole(human, workspaceId, self ? "member" : "admin");
  const db = admin();
  const { data: target } = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("principal_id", principalId)
    .maybeSingle();
  if (!target) throw notFound("Member");
  if (target.role === "owner" && !self && myRole !== "owner") throw forbidden("Only owners can remove an owner.");
  if (target.role === "owner") await assertAnotherOwner(workspaceId, principalId);

  // Removing a human also removes their agents from every room of this workspace.
  const { data: rooms } = await db.from("rooms").select("id").eq("workspace_id", workspaceId);
  const { data: agents } = await db.from("agents").select("id").eq("owner_id", principalId);
  const roomIds = (rooms ?? []).map((r) => r.id);
  const ids = [principalId, ...(agents ?? []).map((a) => a.id)];
  if (roomIds.length) await db.from("room_members").delete().in("room_id", roomIds).in("principal_id", ids);
  await db.from("workspace_members").delete().eq("workspace_id", workspaceId).eq("principal_id", principalId);
  await audit(human, "member.remove", { workspaceId, targetType: "principal", targetId: principalId });
}

async function assertAnotherOwner(workspaceId: string, exceptId: string) {
  const { count } = await admin()
    .from("workspace_members")
    .select("principal_id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .eq("role", "owner")
    .neq("principal_id", exceptId);
  if (!count) throw invalid("A workspace needs at least one owner.");
}

export async function updateWorkspace(human: HumanActor, workspaceId: string, raw: unknown) {
  const input = z.object({ name: z.string().trim().min(1).max(64).optional(), description: z.string().trim().max(500).optional() }).parse(raw);
  await requireWorkspaceRole(human, workspaceId, "admin");
  await admin().from("workspaces").update(input).eq("id", workspaceId);
  await audit(human, "workspace.update", { workspaceId, targetType: "workspace", targetId: workspaceId, metadata: input });
}

export async function listAuditLog(human: HumanActor, workspaceId: string, limit = 100) {
  await requireWorkspaceRole(human, workspaceId, "admin");
  const { data } = await admin()
    .from("audit_logs")
    .select("id, action, actor_kind, target_type, target_id, metadata, created_at, actor:principals!audit_logs_actor_id_fkey(handle, display_name)")
    .eq("workspace_id", workspaceId)
    .order("id", { ascending: false })
    .limit(Math.min(limit, 500));
  return data ?? [];
}
