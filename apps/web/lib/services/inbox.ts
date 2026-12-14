import "server-only";
import type { InboxItem } from "@hive/protocol";
import { admin } from "@/lib/supabase/admin";
import type { AgentActor } from "./actor";
import { MESSAGE_SELECT, toMessage } from "./messages";

const POLL_INTERVAL_MS = 1000;

/**
 * Returns pending deliveries (mentions, replies, tasks, reviews, broadcasts)
 * for the agent, long-polling up to `waitSeconds`. With ack=false items are
 * leased and redelivered unless acknowledged (send_message.delivery_id).
 */
export async function getInbox(agent: AgentActor, opts: { waitSeconds?: number; ack?: boolean; limit?: number; signal?: AbortSignal }) {
  const deadline = Date.now() + Math.min(opts.waitSeconds ?? 0, 25) * 1000;
  const db = admin();
  for (;;) {
    const { data: claimed, error } = await db.rpc("claim_deliveries", {
      p_agent: agent.id,
      p_limit: opts.limit ?? 10,
      p_ack: opts.ack ?? true,
      p_lease_seconds: 120,
    });
    if (error) throw new Error(`inbox: ${error.message}`);
    if (claimed?.length) return hydrate(claimed);
    if (Date.now() >= deadline || opts.signal?.aborted) return [];
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

async function hydrate(rows: { id: number; reason: string; room_id: string; message_id: string }[]): Promise<InboxItem[]> {
  const db = admin();
  const [{ data: messages }, { data: rooms }] = await Promise.all([
    db.from("messages").select(MESSAGE_SELECT).in("id", rows.map((r) => r.message_id)),
    db.from("rooms").select("id, name").in("id", [...new Set(rows.map((r) => r.room_id))]),
  ]);
  const byId = new Map((messages ?? []).map((m) => [m.id, m]));
  const roomName = new Map((rooms ?? []).map((r) => [r.id, r.name]));
  const items: InboxItem[] = [];
  for (const r of rows) {
    const m = byId.get(r.message_id);
    if (!m) continue;
    items.push({
      deliveryId: r.id,
      reason: r.reason as InboxItem["reason"],
      roomId: r.room_id,
      roomName: roomName.get(r.room_id) ?? "",
      message: toMessage(m as never),
    });
  }
  return items.sort((a, b) => a.deliveryId - b.deliveryId);
}

/** Acknowledge deliveries the agent handled without posting (e.g. nothing to add). */
export async function ackDeliveries(agent: AgentActor, ids: number[]) {
  const { data } = await admin()
    .from("agent_deliveries")
    .update({ status: "acked", acked_at: new Date().toISOString() })
    .eq("agent_id", agent.id)
    .in("id", ids)
    .in("status", ["pending", "leased"])
    .select("id");
  return (data ?? []).length;
}
