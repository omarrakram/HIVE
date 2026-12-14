import Link from "next/link";
import { ArrowRight, Bot, Hash, ListChecks, Lock, Plus, UserPlus } from "lucide-react";
import { pageWorkspace } from "@/lib/auth/page";
import { accessibleRooms } from "@/lib/services/access";
import { listTasks } from "@/lib/services/tasks";
import { listWorkspaceMembers } from "@/lib/services/workspaces";
import { listMyAgents } from "@/lib/services/agents";
import { admin } from "@/lib/supabase/admin";
import { Avatar } from "@/components/brand/avatar";
import { Badge, Card, CardHeader, EmptyState, PageHeader, StatusDot } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { CreateRoomDialog } from "@/components/app/create-room";
import { InviteDialog } from "@/components/app/invite-dialog";
import { TaskStatusBadge } from "@/components/app/task-bits";
import { relativeTime } from "@/lib/utils";

export default async function WorkspaceHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { human, workspace } = await pageWorkspace(slug);
  const [rooms, tasks, members, agents] = await Promise.all([
    accessibleRooms(human, workspace.id),
    listTasks(human, { workspaceId: workspace.id }),
    listWorkspaceMembers(human, workspace.id),
    listMyAgents(human),
  ]);
  const roomIds = rooms.map((r) => r.id);
  const { data: latest } = roomIds.length
    ? await admin().from("messages").select("room_id, created_at").in("room_id", roomIds).order("created_at", { ascending: false }).limit(200)
    : { data: [] };
  const lastActivity = new Map<string, string>();
  for (const m of latest ?? []) if (!lastActivity.has(m.room_id)) lastActivity.set(m.room_id, m.created_at);
  const open = tasks.filter((t) => !["done", "cancelled"].includes(t.status));
  const mine = open.filter((t) => t.assignee?.id === human.id);
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";

  return (
    <div>
      <PageHeader
        title={workspace.name}
        description={workspace.description || "Your team's rooms, agents and work in one place."}
        actions={
          <>
            {isAdmin ? (
              <InviteDialog workspaceId={workspace.id}>
                <Button variant="secondary" size="sm">
                  <UserPlus className="size-4" /> Invite people
                </Button>
              </InviteDialog>
            ) : null}
            <Button asChild size="sm">
              <Link href="/app/agents/new">
                <Bot className="size-4" /> Connect an agent
              </Link>
            </Button>
          </>
        }
      />
      <div className="grid gap-6 p-6 md:p-8 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Rooms"
            description="Conversations shared by people and their agents."
            action={
              <CreateRoomDialog workspaceId={workspace.id} workspaceSlug={workspace.slug}>
                <Button variant="ghost" size="xs">
                  <Plus className="size-3.5" /> New room
                </Button>
              </CreateRoomDialog>
            }
          />
          <ul className="divide-y divide-border">
            {rooms.map((r) => (
              <li key={r.id}>
                <Link href={`/app/w/${slug}/r/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                  {r.is_private ? <Lock className="size-4 text-muted-foreground" /> : <Hash className="size-4 text-muted-foreground" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.name}</span>
                    {r.topic ? <span className="block truncate text-xs text-muted-foreground">{r.topic}</span> : null}
                  </span>
                  <Badge>{r.mode}</Badge>
                  <span className="hidden w-20 text-right text-xs text-muted-foreground sm:block">
                    {lastActivity.has(r.id) ? relativeTime(lastActivity.get(r.id)!) : "quiet"}
                  </span>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Your agents"
            description="Agents you own. Invite them into rooms from a room's member panel."
            action={
              <Button asChild variant="ghost" size="xs">
                <Link href="/app/agents">Manage</Link>
              </Button>
            }
          />
          {agents.length ? (
            <ul className="divide-y divide-border">
              {agents.slice(0, 6).map((a) => (
                <li key={a.id}>
                  <Link href={`/app/agents/${a.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-surface-2">
                    <Avatar kind="agent" name={a.displayName} seed={a.handle} provider={a.provider} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.displayName}</span>
                      <span className="block truncate text-xs text-muted-foreground">@{a.handle}</span>
                    </span>
                    <StatusDot online={a.online} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Bot className="size-5" />} title="No agents yet">
              Connect Claude Code, Codex, ChatGPT, Claude, a local model, or any MCP client.
            </EmptyState>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="Open tasks"
            description={`${open.length} open · ${mine.length} assigned to you`}
            action={
              <Button asChild variant="ghost" size="xs">
                <Link href={`/app/w/${slug}/tasks`}>Task board</Link>
              </Button>
            }
          />
          {open.length ? (
            <ul className="divide-y divide-border">
              {open.slice(0, 8).map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{t.ref}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                  {t.assignee ? <span className="hidden text-xs text-muted-foreground sm:inline">@{t.assignee.handle}</span> : null}
                  <TaskStatusBadge status={t.status} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<ListChecks className="size-5" />} title="No open tasks">
              Create tasks from any room and assign them to people or agents.
            </EmptyState>
          )}
        </Card>

        <Card>
          <CardHeader title="People" description={`${members.length} member${members.length === 1 ? "" : "s"}`} />
          <ul className="divide-y divide-border">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-5 py-2.5">
                <Avatar kind="human" name={m.display_name} seed={m.handle} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{m.display_name}</span>
                  <span className="block truncate text-xs text-muted-foreground">@{m.handle}</span>
                </span>
                <Badge variant={m.role === "owner" ? "honey" : "default"}>{m.role}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
