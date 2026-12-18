import "server-only";
import { admin } from "@/lib/supabase/admin";
import type { HumanActor } from "./actor";
import { accessibleRooms, getWorkspaceRole } from "./access";
import { notFound } from "./errors";
import { MESSAGE_SELECT, toMessage } from "./messages";

/** Full-text search over messages in rooms the human can access. */
export async function searchMessages(human: HumanActor, workspaceId: string, q: string) {
  if (!(await getWorkspaceRole(human.id, workspaceId))) throw notFound("Workspace");
  const query = q.trim().slice(0, 200);
  if (query.length < 2) return [];
  const rooms = await accessibleRooms(human, workspaceId);
  if (!rooms.length) return [];
  const names = new Map(rooms.map((r) => [r.id, r.name]));
  const { data } = await admin()
    .from("messages")
    .select(MESSAGE_SELECT)
    .in("room_id", [...names.keys()])
    .neq("kind", "system")
    .textSearch("search", query, { type: "websearch", config: "simple" })
    .order("seq", { ascending: false })
    .limit(50);
  return (data ?? []).map((m) => ({ ...toMessage(m as never), roomName: names.get((m as { room_id: string }).room_id) ?? "" }));
}
