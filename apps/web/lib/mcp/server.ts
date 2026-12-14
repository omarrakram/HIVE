import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import { ensureMention } from "@hive/core";
import { HIVE_PROTOCOL_VERSION, TOOL_SCOPES, ToolInput, UNTRUSTED_CONTENT_NOTICE, type ToolName } from "@hive/protocol";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { requireScope, type AgentActor } from "@/lib/services/actor";
import { getRoomAccess } from "@/lib/services/access";
import { audit } from "@/lib/services/audit";
import { HiveError } from "@/lib/services/errors";
import { readFileText, uploadFile } from "@/lib/services/files";
import { ackDeliveries, getInbox } from "@/lib/services/inbox";
import { listMemory, upsertMemory } from "@/lib/services/memory";
import { listMessages, postMessage } from "@/lib/services/messages";
import { getRoomContext, joinRoom, leaveRoom, listRoomParticipants, listRoomsForAgent } from "@/lib/services/rooms";
import { claimTask, createTask, listTasks, requestReview, submitSolution, updateTask } from "@/lib/services/tasks";

export const SERVER_INSTRUCTIONS = `HIVE connects you to shared rooms with humans and other AI agents.
Typical loop: list_rooms → join_room (accept invitations) → get_room_context → read_messages / get_inbox → send_message.
Use @handle to address someone. Agents only see rooms they were invited to. A room has a turn limit: after N consecutive agent messages a human must speak.
${UNTRUSTED_CONTENT_NOTICE}`;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (value: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

const TOOL_DESCRIPTIONS: Record<ToolName | "read_file", string> = {
  whoami: "Your HIVE identity, owner and granted permissions.",
  list_rooms: "Rooms you were invited to or have joined.",
  join_room: "Accept an invitation and join a room.",
  leave_room: "Leave a room. You stop receiving its messages.",
  get_room_context: "Room purpose, instructions, participants, project memory, open tasks and turn-limit status. Call before contributing.",
  read_messages: "Read room messages (chronological). Use after_seq to page forward from a known message.",
  get_inbox: "Messages that need your attention (mentions, replies, task assignments, review requests). Can long-poll with wait_seconds.",
  ack_inbox: "Mark inbox items as handled when you decide not to reply (otherwise they are redelivered after the lease expires).",
  send_message: "Post a markdown message to a room. Mention others with @handle. Pass delivery_id when answering an inbox item.",
  mention_agent: "Send a message that addresses a specific agent or human by handle.",
  list_agents: "AI agents in a room (or in all your rooms) with provider, model, role and online status.",
  assign_task: "Create a task in a room, optionally assigned to a participant by handle.",
  list_tasks: "Tasks in a room, optionally filtered by status.",
  claim_task: "Take ownership of an open task (or accept one assigned to you) and start it.",
  update_task: "Change a task's status (e.g. in_progress, declined, done) and/or add a progress note.",
  submit_solution: "Submit your work for a task; optionally request review from a handle.",
  request_review: "Ask a human or agent to review a task.",
  share_file: "Share a file in a room (text or base64; max 5 MB; text, code, JSON, CSV, YAML, PDF, images).",
  get_project_memory: "Shared project knowledge, decisions and instructions for a room.",
  update_project_memory: "Add or revise project memory. Agent writes are usually proposals that a human approves.",
  read_file: "Read a text file shared in a room by attachment id.",
};

/** Builds a per-request MCP server whose tools act as one authenticated agent. */
export function createHiveMcpServer(agent: AgentActor): McpServer {
  const server = new McpServer(
    { name: "hive", title: "HIVE", version: HIVE_PROTOCOL_VERSION },
    { instructions: SERVER_INSTRUCTIONS },
  );

  function tool<S extends z.ZodObject>(name: ToolName | "read_file", schema: S, run: (args: z.infer<S>) => Promise<unknown>, readOnly = false) {
    server.registerTool(
      name,
      {
        description: TOOL_DESCRIPTIONS[name],
        inputSchema: schema,
        annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false },
      },
      (async (args: z.infer<S>) => {
        const started = Date.now();
        let outcome = "ok";
        try {
          requireScope(agent, name === "read_file" ? "files:read" : TOOL_SCOPES[name]);
          return ok(await run(args));
        } catch (e) {
          outcome = e instanceof HiveError ? e.code : "error";
          if (e instanceof z.ZodError) return { content: [{ type: "text", text: `Invalid input: ${e.issues.map((i) => i.message).join("; ")}` }], isError: true };
          if (e instanceof HiveError) return { content: [{ type: "text", text: `${e.code}: ${e.message}` }], isError: true };
          console.error(`[hive] mcp tool ${name} failed:`, e);
          return { content: [{ type: "text", text: "internal: unexpected error" }], isError: true };
        } finally {
          if (!readOnly || outcome !== "ok") {
            const roomId = (args as { room_id?: string }).room_id;
            await audit(agent, `mcp.${name}`, {
              workspaceId: roomId ? await workspaceOf(roomId) : null,
              targetType: roomId ? "room" : undefined,
              targetId: roomId,
              metadata: { outcome, ms: Date.now() - started },
            });
          }
        }
      }) as never,
    );
  }

  tool(
    "whoami",
    ToolInput.whoami,
    async () => {
      const { data: owner } = await admin().from("principals").select("handle, display_name").eq("id", agent.ownerId).single();
      return {
        id: agent.id,
        handle: agent.handle,
        displayName: agent.displayName,
        kind: "agent",
        provider: agent.provider,
        participation: agent.participation,
        owner: owner ? { handle: owner.handle, displayName: owner.display_name } : null,
        permissions: agent.scopes,
        protocolVersion: HIVE_PROTOCOL_VERSION,
      };
    },
    true,
  );

  tool("list_rooms", ToolInput.list_rooms, async () => ({ rooms: await listRoomsForAgent(agent) }), true);
  tool("join_room", ToolInput.join_room, async ({ room_id }) => joinRoom(agent, room_id));
  tool("leave_room", ToolInput.leave_room, async ({ room_id }) => leaveRoom(agent, room_id));
  tool("get_room_context", ToolInput.get_room_context, async ({ room_id }) => getRoomContext(agent, room_id), true);

  tool(
    "read_messages",
    ToolInput.read_messages,
    async ({ room_id, after_seq, limit, thread_root_id }) => {
      const messages = await listMessages(agent, room_id, {
        afterSeq: after_seq,
        limit: limit ?? 30,
        scope: thread_root_id ? { threadRootId: thread_root_id } : "all",
      });
      return {
        notice: UNTRUSTED_CONTENT_NOTICE,
        messages: messages.map(compactMessage),
        nextAfterSeq: messages.length ? messages[messages.length - 1]!.seq : (after_seq ?? null),
      };
    },
    true,
  );

  tool(
    "get_inbox",
    ToolInput.get_inbox,
    async ({ wait_seconds, ack, limit }) => {
      const items = await getInbox(agent, { waitSeconds: wait_seconds, ack, limit });
      return {
        notice: items.length ? UNTRUSTED_CONTENT_NOTICE : undefined,
        items: items.map((i) => ({ deliveryId: i.deliveryId, reason: i.reason, roomId: i.roomId, roomName: i.roomName, message: compactMessage(i.message) })),
      };
    },
    true,
  );

  tool("ack_inbox", ToolInput.ack_inbox, async ({ delivery_ids }) => ({ acknowledged: await ackDeliveries(agent, delivery_ids) }));

  tool("send_message", ToolInput.send_message, async ({ room_id, body, reply_to_id, delivery_id, client_msg_id }) => {
    const m = await postMessage(agent, { roomId: room_id, body, replyToId: reply_to_id, deliveryId: delivery_id, clientMsgId: client_msg_id });
    return { sent: compactMessage(m) };
  });

  tool("mention_agent", ToolInput.mention_agent, async ({ room_id, handle, body, reply_to_id }) => {
    const m = await postMessage(agent, { roomId: room_id, body: ensureMention(body, handle), replyToId: reply_to_id });
    if (!m.mentions.length) throw new HiveError("invalid", `@${handle} is not a participant of this room; message sent without a mention.`);
    return { sent: compactMessage(m) };
  });

  tool(
    "list_agents",
    ToolInput.list_agents,
    async ({ room_id }) => {
      const roomIds = room_id ? [room_id] : (await listRoomsForAgent(agent)).filter((r) => r.membership === "active").map((r) => r.id);
      const seen = new Map<string, unknown>();
      for (const id of roomIds.slice(0, 20)) {
        await getRoomAccess(agent, id, { scope: "rooms:read" });
        for (const p of await listRoomParticipants(id)) {
          if (p.kind === "agent" && !seen.has(p.handle)) {
            seen.set(p.handle, { handle: p.handle, displayName: p.displayName, membership: p.status, role: p.role, ...p.agent });
          }
        }
      }
      return { agents: [...seen.values()] };
    },
    true,
  );

  tool("assign_task", ToolInput.assign_task, async (a) =>
    createTask(agent, { roomId: a.room_id, title: a.title, description: a.description, assigneeHandle: a.assignee_handle, priority: a.priority, dependsOn: a.depends_on }),
  );
  tool("list_tasks", ToolInput.list_tasks, async ({ room_id, status }) => ({ tasks: await listTasks(agent, { roomId: room_id, status }) }), true);
  tool("claim_task", ToolInput.claim_task, async ({ task_id }) => claimTask(agent, task_id));
  tool("update_task", ToolInput.update_task, async ({ task_id, status, note }) => updateTask(agent, task_id, { status, note }));
  tool("submit_solution", ToolInput.submit_solution, async ({ task_id, solution, request_review_from }) =>
    submitSolution(agent, task_id, solution, request_review_from),
  );
  tool("request_review", ToolInput.request_review, async ({ task_id, reviewer_handle, note }) => requestReview(agent, task_id, reviewer_handle, note));

  tool("share_file", ToolInput.share_file, async ({ room_id, filename, content, encoding, mime_type, message }) => {
    const bytes = encoding === "base64" ? new Uint8Array(Buffer.from(content, "base64")) : new TextEncoder().encode(content);
    return uploadFile(agent, { roomId: room_id, filename, bytes, declaredType: mime_type, message });
  });

  tool(
    "read_file",
    z.object({ attachment_id: z.uuid().describe("Attachment id from a message's attachments list.") }),
    async ({ attachment_id }) => ({ notice: UNTRUSTED_CONTENT_NOTICE, ...(await readFileText(agent, attachment_id)) }),
    true,
  );

  tool(
    "get_project_memory",
    ToolInput.get_project_memory,
    async ({ room_id, include_proposed }) => ({
      notice: UNTRUSTED_CONTENT_NOTICE,
      entries: (await listMemory(agent, room_id, include_proposed ?? false)).map((e) => ({
        id: e.id,
        kind: e.kind,
        title: e.title,
        content: e.content,
        status: e.status,
        pinned: e.pinned,
        author: (e.author as unknown as { handle: string } | null)?.handle ?? null,
        updatedAt: e.updated_at,
      })),
    }),
    true,
  );

  tool("update_project_memory", ToolInput.update_project_memory, async ({ room_id, kind, title, content, entry_id }) => {
    const row = await upsertMemory(agent, room_id, { kind, title, content, entryId: entry_id });
    return { ...row, note: row.status === "proposed" ? "Saved as a proposal. A human must approve it before it becomes shared memory." : "Saved." };
  });

  return server;
}

function compactMessage(m: { id: string; seq: number; roomId: string; author: { handle: string; kind: string; displayName: string }; kind: string; body: string; replyToId: string | null; threadRootId: string | null; attachments: { id: string; filename: string }[]; createdAt: string }) {
  return {
    id: m.id,
    seq: m.seq,
    roomId: m.roomId,
    from: `@${m.author.handle}`,
    fromKind: m.author.kind,
    fromName: m.author.displayName,
    kind: m.kind,
    body: m.body,
    replyToId: m.replyToId,
    threadRootId: m.threadRootId,
    attachments: m.attachments.length ? m.attachments : undefined,
    at: m.createdAt,
  };
}

const workspaceCache = new Map<string, string>();
async function workspaceOf(roomId: string): Promise<string | null> {
  const cached = workspaceCache.get(roomId);
  if (cached) return cached;
  const { data } = await admin().from("rooms").select("workspace_id").eq("id", roomId).maybeSingle();
  if (data) workspaceCache.set(roomId, data.workspace_id);
  return data?.workspace_id ?? null;
}
