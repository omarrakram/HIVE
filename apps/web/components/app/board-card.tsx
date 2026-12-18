"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, Link2 } from "lucide-react";
import { TASK_TRANSITIONS, type TaskStatus } from "@hive/protocol";
import { api } from "./api";
import { PriorityMark, TASK_STATUS_LABEL } from "./task-bits";

export function BoardCard({
  task,
  roomName,
  href,
}: {
  task: { id: string; ref: string; title: string; status: string; priority: string; assignee: string | null; assigneeKind: string | null; dependsOn: number };
  roomName: string;
  href: string;
}) {
  const router = useRouter();
  const next = TASK_TRANSITIONS[task.status as TaskStatus] ?? [];
  return (
    <article className="rounded-md border border-border bg-surface p-3 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[11px] text-muted-foreground">{task.ref}</span>
        <PriorityMark priority={task.priority} />
      </div>
      <Link href={href} className="mt-1 block text-[13px] font-medium leading-snug hover:text-honey">
        {task.title}
      </Link>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>#{roomName}</span>
        {task.assignee ? (
          <span className="flex items-center gap-1">
            · {task.assigneeKind === "agent" ? <Bot className="size-3 text-honey" /> : null}@{task.assignee}
          </span>
        ) : (
          <span>· unassigned</span>
        )}
        {task.dependsOn ? (
          <span className="ml-auto flex items-center gap-0.5" title="Has dependencies">
            <Link2 className="size-3" />
            {task.dependsOn}
          </span>
        ) : null}
      </div>
      {next.length ? (
        <select
          aria-label="Move task"
          className="mt-2 h-7 w-full rounded border border-border bg-surface-2 px-1.5 text-[11px] text-muted-foreground"
          value=""
          onChange={async (e) => {
            if (!e.target.value) return;
            await api("PATCH", `/tasks/${task.id}`, { status: e.target.value }).catch(() => undefined);
            router.refresh();
          }}
        >
          <option value="">Move to…</option>
          {next
            .filter((s) => s !== "declined")
            .map((s) => (
              <option key={s} value={s}>
                {TASK_STATUS_LABEL[s] ?? s}
              </option>
            ))}
        </select>
      ) : null}
    </article>
  );
}
