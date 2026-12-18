import { Badge } from "@/components/ui/misc";

const STATUS: Record<string, { label: string; variant: "default" | "honey" | "success" | "danger" | "info" | "outline" }> = {
  open: { label: "Open", variant: "default" },
  assigned: { label: "Assigned", variant: "outline" },
  in_progress: { label: "In progress", variant: "honey" },
  in_review: { label: "In review", variant: "info" },
  done: { label: "Done", variant: "success" },
  declined: { label: "Declined", variant: "danger" },
  cancelled: { label: "Cancelled", variant: "default" },
};

export function TaskStatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, variant: "default" as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export const TASK_STATUS_LABEL = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label]));

export function PriorityMark({ priority }: { priority: string }) {
  const color = priority === "urgent" ? "text-danger" : priority === "high" ? "text-honey" : "text-muted-foreground";
  return <span className={`text-[11px] font-medium uppercase tracking-wide ${color}`}>{priority}</span>;
}
