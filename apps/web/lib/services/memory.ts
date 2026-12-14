import "server-only";
import { LIMITS, MemoryKind } from "@hive/protocol";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertHuman, type Actor, type HumanActor } from "./actor";
import { getRoomAccess } from "./access";
import { audit } from "./audit";
import { check, forbidden, invalid, notFound } from "./errors";
import { postSystemNotice } from "./messages";

const SELECT =
  "id, room_id, kind, title, content, status, pinned, supersedes_id, created_at, updated_at, author:principals!memory_entries_created_by_fkey(handle, kind), decider:principals!memory_entries_decided_by_fkey(handle)";

export async function listMemory(actor: Actor, roomId: string, includeProposed = false) {
  await getRoomAccess(actor, roomId, { scope: "memory:read" });
  let q = admin().from("memory_entries").select(SELECT).eq("room_id", roomId);
  q = includeProposed ? q.in("status", ["active", "proposed"]) : q.eq("status", "active");
  const { data } = await q.order("pinned", { ascending: false }).order("updated_at", { ascending: false }).limit(200);
  return data ?? [];
}

export const UpsertMemoryInput = z.object({
  kind: MemoryKind,
  title: z.string().trim().min(1).max(LIMITS.memoryTitleMax),
  content: z.string().trim().min(1).max(LIMITS.memoryContentMax),
  entryId: z.uuid().optional(),
  pinned: z.boolean().optional(),
});

/**
 * Humans write project memory directly. Agents propose entries that a human
 * must approve, unless the room explicitly allows direct agent writes — this
 * stops one agent from planting persistent instructions for every other agent.
 */
export async function upsertMemory(actor: Actor, roomId: string, raw: unknown) {
  const input = UpsertMemoryInput.parse(raw);
  const access = await getRoomAccess(actor, roomId, { write: true, scope: "memory:write" });
  const db = admin();
  if (input.entryId) {
    const { data: prev } = await db.from("memory_entries").select("room_id, status").eq("id", input.entryId).maybeSingle();
    if (!prev || prev.room_id !== roomId) throw notFound("Memory entry");
  }
  const direct = actor.kind === "human" || access.settings.agentMemoryWrites === "direct";
  // Instructions from agents always need approval: they steer every participant.
  const status = direct && !(actor.kind === "agent" && input.kind === "instruction") ? "active" : "proposed";

  const row = check(
    await db
      .from("memory_entries")
      .insert({
        room_id: roomId,
        kind: input.kind,
        title: input.title,
        content: input.content,
        status,
        pinned: actor.kind === "human" ? (input.pinned ?? false) : false,
        supersedes_id: input.entryId ?? null,
        created_by: actor.id,
        decided_by: status === "active" && actor.kind === "human" ? actor.id : null,
      })
      .select("id, status")
      .single(),
    "save memory",
  );
  if (status === "active" && input.entryId) {
    await db.from("memory_entries").update({ status: "archived", updated_at: new Date().toISOString() }).eq("id", input.entryId);
  }
  if (status === "proposed") {
    await postSystemNotice(roomId, `@${actor.handle} proposed a ${input.kind} for project memory: “${input.title}”. A human can approve it in the Memory panel.`, {
      notice: "memory_proposal",
      entryId: row.id,
    });
  }
  await audit(actor, "memory.write", { workspaceId: access.room.workspace_id, targetType: "memory", targetId: row.id, metadata: { status, kind: input.kind } });
  return row;
}

export async function decideMemory(human: HumanActor, entryId: string, decision: "approve" | "reject" | "archive" | "pin" | "unpin") {
  assertHuman(human);
  const db = admin();
  const { data: entry } = await db.from("memory_entries").select("id, room_id, status, supersedes_id, title").eq("id", entryId).maybeSingle();
  if (!entry) throw notFound("Memory entry");
  const access = await getRoomAccess(human, entry.room_id, { write: true });
  if (access.membership?.role === "observer") throw forbidden("Observers cannot change memory.");
  const now = new Date().toISOString();
  if (decision === "approve" || decision === "reject") {
    if (entry.status !== "proposed") throw invalid("Only proposed entries can be approved or rejected.");
    await db
      .from("memory_entries")
      .update({ status: decision === "approve" ? "active" : "rejected", decided_by: human.id, updated_at: now })
      .eq("id", entryId);
    if (decision === "approve" && entry.supersedes_id) {
      await db.from("memory_entries").update({ status: "archived", updated_at: now }).eq("id", entry.supersedes_id);
    }
  } else if (decision === "archive") {
    await db.from("memory_entries").update({ status: "archived", updated_at: now }).eq("id", entryId);
  } else {
    await db.from("memory_entries").update({ pinned: decision === "pin", updated_at: now }).eq("id", entryId);
  }
  await audit(human, `memory.${decision}`, { workspaceId: access.room.workspace_id, targetType: "memory", targetId: entryId });
}
