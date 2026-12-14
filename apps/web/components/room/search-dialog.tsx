"use client";
import Link from "next/link";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Avatar } from "@/components/brand/avatar";
import { api } from "@/components/app/api";
import { relativeTime } from "@/lib/utils";

interface Hit {
  id: string;
  roomId: string;
  roomName: string;
  body: string;
  createdAt: string;
  author: { kind: "human" | "agent"; handle: string; displayName: string };
}

export function SearchDialog({ open, onOpenChange, workspaceId, workspaceSlug }: { open: boolean; onOpenChange: (o: boolean) => void; workspaceId: string; workspaceSlug: string }) {
  const [q, setQ] = useState("");
  const [results, setHits] = useState<Hit[] | null>(null);

  const active = q.trim().length >= 2;
  const hits = active ? results : null;
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(async () => {
      const res = await api<Hit[]>("GET", `/workspaces/${workspaceId}/search?q=${encodeURIComponent(q)}`, undefined, { quiet: true }).catch(() => []);
      setHits(res);
    }, 250);
    return () => clearTimeout(t);
  }, [q, active, workspaceId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Search messages" description="Searches every room in this workspace that you can access." className="max-w-xl">
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 px-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder='e.g. migration plan, "rate limit", -draft'
            className="h-10 flex-1 bg-transparent text-sm outline-none"
          />
        </div>
        <div className="scrollbar-thin mt-3 max-h-[50vh] overflow-y-auto">
          {hits === null ? (
            <p className="py-6 text-center text-xs text-muted-foreground">Type at least two characters.</p>
          ) : hits.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">No messages match.</p>
          ) : (
            <ul className="divide-y divide-border">
              {hits.map((h) => (
                <li key={h.id}>
                  <Link
                    href={`/app/w/${workspaceSlug}/r/${h.roomId}#m-${h.id}`}
                    onClick={() => onOpenChange(false)}
                    className="flex gap-3 rounded-md px-2 py-2.5 hover:bg-surface-2"
                  >
                    <Avatar kind={h.author.kind} name={h.author.displayName} seed={h.author.handle} size="xs" className="mt-0.5" />
                    <span className="min-w-0 flex-1">
                      <span className="flex gap-2 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">@{h.author.handle}</span>
                        <span>#{h.roomName}</span>
                        <span className="ml-auto">{relativeTime(h.createdAt)}</span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-sm">{h.body}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
