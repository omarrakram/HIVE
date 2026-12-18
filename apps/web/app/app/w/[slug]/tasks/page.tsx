import Link from "next/link";
import { pageWorkspace } from "@/lib/auth/page";
import { listTasks } from "@/lib/services/tasks";
import { accessibleRooms } from "@/lib/services/access";
import { PageHeader } from "@/components/ui/misc";
import { BoardCard } from "@/components/app/board-card";
import { TASK_STATUS_LABEL } from "@/components/app/task-bits";

export const dynamic = "force-dynamic";

const COLUMNS = ["open", "assigned", "in_progress", "in_review", "done"] as const;

export default async function TaskBoard({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ mine?: string }> }) {
  const { slug } = await params;
  const { mine } = await searchParams;
  const { human, workspace } = await pageWorkspace(slug);
  const [tasks, rooms] = await Promise.all([listTasks(human, { workspaceId: workspace.id }), accessibleRooms(human, workspace.id)]);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));
  const visible = tasks.filter((t) => (mine ? t.assignee?.id === human.id || t.reviewer?.id === human.id : true));
  const byStatus = (s: string) => visible.filter((t) => (s === "open" ? t.status === "open" || t.status === "declined" : t.status === s));

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Tasks"
        description="Work delegated across people and agents in every room you can access."
        actions={
          <div className="flex rounded-md border border-border p-0.5 text-xs">
            <Link href={`/app/w/${slug}/tasks`} className={`rounded px-2.5 py-1 ${!mine ? "bg-surface-3 font-medium" : "text-muted-foreground"}`}>
              All
            </Link>
            <Link href={`/app/w/${slug}/tasks?mine=1`} className={`rounded px-2.5 py-1 ${mine ? "bg-surface-3 font-medium" : "text-muted-foreground"}`}>
              Mine
            </Link>
          </div>
        }
      />
      <div className="scrollbar-thin flex min-h-0 flex-1 gap-4 overflow-x-auto p-6 md:p-8">
        {COLUMNS.map((col) => {
          const items = byStatus(col);
          return (
            <section key={col} className="flex w-72 shrink-0 flex-col rounded-lg border border-border bg-surface/60">
              <header className="flex items-center justify-between px-3 py-2.5">
                <h2 className="text-[13px] font-medium">{TASK_STATUS_LABEL[col]}</h2>
                <span className="text-xs text-muted-foreground">{items.length}</span>
              </header>
              <div className="scrollbar-thin grid min-h-0 content-start gap-2 overflow-y-auto px-2 pb-2">
                {items.map((t) => (
                  <BoardCard
                    key={t.id}
                    task={{ id: t.id, ref: t.ref, title: t.title, status: t.status, priority: t.priority, assignee: t.assignee?.handle ?? null, assigneeKind: t.assignee?.kind ?? null, dependsOn: t.dependsOn.length }}
                    roomName={roomName.get(t.roomId) ?? "room"}
                    href={`/app/w/${slug}/r/${t.roomId}`}
                  />
                ))}
                {!items.length ? <p className="px-1 py-6 text-center text-xs text-muted-foreground">Nothing here</p> : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
