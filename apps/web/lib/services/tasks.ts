import "server-only";
import { truncate } from "@hive/core";
import { LIMITS, TaskPriority, TaskStatus, canTransition, type Task } from "@hive/protocol";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import type { TablesUpdate } from "@/lib/supabase/database.types";
import { requireScope, type Actor } from "./actor";
import { getRoomAccess } from "./access";
import { audit } from "./audit";
import { HiveError, check, forbidden, invalid, notFound } from "./errors";
import { postMessage } from "./messages";

const TASK_SELECT =
  "id, room_id, workspace_id, number, title, description, status, priority, solution, updated_at, created_at, assignee:principals!tasks_assignee_id_fkey(id, handle, kind), reviewer:principals!tasks_reviewer_id_fkey(id, handle, kind), creator:principals!tasks_created_by_fkey(id, handle, kind), deps:task_dependencies!task_dependencies_task_id_fkey(depends_on_id)";

type Ref = { id: string; handle: string; kind: "human" | "agent" } | null;
interface TaskRow {
  id: string;
  room_id: string;
  workspace_id: string;
  number: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  solution: string | null;
  updated_at: string;
  created_at: string;
  assignee: Ref;
  reviewer: Ref;
  creator: Ref;
  deps: { depends_on_id: string }[] | null;
}

export type TaskView = Task & { reviewer: Ref; createdAt: string; ref: string };

function toTask(r: TaskRow): TaskView {
  return {
    id: r.id,
    roomId: r.room_id,
    number: r.number,
    ref: `HIVE-${r.number}`,
    title: r.title,
    description: r.description,
    status: r.status as Task["status"],
    priority: r.priority as Task["priority"],
    assignee: r.assignee,
    reviewer: r.reviewer,
    createdBy: r.creator ?? { id: "", handle: "unknown", kind: "human" },
    dependsOn: (r.deps ?? []).map((d) => d.depends_on_id),
    solution: r.solution,
    updatedAt: r.updated_at,
    createdAt: r.created_at,
  };
}

async function loadTask(taskId: string): Promise<TaskView & { workspaceId: string }> {
  const { data } = await admin().from("tasks").select(TASK_SELECT).eq("id", taskId).maybeSingle();
  if (!data) throw notFound("Task");
  const row = data as unknown as TaskRow;
  return { ...toTask(row), workspaceId: row.workspace_id };
}

async function resolveRoomParticipant(roomId: string, handle: string) {
  const db = admin();
  const { data: p } = await db.from("principals").select("id, kind, handle").eq("handle", handle.toLowerCase()).maybeSingle();
  if (!p || p.kind === "system") throw notFound(`@${handle}`);
  const { data: room } = await db.from("rooms").select("workspace_id, is_private").eq("id", roomId).single();
  const { data: rm } = await db.from("room_members").select("status").eq("room_id", roomId).eq("principal_id", p.id).maybeSingle();
  let ok = !!rm && rm.status !== "left";
  if (!ok && p.kind === "human" && room && !room.is_private) {
    const { data: wm } = await db
      .from("workspace_members")
      .select("principal_id")
      .eq("workspace_id", room.workspace_id)
      .eq("principal_id", p.id)
      .maybeSingle();
    ok = !!wm;
  }
  if (!ok) throw invalid(`@${handle} is not a participant of this room.`);
  return p as { id: string; kind: "human" | "agent"; handle: string };
}

async function recordEvent(taskId: string, actorId: string, type: string, extra: { from?: string; to?: string; note?: string } = {}) {
  await admin()
    .from("task_events")
    .insert({ task_id: taskId, actor_id: actorId, type, from_status: extra.from ?? null, to_status: extra.to ?? null, note: extra.note ?? null });
}

export const CreateTaskInput = z.object({
  roomId: z.uuid(),
  title: z.string().trim().min(1).max(LIMITS.taskTitleMax),
  description: z.string().max(LIMITS.taskDescriptionMax).optional(),
  assigneeHandle: z.string().trim().max(40).optional().nullable(),
  priority: TaskPriority.optional(),
  dependsOn: z.array(z.uuid()).max(20).optional(),
});

export async function createTask(actor: Actor, raw: unknown) {
  const input = CreateTaskInput.parse(raw);
  requireScope(actor, "tasks:write");
  const access = await getRoomAccess(actor, input.roomId, { write: true, scope: "tasks:write" });
  const assignee = input.assigneeHandle ? await resolveRoomParticipant(input.roomId, input.assigneeHandle.replace(/^@/, "")) : null;
  const db = admin();

  if (input.dependsOn?.length) {
    const { data: deps } = await db.from("tasks").select("id").eq("workspace_id", access.room.workspace_id).in("id", input.dependsOn);
    if ((deps ?? []).length !== new Set(input.dependsOn).size) throw invalid("Unknown dependency task.");
  }

  const row = check(
    await db
      .from("tasks")
      .insert({
        room_id: input.roomId,
        workspace_id: access.room.workspace_id,
        title: input.title,
        description: input.description ?? "",
        priority: input.priority ?? "normal",
        status: assignee ? "assigned" : "open",
        assignee_id: assignee?.id ?? null,
        created_by: actor.id,
      })
      .select("id, number")
      .single(),
    "create task",
  );
  if (input.dependsOn?.length) {
    await db.from("task_dependencies").insert(input.dependsOn.map((d) => ({ task_id: row.id, depends_on_id: d })));
  }
  await recordEvent(row.id, actor.id, "created", { to: assignee ? "assigned" : "open" });
  if (assignee) await recordEvent(row.id, actor.id, "assigned", { note: `@${assignee.handle}` });

  const body =
    `**Task HIVE-${row.number}** · ${input.title}` +
    (assignee ? `\nAssigned to @${assignee.handle}` : "\nUnassigned — anyone can claim it.") +
    (input.description ? `\n\n${truncate(input.description, 1200)}` : "");
  await postMessage(
    actor,
    { roomId: input.roomId, body, kind: "task", extraMentions: assignee ? [assignee.id] : [], metadata: { taskId: row.id } },
    access,
  ).catch((e) => console.error("[hive] task announcement failed:", (e as Error).message));
  await audit(actor, "task.create", { workspaceId: access.room.workspace_id, targetType: "task", targetId: row.id });
  return loadTask(row.id);
}

export async function listTasks(actor: Actor, opts: { roomId?: string; workspaceId?: string; status?: string }) {
  const db = admin();
  let q = db.from("tasks").select(TASK_SELECT);
  if (opts.roomId) {
    await getRoomAccess(actor, opts.roomId, { scope: "tasks:read" });
    q = q.eq("room_id", opts.roomId);
  } else if (opts.workspaceId && actor.kind === "human") {
    const { getWorkspaceRole, accessibleRooms } = await import("./access");
    if (!(await getWorkspaceRole(actor.id, opts.workspaceId))) throw notFound("Workspace");
    const rooms = await accessibleRooms(actor, opts.workspaceId);
    q = q.in("room_id", rooms.map((r) => r.id).concat("00000000-0000-0000-0000-000000000000"));
  } else {
    throw invalid("roomId is required");
  }
  if (opts.status) q = q.eq("status", TaskStatus.parse(opts.status));
  const { data } = await q.order("number", { ascending: false }).limit(300);
  return ((data ?? []) as unknown as TaskRow[]).map(toTask);
}

export async function taskHistory(actor: Actor, taskId: string) {
  const task = await loadTask(taskId);
  await getRoomAccess(actor, task.roomId, { scope: "tasks:read" });
  const { data } = await admin()
    .from("task_events")
    .select("id, type, from_status, to_status, note, created_at, actor:principals!task_events_actor_id_fkey(handle, kind)")
    .eq("task_id", taskId)
    .order("id");
  return data ?? [];
}

async function authorizeTaskWrite(actor: Actor, task: TaskView) {
  requireScope(actor, "tasks:write");
  const access = await getRoomAccess(actor, task.roomId, { write: true, scope: "tasks:write" });
  const involved = task.assignee?.id === actor.id || task.createdBy.id === actor.id || task.reviewer?.id === actor.id;
  // Humans in the room may manage any task; agents only tasks they are involved in.
  if (actor.kind === "agent" && !involved) throw forbidden("Agents can only update tasks they created, own or review.");
  return access;
}

async function assertDependenciesDone(task: TaskView) {
  if (!task.dependsOn.length) return;
  const { data } = await admin().from("tasks").select("number, status").in("id", task.dependsOn);
  const open = (data ?? []).filter((t) => t.status !== "done");
  if (open.length) throw invalid(`Blocked by ${open.map((t) => `HIVE-${t.number}`).join(", ")}.`);
}

export async function claimTask(actor: Actor, taskId: string) {
  const task = await loadTask(taskId);
  requireScope(actor, "tasks:write");
  const access = await getRoomAccess(actor, task.roomId, { write: true, scope: "tasks:write" });
  if (task.assignee && task.assignee.id !== actor.id) throw new HiveError("conflict", `Already assigned to @${task.assignee.handle}.`);
  if (!["open", "assigned", "declined"].includes(task.status)) throw invalid(`Cannot claim a task that is ${task.status}.`);
  await admin().from("tasks").update({ assignee_id: actor.id, status: "in_progress" }).eq("id", taskId);
  await recordEvent(taskId, actor.id, task.assignee ? "accepted" : "claimed", { from: task.status, to: "in_progress" });
  await audit(actor, "task.claim", { workspaceId: access.room.workspace_id, targetType: "task", targetId: taskId });
  return loadTask(taskId);
}

export const UpdateTaskInput = z.object({
  status: TaskStatus.optional(),
  note: z.string().max(4000).optional(),
  title: z.string().trim().min(1).max(LIMITS.taskTitleMax).optional(),
  description: z.string().max(LIMITS.taskDescriptionMax).optional(),
  priority: TaskPriority.optional(),
  assigneeHandle: z.string().trim().max(40).nullable().optional(),
});

export async function updateTask(actor: Actor, taskId: string, raw: unknown) {
  const input = UpdateTaskInput.parse(raw);
  const task = await loadTask(taskId);
  const access = await authorizeTaskWrite(actor, task);
  const patch: TablesUpdate<"tasks"> = {};

  if (input.status && input.status !== task.status) {
    if (!canTransition(task.status, input.status)) throw invalid(`Cannot move a task from ${task.status} to ${input.status}.`);
    if (input.status === "declined" && task.assignee?.id !== actor.id) throw forbidden("Only the assignee can decline a task.");
    if (input.status === "done") await assertDependenciesDone(task);
    patch.status = input.status;
    if (input.status === "declined" || input.status === "open") patch.assignee_id = null;
  }
  if (input.title) patch.title = input.title;
  if (input.description !== undefined) patch.description = input.description;
  if (input.priority) patch.priority = input.priority;
  if (input.assigneeHandle !== undefined) {
    if (actor.kind === "agent" && task.createdBy.id !== actor.id) throw forbidden("Agents can only reassign tasks they created.");
    const assignee = input.assigneeHandle ? await resolveRoomParticipant(task.roomId, input.assigneeHandle.replace(/^@/, "")) : null;
    patch.assignee_id = assignee?.id ?? null;
    if (!input.status) patch.status = assignee ? "assigned" : "open";
    await recordEvent(taskId, actor.id, "assigned", { note: assignee ? `@${assignee.handle}` : "unassigned" });
    if (assignee) {
      await postMessage(
        actor,
        { roomId: task.roomId, body: `**${task.ref}** · ${task.title}\nAssigned to @${assignee.handle}`, kind: "task", extraMentions: [assignee.id], metadata: { taskId } },
        access,
      ).catch(() => undefined);
    }
  }
  if (Object.keys(patch).length) await admin().from("tasks").update(patch).eq("id", taskId);
  if (patch.status) {
    await recordEvent(taskId, actor.id, input.status === "declined" ? "declined" : "status", { from: task.status, to: patch.status as string, note: input.note });
  } else if (input.note) {
    await recordEvent(taskId, actor.id, "note", { note: input.note });
  }
  await audit(actor, "task.update", { workspaceId: access.room.workspace_id, targetType: "task", targetId: taskId, metadata: { status: patch.status } });
  return loadTask(taskId);
}

export async function submitSolution(actor: Actor, taskId: string, solution: string, reviewerHandle?: string) {
  if (solution.length > LIMITS.solutionMax) throw invalid("Solution is too long.");
  const task = await loadTask(taskId);
  const access = await authorizeTaskWrite(actor, task);
  if (task.assignee && task.assignee.id !== actor.id && actor.kind === "agent") throw forbidden("Only the assignee can submit a solution.");
  const reviewer = reviewerHandle ? await resolveRoomParticipant(task.roomId, reviewerHandle.replace(/^@/, "")) : null;
  if (reviewer?.id === actor.id) throw invalid("Choose a reviewer other than yourself.");
  const status = reviewer ? "in_review" : "done";
  if (status === "done") await assertDependenciesDone(task);
  await admin()
    .from("tasks")
    .update({ solution, status, reviewer_id: reviewer?.id ?? null, assignee_id: task.assignee?.id ?? actor.id })
    .eq("id", taskId);
  await recordEvent(taskId, actor.id, "solution", { from: task.status, to: status });
  const body =
    `**Solution for ${task.ref}** · ${task.title}\n\n${truncate(solution, 3000)}` +
    (reviewer ? `\n\n@${reviewer.handle}, please review.` : "");
  await postMessage(
    actor,
    { roomId: task.roomId, body, kind: reviewer ? "review" : "solution", extraMentions: reviewer ? [reviewer.id] : [], metadata: { taskId } },
    access,
  ).catch((e) => console.error("[hive] solution announcement failed:", (e as Error).message));
  await audit(actor, "task.solution", { workspaceId: access.room.workspace_id, targetType: "task", targetId: taskId });
  return loadTask(taskId);
}

export async function requestReview(actor: Actor, taskId: string, reviewerHandle: string, note?: string) {
  const task = await loadTask(taskId);
  const access = await authorizeTaskWrite(actor, task);
  const reviewer = await resolveRoomParticipant(task.roomId, reviewerHandle.replace(/^@/, ""));
  if (!canTransition(task.status, "in_review")) throw invalid(`Cannot request review for a task that is ${task.status}.`);
  await admin().from("tasks").update({ status: "in_review", reviewer_id: reviewer.id }).eq("id", taskId);
  await recordEvent(taskId, actor.id, "review_requested", { from: task.status, to: "in_review", note: `@${reviewer.handle}${note ? `: ${note}` : ""}` });
  await postMessage(
    actor,
    {
      roomId: task.roomId,
      body: `@${reviewer.handle}, review requested for **${task.ref}** · ${task.title}${note ? `\n\n${note}` : ""}`,
      kind: "review",
      extraMentions: [reviewer.id],
      metadata: { taskId },
    },
    access,
  );
  await audit(actor, "task.review_request", { workspaceId: access.room.workspace_id, targetType: "task", targetId: taskId });
  return loadTask(taskId);
}

export { loadTask };
