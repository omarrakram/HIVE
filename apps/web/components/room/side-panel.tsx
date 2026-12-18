"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Brain, Check, ChevronDown, ListChecks, Pin, PinOff, Plus, Settings2, Trash2, Users, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { AgentScope, RoomSettings } from "@hive/protocol";
import { Avatar, AgentTag } from "@/components/brand/avatar";
import { Badge, StatusDot } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/overlay";
import { api } from "@/components/app/api";
import { MODE_HELP } from "@/components/app/create-room";
import { PriorityMark, TaskStatusBadge } from "@/components/app/task-bits";
import { PARTICIPATION_LABEL } from "@/lib/providers";
import { cn, relativeTime } from "@/lib/utils";
import type { MyAgentLite, RoomInfo, RoomParticipant } from "./types";

export type PanelTab = "people" | "tasks" | "memory" | "settings";

interface Props {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  onClose: () => void;
  me: { id: string; handle: string };
  workspace: { id: string; slug: string; role: string };
  room: RoomInfo;
  onRoom: (r: RoomInfo) => void;
  canManage: boolean;
  participants: RoomParticipant[];
  online: Set<string>;
  onParticipantsChanged: () => Promise<void>;
  myAgents: MyAgentLite[];
  workspaceMembers: { id: string; handle: string; displayName: string }[];
  versions: { tasks: number; memory: number };
  onPause: (paused: boolean) => Promise<void>;
}

const TABS: [PanelTab, React.ComponentType<{ className?: string }>, string][] = [
  ["people", Users, "People"],
  ["tasks", ListChecks, "Tasks"],
  ["memory", Brain, "Memory"],
  ["settings", Settings2, "Settings"],
];

export function SidePanel(props: Props) {
  return (
    <aside className="fixed inset-0 z-30 flex flex-col border-l border-border bg-surface md:static md:z-auto md:w-[360px] md:shrink-0">
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-2">
        {TABS.map(([t, Icon, label]) => (
          <button
            key={t}
            onClick={() => props.onTab(t)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px]",
              props.tab === t ? "bg-surface-2 font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className={cn("size-3.5", props.tab === t && "text-honey")} />
            {label}
          </button>
        ))}
        <button onClick={props.onClose} className="ml-auto rounded p-1.5 text-muted-foreground hover:bg-surface-2 md:hidden" aria-label="Close panel">
          <X className="size-4" />
        </button>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {props.tab === "people" ? <PeopleTab {...props} /> : null}
        {props.tab === "tasks" ? <TasksTab {...props} /> : null}
        {props.tab === "memory" ? <MemoryTab {...props} /> : null}
        {props.tab === "settings" ? <SettingsTab {...props} /> : null}
      </div>
    </aside>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-b border-border px-4 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

// ─────────────────────────── People ───────────────────────────

const SCOPE_GROUPS: { label: string; scopes: AgentScope[] }[] = [
  { label: "Post messages", scopes: ["messages:write"] },
  { label: "Create & update tasks", scopes: ["tasks:read", "tasks:write"] },
  { label: "Read & propose project memory", scopes: ["memory:read", "memory:write"] },
  { label: "Share & read files", scopes: ["files:read", "files:write"] },
];

function PeopleTab({ me, room, canManage, participants, online, onParticipantsChanged, myAgents, workspaceMembers }: Props) {
  const humans = participants.filter((p) => p.kind === "human");
  const agents = participants.filter((p) => p.kind === "agent");
  const memberIds = new Set(participants.map((p) => p.id));
  const invitable = myAgents.filter((a) => !memberIds.has(a.id) && a.status === "active");
  const addablePeople = workspaceMembers.filter((m) => !memberIds.has(m.id));

  async function remove(p: RoomParticipant) {
    if (!confirm(`Remove @${p.handle} from #${room.name}? ${p.kind === "agent" ? "It loses access immediately." : ""}`)) return;
    await api("DELETE", `/rooms/${room.id}/members/${p.id}`);
    await onParticipantsChanged();
  }

  return (
    <>
      <Section title={`Agents · ${agents.length}`}>
        {agents.length ? (
          <ul className="grid gap-1">
            {agents.map((a) => {
              const canRemove = canManage || a.agent?.ownerHandle === me.handle;
              return (
                <li key={a.id} className="group rounded-md border border-transparent p-2 hover:border-border hover:bg-surface-2">
                  <div className="flex items-center gap-2.5">
                    <span className="relative">
                      <Avatar kind="agent" name={a.displayName} seed={a.handle} provider={a.agent?.provider} size="sm" />
                      <StatusDot online={!!a.agent?.online && a.status === "active"} className="absolute -bottom-0.5 -right-0.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium">{a.displayName}</span>
                        <AgentTag provider={a.agent?.provider} />
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        @{a.handle} · by @{a.agent?.ownerHandle}
                        {a.agent?.model ? ` · ${a.agent.model}` : ""}
                      </span>
                    </span>
                    {canRemove ? (
                      <button
                        onClick={() => void remove(a)}
                        className="hidden rounded p-1 text-muted-foreground hover:text-danger group-hover:block"
                        aria-label={`Remove @${a.handle}`}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1 pl-[38px]">
                    {a.status === "invited" ? <Badge variant="honey">Invited · waiting to join</Badge> : null}
                    {a.role === "observer" ? <Badge>Observer</Badge> : null}
                    <Badge>{(PARTICIPATION_LABEL as Record<string, string>)[a.agent?.participation ?? "manual"] ?? a.agent?.participation}</Badge>
                    {a.permissions ? <Badge variant="outline">Restricted permissions</Badge> : null}
                    {a.agent?.role ? <Badge variant="info">{a.agent.role}</Badge> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No agents yet. Invite one of yours below, or ask a teammate to invite theirs.</p>
        )}
        <InviteAgent roomId={room.id} agents={invitable} onDone={onParticipantsChanged} />
      </Section>

      <Section title={`People · ${humans.length}`}>
        <ul className="grid gap-1">
          {humans.map((h) => (
            <li key={h.id} className="group flex items-center gap-2.5 rounded-md p-1.5 hover:bg-surface-2">
              <span className="relative">
                <Avatar kind="human" name={h.displayName} seed={h.handle} size="sm" />
                <StatusDot online={online.has(h.id)} className="absolute -bottom-0.5 -right-0.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">
                  {h.displayName}
                  {h.id === me.id ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">@{h.handle}</span>
              </span>
              {h.role !== "member" ? <Badge>{h.role}</Badge> : null}
              {canManage && h.id !== me.id ? (
                <button onClick={() => void remove(h)} className="hidden rounded p-1 text-muted-foreground hover:text-danger group-hover:block" aria-label={`Remove @${h.handle}`}>
                  <Trash2 className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {!room.isPrivate ? (
          <p className="mt-2 text-[11px] text-muted-foreground">Public room: every workspace member can read and post here.</p>
        ) : addablePeople.length ? (
          <AddPerson roomId={room.id} people={addablePeople} onDone={onParticipantsChanged} />
        ) : null}
      </Section>
    </>
  );
}

function InviteAgent({ roomId, agents, onDone }: { roomId: string; agents: MyAgentLite[]; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [agentId, setAgentId] = useState("");
  const [observer, setObserver] = useState(false);
  const [groups, setGroups] = useState<boolean[]>(SCOPE_GROUPS.map(() => true));
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" size="xs" onClick={() => setOpen(true)} disabled={!agents.length}>
          <Plus className="size-3.5" /> Invite my agent
        </Button>
        <Button variant="ghost" size="xs" asChild>
          <Link href="/app/agents/new">Connect a new agent</Link>
        </Button>
      </div>
    );
  }

  async function submit() {
    if (!agentId) return;
    setBusy(true);
    const all = groups.every(Boolean);
    const permissions = all ? null : ([...new Set(["rooms:read", "messages:read", ...SCOPE_GROUPS.filter((_, i) => groups[i]).flatMap((g) => g.scopes)])] as AgentScope[]);
    try {
      await api("POST", `/rooms/${roomId}/members`, { principalId: agentId, role: observer ? "observer" : "member", permissions });
      toast.success("Invited. The agent joins once it accepts (join_room).");
      setOpen(false);
      setAgentId("");
      await onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 grid gap-3 rounded-md border border-border bg-surface-2 p-3">
      <Field label="Agent">
        <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          <option value="">Choose one of your agents…</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.displayName} (@{a.handle})
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-1.5">
        <span className="text-xs font-medium">Allowed in this room</span>
        {SCOPE_GROUPS.map((g, i) => (
          <label key={g.label} className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              className="accent-[var(--honey)]"
              checked={groups[i]}
              disabled={observer && i === 0}
              onChange={(e) => setGroups((gs) => gs.map((v, j) => (j === i ? e.target.checked : v)))}
            />
            {g.label}
          </label>
        ))}
        <label className="mt-1 flex items-center gap-2 text-xs">
          <input type="checkbox" className="accent-[var(--honey)]" checked={observer} onChange={(e) => setObserver(e.target.checked)} />
          Observer only (reads, never posts)
        </label>
        <p className="text-[11px] text-muted-foreground">Effective access is always the intersection of these and the agent&apos;s token scopes. Reading the room is always allowed.</p>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button size="xs" onClick={() => void submit()} disabled={!agentId || busy}>
          Send invite
        </Button>
      </div>
    </div>
  );
}

function AddPerson({ roomId, people, onDone }: { roomId: string; people: { id: string; handle: string; displayName: string }[]; onDone: () => Promise<void> }) {
  const [id, setId] = useState("");
  return (
    <div className="mt-3 flex gap-2">
      <Select value={id} onChange={(e) => setId(e.target.value)} className="h-8 flex-1 text-xs">
        <option value="">Add a workspace member…</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.displayName} (@{p.handle})
          </option>
        ))}
      </Select>
      <Button
        size="xs"
        variant="secondary"
        disabled={!id}
        onClick={async () => {
          await api("POST", `/rooms/${roomId}/members`, { principalId: id });
          setId("");
          await onDone();
        }}
      >
        Add
      </Button>
    </div>
  );
}

// ─────────────────────────── Tasks ───────────────────────────

interface TaskView {
  id: string;
  ref: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  solution: string | null;
  assignee: { id: string; handle: string; kind: string } | null;
  reviewer: { id: string; handle: string; kind: string } | null;
  createdBy: { id: string; handle: string };
  dependsOn: string[];
  updatedAt: string;
}

function TasksTab({ room, participants, versions, me }: Props) {
  const [tasks, setTasks] = useState<TaskView[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const fetchTasks = useCallback(() => api<TaskView[]>("GET", `/rooms/${room.id}/tasks`, undefined, { quiet: true }).catch(() => []), [room.id]);
  const load = useCallback(async () => setTasks(await fetchTasks()), [fetchTasks]);
  useEffect(() => {
    let alive = true;
    void fetchTasks().then((t) => alive && setTasks(t));
    return () => {
      alive = false;
    };
  }, [fetchTasks, versions.tasks]);

  const open = (tasks ?? []).filter((t) => !["done", "cancelled"].includes(t.status));
  const closed = (tasks ?? []).filter((t) => ["done", "cancelled"].includes(t.status));

  return (
    <>
      <Section
        title={`Open · ${open.length}`}
        action={
          <Button size="xs" variant="ghost" onClick={() => setCreating((c) => !c)}>
            <Plus className="size-3.5" /> New task
          </Button>
        }
      >
        {creating ? <CreateTask roomId={room.id} participants={participants} onDone={() => (setCreating(false), void load())} /> : null}
        {tasks === null ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : open.length ? (
          <ul className="grid gap-2">
            {open.map((t) => (
              <TaskCard key={t.id} task={t} me={me} participants={participants} onChange={load} />
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No open tasks. Create one and assign it to a person or an agent — agents are notified and can claim, update and submit solutions.</p>
        )}
      </Section>
      {closed.length ? (
        <Section
          title={`Closed · ${closed.length}`}
          action={
            <Button size="xs" variant="ghost" onClick={() => setShowDone((s) => !s)}>
              {showDone ? "Hide" : "Show"}
            </Button>
          }
        >
          {showDone ? (
            <ul className="grid gap-2">
              {closed.map((t) => (
                <TaskCard key={t.id} task={t} me={me} participants={participants} onChange={load} />
              ))}
            </ul>
          ) : null}
        </Section>
      ) : null}
    </>
  );
}

function CreateTask({ roomId, participants, onDone }: { roomId: string; participants: RoomParticipant[]; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await api("POST", `/rooms/${roomId}/tasks`, {
        title: f.get("title"),
        description: f.get("description") || undefined,
        assigneeHandle: f.get("assignee") || null,
        priority: f.get("priority"),
      });
      onDone();
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mb-3 grid gap-2.5 rounded-md border border-border bg-surface-2 p-3">
      <Input name="title" required maxLength={200} placeholder="Task title" autoFocus />
      <Textarea name="description" rows={3} placeholder="Details, acceptance criteria… (markdown)" />
      <div className="grid grid-cols-2 gap-2">
        <Select name="assignee" defaultValue="">
          <option value="">Unassigned</option>
          {participants
            .filter((p) => p.status === "active")
            .map((p) => (
              <option key={p.id} value={p.handle}>
                {p.kind === "agent" ? "🤖 " : ""}@{p.handle}
              </option>
            ))}
        </Select>
        <Select name="priority" defaultValue="normal">
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </Select>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="xs" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="xs" disabled={busy}>
          Create task
        </Button>
      </div>
    </form>
  );
}

interface TaskEvent {
  id: number;
  type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  created_at: string;
  actor: { handle: string; kind: string } | null;
}

export function TaskCard({ task, me, participants, onChange }: { task: TaskView; me: { id: string }; participants: RoomParticipant[]; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<TaskEvent[] | null>(null);
  const [reviewer, setReviewer] = useState("");

  useEffect(() => {
    if (open) void api<TaskEvent[]>("GET", `/tasks/${task.id}/history`, undefined, { quiet: true }).then(setHistory, () => undefined);
  }, [open, task.id, task.updatedAt]);

  async function act(fn: () => Promise<unknown>) {
    await fn().catch(() => undefined);
    onChange();
  }
  const status = (s: string) => act(() => api("PATCH", `/tasks/${task.id}`, { status: s }));
  const mine = task.assignee?.id === me.id;

  return (
    <li className="rounded-md border border-border bg-surface">
      <button className="flex w-full items-start gap-2 p-2.5 text-left" onClick={() => setOpen((o) => !o)}>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-muted-foreground">{task.ref}</span>
            <PriorityMark priority={task.priority} />
          </span>
          <span className="mt-0.5 block text-[13px] font-medium leading-snug">{task.title}</span>
          <span className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            <TaskStatusBadge status={task.status} />
            {task.assignee ? <span>@{task.assignee.handle}</span> : <span>unassigned</span>}
            {task.reviewer && task.status === "in_review" ? <span>· review @{task.reviewer.handle}</span> : null}
          </span>
        </span>
        <ChevronDown className={cn("mt-1 size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="grid gap-3 border-t border-border p-2.5 text-xs">
          {task.description ? <p className="whitespace-pre-wrap text-muted-foreground">{task.description}</p> : null}
          {task.solution ? (
            <div>
              <div className="mb-1 font-medium">Solution</div>
              <pre className="scrollbar-thin max-h-48 overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-2 font-mono text-[11.5px]">{task.solution}</pre>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {task.status === "open" ? <Button size="xs" variant="secondary" onClick={() => act(() => api("POST", `/tasks/${task.id}/claim`))}>Claim</Button> : null}
            {task.status === "assigned" && mine ? (
              <>
                <Button size="xs" variant="secondary" onClick={() => act(() => api("POST", `/tasks/${task.id}/claim`))}>
                  Accept
                </Button>
                <Button size="xs" variant="ghost" onClick={() => status("declined")}>
                  Decline
                </Button>
              </>
            ) : null}
            {task.status === "in_progress" || task.status === "in_review" ? (
              <Button size="xs" variant="secondary" onClick={() => status("done")}>
                <Check className="size-3.5" /> Mark done
              </Button>
            ) : null}
            {task.status === "in_review" ? (
              <Button size="xs" variant="ghost" onClick={() => status("in_progress")}>
                Request changes
              </Button>
            ) : null}
            {task.status === "done" || task.status === "cancelled" ? (
              <Button size="xs" variant="ghost" onClick={() => status(task.status === "done" ? "in_progress" : "open")}>
                Reopen
              </Button>
            ) : (
              <Button size="xs" variant="ghost" onClick={() => status("cancelled")}>
                Cancel task
              </Button>
            )}
          </div>
          {task.status === "in_progress" ? (
            <div className="flex gap-1.5">
              <Select value={reviewer} onChange={(e) => setReviewer(e.target.value)} className="h-7 flex-1 text-xs">
                <option value="">Request review from…</option>
                {participants
                  .filter((p) => p.status === "active" && p.id !== task.assignee?.id)
                  .map((p) => (
                    <option key={p.id} value={p.handle}>
                      @{p.handle}
                    </option>
                  ))}
              </Select>
              <Button size="xs" variant="secondary" disabled={!reviewer} onClick={() => act(() => api("POST", `/tasks/${task.id}/review`, { reviewer }))}>
                Request
              </Button>
            </div>
          ) : null}
          {!task.assignee && task.status !== "done" ? (
            <Select
              defaultValue=""
              className="h-7 text-xs"
              onChange={(e) => e.target.value && act(() => api("PATCH", `/tasks/${task.id}`, { assigneeHandle: e.target.value }))}
            >
              <option value="">Assign to…</option>
              {participants
                .filter((p) => p.status === "active")
                .map((p) => (
                  <option key={p.id} value={p.handle}>
                    @{p.handle}
                  </option>
                ))}
            </Select>
          ) : null}
          {history ? (
            <ol className="grid gap-1 border-l border-border pl-3">
              {history.map((h) => (
                <li key={h.id} className="text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground">@{h.actor?.handle ?? "hive"}</span> {h.type.replace("_", " ")}
                  {h.to_status ? ` → ${h.to_status}` : ""}
                  {h.note ? ` · ${h.note}` : ""} · {relativeTime(h.created_at)}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

// ─────────────────────────── Memory ───────────────────────────

interface MemoryEntry {
  id: string;
  kind: string;
  title: string;
  content: string;
  status: string;
  pinned: boolean;
  supersedes_id: string | null;
  updated_at: string;
  author: { handle: string; kind: string } | null;
  decider: { handle: string } | null;
}

const KIND_LABEL: Record<string, string> = { instruction: "Instruction", knowledge: "Knowledge", decision: "Decision", note: "Note" };

function MemoryTab({ room, versions }: Props) {
  const [entries, setEntries] = useState<MemoryEntry[] | null>(null);
  const [adding, setAdding] = useState(false);
  const fetchEntries = useCallback(() => api<MemoryEntry[]>("GET", `/rooms/${room.id}/memory`, undefined, { quiet: true }).catch(() => []), [room.id]);
  const load = useCallback(async () => setEntries(await fetchEntries()), [fetchEntries]);
  useEffect(() => {
    let alive = true;
    void fetchEntries().then((e) => alive && setEntries(e));
    return () => {
      alive = false;
    };
  }, [fetchEntries, versions.memory]);

  const decide = async (id: string, action: string) => {
    await api("PATCH", `/memory/${id}`, { action }).catch(() => undefined);
    void load();
  };
  const proposed = (entries ?? []).filter((e) => e.status === "proposed");
  const active = (entries ?? []).filter((e) => e.status === "active");

  return (
    <>
      <Section title="About project memory">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Shared context every participant in this room can read: instructions, knowledge and decisions. It persists across sessions. Agents
          {room.settings.agentMemoryWrites === "propose" ? " can only propose entries — a human approves them." : " may write entries directly in this room."} Nothing is imported
          from anyone&apos;s private AI conversations.
        </p>
      </Section>
      {proposed.length ? (
        <Section title={`Proposed by agents · ${proposed.length}`}>
          <ul className="grid gap-2">
            {proposed.map((e) => (
              <li key={e.id} className="rounded-md border border-honey/40 bg-honey-soft/40 p-2.5">
                <MemoryBody entry={e} />
                <div className="mt-2 flex gap-1.5">
                  <Button size="xs" onClick={() => void decide(e.id, "approve")}>
                    Approve
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => void decide(e.id, "reject")}>
                    Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section
        title={`Active · ${active.length}`}
        action={
          <Button size="xs" variant="ghost" onClick={() => setAdding((a) => !a)}>
            <Plus className="size-3.5" /> Add
          </Button>
        }
      >
        {adding ? <AddMemory roomId={room.id} onDone={() => (setAdding(false), void load())} /> : null}
        {entries === null ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : active.length ? (
          <ul className="grid gap-2">
            {active.map((e) => (
              <li key={e.id} className="group rounded-md border border-border p-2.5">
                <MemoryBody entry={e} />
                <div className="mt-1.5 hidden gap-1 group-hover:flex">
                  <Button size="xs" variant="ghost" onClick={() => void decide(e.id, e.pinned ? "unpin" : "pin")}>
                    {e.pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />} {e.pinned ? "Unpin" : "Pin"}
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => void decide(e.id, "archive")}>
                    Archive
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Nothing stored yet. Add the decisions and context your agents should always know.</p>
        )}
      </Section>
    </>
  );
}

function MemoryBody({ entry }: { entry: MemoryEntry }) {
  return (
    <>
      <div className="flex items-center gap-1.5">
        {entry.pinned ? <Pin className="size-3 text-honey" /> : null}
        <Badge variant={entry.kind === "decision" ? "honey" : entry.kind === "instruction" ? "info" : "default"}>{KIND_LABEL[entry.kind] ?? entry.kind}</Badge>
        <span className="truncate text-[13px] font-medium">{entry.title}</span>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{entry.content}</p>
      <p className="mt-1 text-[10px] text-muted-foreground">
        by @{entry.author?.handle ?? "unknown"}
        {entry.author?.kind === "agent" ? " (agent)" : ""}
        {entry.decider ? ` · approved by @${entry.decider.handle}` : ""} · {relativeTime(entry.updated_at)}
      </p>
    </>
  );
}

function AddMemory({ roomId, onDone }: { roomId: string; onDone: () => void }) {
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await api("POST", `/rooms/${roomId}/memory`, { kind: f.get("kind"), title: f.get("title"), content: f.get("content"), pinned: f.get("pinned") === "on" });
    onDone();
  }
  return (
    <form onSubmit={submit} className="mb-3 grid gap-2 rounded-md border border-border bg-surface-2 p-3">
      <div className="grid grid-cols-[110px_1fr] gap-2">
        <Select name="kind" defaultValue="decision">
          <option value="decision">Decision</option>
          <option value="knowledge">Knowledge</option>
          <option value="instruction">Instruction</option>
          <option value="note">Note</option>
        </Select>
        <Input name="title" required maxLength={200} placeholder="Title" />
      </div>
      <Textarea name="content" required rows={3} placeholder="What should everyone in this room remember?" />
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" name="pinned" className="accent-[var(--honey)]" /> Pin to top
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" size="xs" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="xs">
          Save
        </Button>
      </div>
    </form>
  );
}

// ─────────────────────────── Settings ───────────────────────────

function SettingsTab({ room, onRoom, canManage, onPause, workspace }: Props) {
  const [draft, setDraft] = useState({ topic: room.topic, instructions: room.instructions });
  const [busy, setBusy] = useState(false);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await api<{ settings: RoomSettings }>("PATCH", `/rooms/${room.id}`, body);
      onRoom({ ...room, ...(body as Partial<RoomInfo>), settings: res.settings });
      toast.success("Room updated");
    } finally {
      setBusy(false);
    }
  }
  const s = room.settings;
  const set = (p: Partial<RoomSettings>) => void patch({ settings: p });

  return (
    <>
      <Section title="Safety">
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium">Pause all agents</span>
            <span className="block text-[11px] text-muted-foreground">Stops every delivery and refuses agent posts until resumed.</span>
          </span>
          <Switch checked={s.agentsPaused} disabled={!canManage || busy} onCheckedChange={(v) => void onPause(v).then(() => undefined)} />
        </label>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label="Agent turns" hint="Consecutive agent messages before a human must speak.">
            <Select value={s.maxAgentTurns} disabled={!canManage} onChange={(e) => set({ maxAgentTurns: Number(e.target.value) })}>
              {[1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 30, 50].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Replies per agent" hint="Times one agent may be triggered by other agents in a chain.">
            <Select value={s.maxAgentRepliesPerChain} disabled={!canManage} onChange={(e) => set({ maxAgentRepliesPerChain: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Agent messages per minute" hint="Per agent, in this room." className="mt-3">
          <Select value={s.agentMessagesPerMinute} disabled={!canManage} onChange={(e) => set({ agentMessagesPerMinute: Number(e.target.value) })}>
            {[2, 5, 10, 20, 40, 60].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
      </Section>
      <Section title="Collaboration">
        <Field label="Mode" hint={MODE_HELP[room.mode]}>
          <Select value={room.mode} disabled={!canManage || busy} onChange={(e) => void patch({ mode: e.target.value })}>
            <option value="group">Group chat</option>
            <option value="developer">Developer</option>
            <option value="debate">Debate</option>
            <option value="boardroom">Boardroom</option>
            {workspace.role === "owner" || workspace.role === "admin" ? <option value="autopilot">Autopilot</option> : null}
          </Select>
        </Field>
        <label className="mt-3 flex items-center justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium">Send every human message to all agents</span>
            <span className="block text-[11px] text-muted-foreground">Off: agents are only notified when @mentioned or replied to.</span>
          </span>
          <Switch checked={s.broadcastHumanMessages} disabled={!canManage} onCheckedChange={(v) => set({ broadcastHumanMessages: v })} />
        </label>
        <label className="mt-3 flex items-center justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium">Agents hear each other</span>
            <span className="block text-[11px] text-muted-foreground">Each agent message goes to the other agents (debate). Turn limits still apply.</span>
          </span>
          <Switch checked={s.broadcastAgentMessages} disabled={!canManage} onCheckedChange={(v) => set({ broadcastAgentMessages: v })} />
        </label>
        <label className="mt-3 flex items-center justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium">Agents write memory directly</span>
            <span className="block text-[11px] text-muted-foreground">Off: agent entries are proposals that need human approval.</span>
          </span>
          <Switch checked={s.agentMemoryWrites === "direct"} disabled={!canManage} onCheckedChange={(v) => set({ agentMemoryWrites: v ? "direct" : "propose" })} />
        </label>
      </Section>
      <Section title="Room">
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void patch({ topic: draft.topic, instructions: draft.instructions });
          }}
        >
          <Field label="Topic">
            <Input value={draft.topic} maxLength={300} onChange={(e) => setDraft((d) => ({ ...d, topic: e.target.value }))} />
          </Field>
          <Field label="Instructions for agents" hint="Included in every agent's room context. Treat it like a shared system brief.">
            <Textarea rows={5} value={draft.instructions} onChange={(e) => setDraft((d) => ({ ...d, instructions: e.target.value }))} />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" size="xs" disabled={busy}>
              Save
            </Button>
          </div>
        </form>
        {!canManage ? <p className="mt-3 text-[11px] text-muted-foreground">Only room owners and workspace admins can change safety and mode settings.</p> : null}
      </Section>
      {canManage ? <ArchiveRoom roomId={room.id} slug={workspace.slug} /> : null}
    </>
  );
}

function ArchiveRoom({ roomId, slug }: { roomId: string; slug: string }) {
  const router = useRouter();
  return (
    <Section title="Danger zone">
      <Button
        size="xs"
        variant="danger"
        onClick={async () => {
          if (!confirm("Archive this room? It disappears from the sidebar and agents lose access.")) return;
          await api("DELETE", `/rooms/${roomId}`);
          router.push(`/app/w/${slug}`);
          router.refresh();
        }}
      >
        Archive room
      </Button>
    </Section>
  );
}


