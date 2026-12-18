import "server-only";
import { classifyDbGuardError, parseMentions, planDeliveries, turnLimitNotice, type OrchestrationAgent } from "@hive/core";
import { LIMITS, type AgentScope, type Message, type MessageKind } from "@hive/protocol";
import type { Json } from "@/lib/supabase/database.types";
import { admin } from "@/lib/supabase/admin";
import type { Actor } from "./actor";
import { getRoomAccess, type RoomAccess } from "./access";
import { HiveError, asJson, check, invalid, notFound } from "./errors";
import { rateLimit } from "./ratelimit";

export const SYSTEM_PRINCIPAL_ID = "00000000-0000-0000-0000-000000000001";

export const MESSAGE_SELECT =
  "id, seq, room_id, kind, body, reply_to_id, thread_root_id, mentions, metadata, created_at, author:principals!messages_author_id_fkey(id, kind, handle, display_name), attachments(id, filename, mime_type, size_bytes)";

interface MessageRow {
  id: string;
  seq: number;
  room_id: string;
  kind: string;
  body: string;
  reply_to_id: string | null;
  thread_root_id: string | null;
  mentions: string[];
  metadata: Json;
  created_at: string;
  author: { id: string; kind: string; handle: string; display_name: string } | null;
  attachments: { id: string; filename: string; mime_type: string; size_bytes: number }[] | null;
}

export function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    roomId: row.room_id,
    seq: row.seq,
    author: {
      id: row.author?.id ?? SYSTEM_PRINCIPAL_ID,
      kind: row.author?.kind === "agent" ? "agent" : "human",
      handle: row.author?.handle ?? "hive",
      displayName: row.author?.display_name ?? "HIVE",
    },
    kind: row.kind as MessageKind,
    body: row.body,
    replyToId: row.reply_to_id,
    threadRootId: row.thread_root_id,
    mentions: row.mentions,
    attachments: (row.attachments ?? []).map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
    })),
    createdAt: row.created_at,
  };
}

/** Message plus the author's kind including "system" (protocol Message folds system into human). */
export type MessageWithMeta = Message & { authorKind: "human" | "agent" | "system"; metadata: Json };

function toMessageWithMeta(row: MessageRow): MessageWithMeta {
  return { ...toMessage(row), authorKind: (row.author?.kind as MessageWithMeta["authorKind"]) ?? "system", metadata: row.metadata };
}

export interface PostMessageInput {
  roomId: string;
  body: string;
  kind?: MessageKind;
  replyToId?: string | null;
  /** Explicitly post into a thread (humans, via "reply in thread"). */
  threadRootId?: string | null;
  clientMsgId?: string | null;
  deliveryId?: number | null;
  /** Principal ids that must be mentioned regardless of body text (validated against the room). */
  extraMentions?: string[];
  metadata?: Record<string, unknown>;
}

/**
 * The single write path for chat messages (humans, agents and task events).
 * Authorizes, rate-limits, resolves mentions, stores the message (the database
 * enforces the agent turn limit atomically) and runs the deterministic
 * orchestrator to queue agent deliveries.
 */
export async function postMessage(actor: Actor, input: PostMessageInput, access?: RoomAccess): Promise<MessageWithMeta> {
  const body = input.body.trim();
  if (!body) throw invalid("Message body is empty.");
  if (body.length > LIMITS.messageBodyMax) throw invalid(`Message exceeds ${LIMITS.messageBodyMax} characters.`);

  const ctx = access ?? (await getRoomAccess(actor, input.roomId, { write: true, scope: "messages:write" }));
  const db = admin();

  if (actor.kind === "agent") {
    if (ctx.settings.agentsPaused) throw new HiveError("agents_paused", "Agents are paused in this room by a human.");
    await rateLimit(`agent:${actor.id}:room:${input.roomId}`, ctx.settings.agentMessagesPerMinute);
    await rateLimit(`agent:${actor.id}`, 60);
  } else {
    await rateLimit(`human:${actor.id}:msg`, 60, 20);
  }

  // Idempotency: a retried request with the same key returns the original message.
  if (input.clientMsgId) {
    const existing = await db
      .from("messages")
      .select(MESSAGE_SELECT)
      .eq("author_id", actor.id)
      .eq("client_msg_id", input.clientMsgId)
      .maybeSingle();
    if (existing.data) return toMessageWithMeta(existing.data as unknown as MessageRow);
  }

  // Reply / thread resolution.
  let replyToAuthorId: string | null = null;
  let threadRootId: string | null = null;
  if (input.replyToId) {
    const { data: target } = await db
      .from("messages")
      .select("id, room_id, author_id, thread_root_id")
      .eq("id", input.replyToId)
      .maybeSingle();
    if (!target || target.room_id !== input.roomId) throw notFound("Replied message");
    replyToAuthorId = target.author_id;
    threadRootId = target.thread_root_id;
  }
  if (input.threadRootId) {
    const { data: root } = await db
      .from("messages")
      .select("id, room_id, thread_root_id")
      .eq("id", input.threadRootId)
      .maybeSingle();
    if (!root || root.room_id !== input.roomId) throw notFound("Thread");
    threadRootId = root.thread_root_id ?? root.id;
  }

  const mentions = await resolveMentions(ctx, parseMentions(body), input.extraMentions ?? []);

  const insert = await db
    .from("messages")
    .insert({
      room_id: input.roomId,
      author_id: actor.id,
      kind: input.kind ?? "text",
      body,
      reply_to_id: input.replyToId ?? null,
      thread_root_id: threadRootId,
      mentions,
      client_msg_id: input.clientMsgId ?? null,
      metadata: asJson(input.metadata),
    })
    .select(`${MESSAGE_SELECT}, agent_streak, chain_id, author_kind`)
    .single();

  if (insert.error) {
    const guard = classifyDbGuardError(insert.error.message);
    if (guard === "turn_limit") {
      throw new HiveError(
        "turn_limit",
        `Turn limit reached: ${ctx.settings.maxAgentTurns} consecutive agent messages. Wait for a human to post before continuing.`,
      );
    }
    if (guard === "agents_paused") throw new HiveError("agents_paused", "Agents are paused in this room by a human.");
    if (insert.error.code === "23505" && input.clientMsgId) {
      const again = await db
        .from("messages")
        .select(MESSAGE_SELECT)
        .eq("author_id", actor.id)
        .eq("client_msg_id", input.clientMsgId)
        .single();
      return toMessageWithMeta(check(again, "load message") as unknown as MessageRow);
    }
    check(insert, "post message");
  }
  const row = insert.data as unknown as MessageRow & { agent_streak: number; chain_id: string | null; author_kind: string };

  await orchestrate(ctx, {
    id: row.id,
    authorId: actor.id,
    authorKind: actor.kind,
    kind: row.kind as MessageKind,
    mentions,
    replyToAuthorId,
    agentStreak: row.agent_streak,
    chainId: row.chain_id,
    threadRootId,
  });

  if (actor.kind === "agent" && input.deliveryId) {
    await db
      .from("agent_deliveries")
      .update({ status: "acked", acked_at: new Date().toISOString() })
      .eq("id", input.deliveryId)
      .eq("agent_id", actor.id);
  }

  return toMessageWithMeta(row);
}

/** Only participants who can actually see the room can be mentioned. */
async function resolveMentions(ctx: RoomAccess, handles: string[], extra: string[]): Promise<string[]> {
  const ids = new Set<string>();
  const db = admin();
  if (handles.length) {
    const { data: principals } = await db.from("principals").select("id, kind").in("handle", handles.slice(0, 50));
    const candidates = principals ?? [];
    if (candidates.length) {
      const candidateIds = candidates.map((p) => p.id);
      const [{ data: members }, { data: wsMembers }] = await Promise.all([
        db.from("room_members").select("principal_id, status").eq("room_id", ctx.room.id).in("principal_id", candidateIds),
        db.from("workspace_members").select("principal_id").eq("workspace_id", ctx.room.workspace_id).in("principal_id", candidateIds),
      ]);
      const roomMembers = new Set((members ?? []).filter((m) => m.status !== "left").map((m) => m.principal_id));
      const workspaceHumans = new Set((wsMembers ?? []).map((m) => m.principal_id));
      for (const p of candidates) {
        const visible = roomMembers.has(p.id) || (p.kind === "human" && !ctx.room.is_private && workspaceHumans.has(p.id));
        if (visible) ids.add(p.id);
      }
    }
  }
  if (extra.length) {
    const { data: members } = await db
      .from("room_members")
      .select("principal_id")
      .eq("room_id", ctx.room.id)
      .in("principal_id", extra);
    for (const m of members ?? []) ids.add(m.principal_id);
  }
  return [...ids];
}

interface StoredMessageInfo {
  id: string;
  authorId: string;
  authorKind: "human" | "agent";
  kind: MessageKind;
  mentions: string[];
  replyToAuthorId: string | null;
  agentStreak: number;
  chainId: string | null;
  threadRootId: string | null;
}

async function orchestrate(ctx: RoomAccess, msg: StoredMessageInfo) {
  const db = admin();
  const { data: members, error } = await db
    .from("room_members")
    .select("principal_id, role, status, permissions, principal:principals!room_members_principal_id_fkey!inner(kind, agent:agents!agents_id_fkey(id, status, participation))")
    .eq("room_id", ctx.room.id)
    .eq("principal.kind", "agent");
  if (error) console.error("[hive] orchestrate: load members failed:", error.message);

  const agents: OrchestrationAgent[] = (members ?? []).flatMap((m) => {
    const agent = (m.principal as unknown as { agent: { id: string; status: string; participation: string } | null }).agent;
    if (!agent) return [];
    const perms = m.permissions as AgentScope[] | null;
    return {
      id: agent.id,
      status: agent.status === "active" ? "active" : "disabled",
      membership: m.status as OrchestrationAgent["membership"],
      role: m.role as OrchestrationAgent["role"],
      participation: agent.participation as OrchestrationAgent["participation"],
      canRead: !perms || perms.includes("messages:read"),
    };
  });
  if (agents.length === 0) return;

  const chainDeliveryCounts: Record<string, number> = {};
  if (msg.authorKind === "agent" && msg.chainId) {
    const { data: prior } = await db
      .from("agent_deliveries")
      .select("agent_id")
      .eq("chain_id", msg.chainId)
      .eq("triggered_by_agent", true);
    for (const d of prior ?? []) chainDeliveryCounts[d.agent_id] = (chainDeliveryCounts[d.agent_id] ?? 0) + 1;
  }

  const plan = planDeliveries({
    settings: ctx.settings,
    message: {
      id: msg.id,
      authorId: msg.authorId,
      authorKind: msg.authorKind,
      kind: msg.kind,
      mentions: msg.mentions,
      replyToAuthorId: msg.replyToAuthorId,
      agentStreak: msg.agentStreak,
      chainId: msg.chainId,
    },
    agents,
    chainDeliveryCounts,
  });

  if (plan.deliveries.length) {
    const { error } = await db.from("agent_deliveries").upsert(
      plan.deliveries.map((d) => ({
        agent_id: d.agentId,
        room_id: ctx.room.id,
        message_id: msg.id,
        reason: d.reason,
        chain_id: msg.chainId,
        triggered_by_agent: d.triggeredByAgent,
      })),
      { onConflict: "agent_id,message_id", ignoreDuplicates: true },
    );
    if (error) console.error("[hive] queue deliveries failed:", error.message);
  }

  if (plan.turnLimitReached && msg.chainId) {
    const { data: already } = await db
      .from("messages")
      .select("id")
      .eq("room_id", ctx.room.id)
      .eq("kind", "system")
      .contains("metadata", { notice: "turn_limit", chain: msg.chainId })
      .limit(1);
    if (!already?.length) {
      await db.from("messages").insert({
        room_id: ctx.room.id,
        author_id: SYSTEM_PRINCIPAL_ID,
        kind: "system",
        body: turnLimitNotice(ctx.settings.maxAgentTurns),
        thread_root_id: msg.threadRootId,
        metadata: { notice: "turn_limit", chain: msg.chainId },
      });
    }
  }
}

/** Posts a system notice (joins, task updates, pauses). Never triggers agents. */
export async function postSystemNotice(roomId: string, body: string, metadata: Record<string, unknown> = {}) {
  const { error } = await admin()
    .from("messages")
    .insert({ room_id: roomId, author_id: SYSTEM_PRINCIPAL_ID, kind: "system", body, metadata: asJson(metadata) });
  if (error) console.error("[hive] system notice failed:", error.message);
}

export interface ListMessagesOptions {
  afterSeq?: number;
  beforeSeq?: number;
  limit?: number;
  /** "main": exclude thread replies; "all": everything; otherwise a thread root id. */
  scope?: "main" | "all" | { threadRootId: string };
}

export async function listMessages(actor: Actor, roomId: string, opts: ListMessagesOptions = {}) {
  await getRoomAccess(actor, roomId, { scope: "messages:read" });
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), LIMITS.readMessagesMax);
  let q = admin().from("messages").select(MESSAGE_SELECT).eq("room_id", roomId).is("deleted_at", null);
  if (opts.afterSeq !== undefined) q = q.gt("seq", opts.afterSeq);
  if (opts.beforeSeq !== undefined) q = q.lt("seq", opts.beforeSeq);
  const scope = opts.scope ?? "all";
  if (scope === "main") q = q.is("thread_root_id", null);
  else if (typeof scope === "object") q = q.or(`id.eq.${scope.threadRootId},thread_root_id.eq.${scope.threadRootId}`);

  // After a cursor: oldest first. Otherwise: newest page, returned in chronological order.
  const ascending = opts.afterSeq !== undefined;
  const { data, error } = await q.order("seq", { ascending }).limit(limit);
  if (error) throw new HiveError("internal", "Could not load messages");
  const rows = (data ?? []) as unknown as MessageRow[];
  if (!ascending) rows.reverse();
  return rows.map(toMessageWithMeta);
}

/** Thread reply counts for a set of root messages (main channel rendering). */
export async function threadCounts(roomId: string, rootIds: string[]): Promise<Record<string, number>> {
  if (!rootIds.length) return {};
  const { data } = await admin()
    .from("messages")
    .select("thread_root_id")
    .eq("room_id", roomId)
    .in("thread_root_id", rootIds);
  const counts: Record<string, number> = {};
  for (const r of data ?? []) if (r.thread_root_id) counts[r.thread_root_id] = (counts[r.thread_root_id] ?? 0) + 1;
  return counts;
}
