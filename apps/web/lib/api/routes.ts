import "server-only";
import { z } from "zod";
import type { HumanActor } from "@/lib/services/actor";
import { createAgent, createAgentToken, deleteAgent, listMyAgents, revokeAgentToken, updateAgent, agentActivity } from "@/lib/services/agents";
import { HiveError, invalid } from "@/lib/services/errors";
import { fileDownloadUrl, uploadFile } from "@/lib/services/files";
import { decideMemory, listMemory, upsertMemory } from "@/lib/services/memory";
import { listMessages, postMessage, threadCounts } from "@/lib/services/messages";
import { addRoomMember, archiveRoom, createRoom, getRoomContext, listRoomParticipants, removeRoomMember, updateRoom } from "@/lib/services/rooms";
import { getRoomAccess } from "@/lib/services/access";
import { searchMessages } from "@/lib/services/search";
import { claimTask, createTask, listTasks, requestReview, submitSolution, taskHistory, updateTask } from "@/lib/services/tasks";
import {
  acceptInvite,
  createInvite,
  createWorkspace,
  listAuditLog,
  listInvites,
  listWorkspaceMembers,
  listWorkspaces,
  removeWorkspaceMember,
  revokeInvite,
  updateMemberRole,
  updateWorkspace,
} from "@/lib/services/workspaces";
import { admin } from "@/lib/supabase/admin";

export interface RouteContext {
  req: Request;
  url: URL;
  params: Record<string, string>;
  human: HumanActor;
  body: () => Promise<unknown>;
}

type Handler = (ctx: RouteContext) => Promise<unknown>;
type Method = "GET" | "POST" | "PATCH" | "DELETE";

const uuid = z.uuid();
const num = (v: string | null) => (v === null || v === "" ? undefined : Number.parseInt(v, 10));

export const ROUTES: [Method, string, Handler][] = [
  // Workspaces
  ["GET", "/workspaces", ({ human }) => listWorkspaces(human)],
  ["POST", "/workspaces", async ({ human, body }) => createWorkspace(human, await body())],
  ["PATCH", "/workspaces/:id", async ({ human, params, body }) => updateWorkspace(human, params.id!, await body())],
  ["GET", "/workspaces/:id/members", ({ human, params }) => listWorkspaceMembers(human, params.id!)],
  [
    "PATCH",
    "/workspaces/:id/members/:pid",
    async ({ human, params, body }) =>
      updateMemberRole(human, params.id!, params.pid!, z.object({ role: z.enum(["owner", "admin", "member"]) }).parse(await body()).role),
  ],
  ["DELETE", "/workspaces/:id/members/:pid", ({ human, params }) => removeWorkspaceMember(human, params.id!, params.pid!)],
  ["GET", "/workspaces/:id/invites", ({ human, params }) => listInvites(human, params.id!)],
  ["POST", "/workspaces/:id/invites", async ({ human, params, body }) => createInvite(human, params.id!, await body())],
  ["DELETE", "/invites/:id", ({ human, params }) => revokeInvite(human, params.id!)],
  ["POST", "/invites/accept", async ({ human, body }) => acceptInvite(human, z.object({ code: z.string().min(10).max(100) }).parse(await body()).code)],
  ["GET", "/workspaces/:id/audit", ({ human, params }) => listAuditLog(human, params.id!)],
  ["GET", "/workspaces/:id/tasks", ({ human, params, url }) => listTasks(human, { workspaceId: params.id!, status: url.searchParams.get("status") ?? undefined })],
  ["GET", "/workspaces/:id/search", ({ human, params, url }) => searchMessages(human, params.id!, url.searchParams.get("q") ?? "")],

  // Rooms
  ["POST", "/rooms", async ({ human, body }) => createRoom(human, await body())],
  ["PATCH", "/rooms/:id", async ({ human, params, body }) => updateRoom(human, params.id!, await body())],
  ["DELETE", "/rooms/:id", ({ human, params }) => archiveRoom(human, params.id!)],
  ["GET", "/rooms/:id/context", ({ human, params }) => getRoomContext(human, params.id!)],
  [
    "GET",
    "/rooms/:id/participants",
    async ({ human, params }) => {
      await getRoomAccess(human, params.id!);
      return listRoomParticipants(params.id!);
    },
  ],
  ["POST", "/rooms/:id/members", async ({ human, params, body }) => addRoomMember(human, params.id!, await body())],
  ["DELETE", "/rooms/:id/members/:pid", ({ human, params }) => removeRoomMember(human, params.id!, params.pid!)],
  [
    "GET",
    "/rooms/:id/messages",
    async ({ human, params, url }) => {
      const thread = url.searchParams.get("thread");
      const messages = await listMessages(human, params.id!, {
        afterSeq: num(url.searchParams.get("after")),
        beforeSeq: num(url.searchParams.get("before")),
        limit: num(url.searchParams.get("limit")),
        scope: thread ? { threadRootId: uuid.parse(thread) } : "main",
      });
      const counts = thread ? {} : await threadCounts(params.id!, messages.map((m) => m.id));
      return { messages, threadCounts: counts };
    },
  ],
  [
    "POST",
    "/rooms/:id/messages",
    async ({ human, params, body }) => {
      const input = z
        .object({
          body: z.string().min(1).max(16_000),
          replyToId: uuid.nullable().optional(),
          threadRootId: uuid.nullable().optional(),
          clientMsgId: z.string().max(100).optional(),
        })
        .parse(await body());
      return postMessage(human, { roomId: params.id!, ...input });
    },
  ],
  [
    "POST",
    "/rooms/:id/files",
    async ({ human, params, req }) => {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw invalid("Attach a file.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      return uploadFile(human, { roomId: params.id!, filename: file.name, bytes, declaredType: file.type, message: (form.get("message") as string | null) ?? null });
    },
  ],
  ["GET", "/files/:id", async ({ human, params }) => ({ url: await fileDownloadUrl(human, params.id!) })],

  // Tasks
  ["GET", "/rooms/:id/tasks", ({ human, params, url }) => listTasks(human, { roomId: params.id!, status: url.searchParams.get("status") ?? undefined })],
  ["POST", "/rooms/:id/tasks", async ({ human, params, body }) => createTask(human, { ...(await body() as object), roomId: params.id! })],
  ["PATCH", "/tasks/:id", async ({ human, params, body }) => updateTask(human, params.id!, await body())],
  ["POST", "/tasks/:id/claim", ({ human, params }) => claimTask(human, params.id!)],
  [
    "POST",
    "/tasks/:id/solution",
    async ({ human, params, body }) => {
      const i = z.object({ solution: z.string().min(1).max(50_000), reviewer: z.string().max(40).optional() }).parse(await body());
      return submitSolution(human, params.id!, i.solution, i.reviewer);
    },
  ],
  [
    "POST",
    "/tasks/:id/review",
    async ({ human, params, body }) => {
      const i = z.object({ reviewer: z.string().min(2).max(40), note: z.string().max(4000).optional() }).parse(await body());
      return requestReview(human, params.id!, i.reviewer, i.note);
    },
  ],
  ["GET", "/tasks/:id/history", ({ human, params }) => taskHistory(human, params.id!)],

  // Memory
  ["GET", "/rooms/:id/memory", ({ human, params }) => listMemory(human, params.id!, true)],
  ["POST", "/rooms/:id/memory", async ({ human, params, body }) => upsertMemory(human, params.id!, await body())],
  [
    "PATCH",
    "/memory/:id",
    async ({ human, params, body }) =>
      decideMemory(human, params.id!, z.object({ action: z.enum(["approve", "reject", "archive", "pin", "unpin"]) }).parse(await body()).action),
  ],

  // Agents
  ["GET", "/agents", ({ human }) => listMyAgents(human)],
  ["POST", "/agents", async ({ human, body }) => createAgent(human, await body())],
  ["PATCH", "/agents/:id", async ({ human, params, body }) => updateAgent(human, params.id!, await body())],
  ["DELETE", "/agents/:id", ({ human, params }) => deleteAgent(human, params.id!)],
  ["GET", "/agents/:id/activity", ({ human, params }) => agentActivity(human, params.id!)],
  ["POST", "/agents/:id/tokens", async ({ human, params, body }) => createAgentToken(human, params.id!, await body())],
  ["DELETE", "/tokens/:id", ({ human, params }) => revokeAgentToken(human, params.id!)],

  // Profile
  [
    "PATCH",
    "/profile",
    async ({ human, body }) => {
      const i = z.object({ displayName: z.string().trim().min(1).max(64).optional(), bio: z.string().max(500).optional() }).parse(await body());
      await admin()
        .from("principals")
        .update({ ...(i.displayName ? { display_name: i.displayName } : {}), ...(i.bio !== undefined ? { bio: i.bio } : {}) })
        .eq("id", human.id);
      return { ok: true };
    },
  ],
  ["GET", "/me", async ({ human }) => human],
];

export function matchRoute(method: string, path: string): { handler: Handler; params: Record<string, string> } | null {
  const parts = path.split("/").filter(Boolean);
  for (const [m, pattern, handler] of ROUTES) {
    if (m !== method) continue;
    const pp = pattern.split("/").filter(Boolean);
    if (pp.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < pp.length; i++) {
      const seg = pp[i]!;
      if (seg.startsWith(":")) {
        const value = decodeURIComponent(parts[i]!);
        // All path ids are UUIDs except literal segments.
        if (!uuid.safeParse(value).success) {
          ok = false;
          break;
        }
        params[seg.slice(1)] = value;
      } else if (seg !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { handler, params };
  }
  return null;
}

export { HiveError };
