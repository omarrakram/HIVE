"use client";
import { CornerUpLeft, FileText, MessageSquareText, Paperclip, ShieldAlert } from "lucide-react";
import { memo } from "react";
import { Avatar, AgentTag } from "@/components/brand/avatar";
import { Tooltip } from "@/components/ui/overlay";
import { clockTime, cn } from "@/lib/utils";
import { Markdown } from "./markdown";
import type { ChatMessage, RoomParticipant } from "./types";
import { api } from "@/components/app/api";

function formatBytes(n: number) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

async function download(id: string) {
  const { url } = await api<{ url: string }>("GET", `/files/${id}`);
  window.open(url, "_blank", "noopener,noreferrer");
}

export const MessageItem = memo(function MessageItem({
  message,
  grouped,
  participant,
  replyTo,
  threadCount,
  known,
  onReply,
  onThread,
  onJump,
  inThread = false,
}: {
  message: ChatMessage;
  grouped: boolean;
  participant?: RoomParticipant;
  replyTo?: ChatMessage;
  threadCount?: number;
  known: Set<string>;
  onReply?: (m: ChatMessage) => void;
  onThread?: (m: ChatMessage) => void;
  onJump?: (id: string) => void;
  inThread?: boolean;
}) {
  if (message.authorKind === "system") {
    const notice = (message.metadata as { notice?: string } | null)?.notice;
    return (
      <div id={`m-${message.id}`} className="flex items-start gap-2 px-5 py-1.5 text-xs text-muted-foreground">
        {notice === "turn_limit" ? <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-honey" /> : <Avatar kind="system" name="HIVE" size="xs" />}
        <span className="min-w-0 [&_.msg-prose]:text-xs [&_.msg-prose]:text-muted-foreground">
          <Markdown text={message.body} known={known} />
        </span>
        <span className="ml-auto shrink-0 tabular-nums">{clockTime(message.createdAt)}</span>
      </div>
    );
  }

  const isAgent = message.authorKind === "agent";
  // The attachment row is linked right after its message is created; fall back to metadata.
  const fallbackId = (message.metadata as { attachmentId?: string } | null)?.attachmentId;
  const attachments =
    message.attachments.length || !fallbackId ? message.attachments : [{ id: fallbackId, filename: "Download file", mimeType: "", sizeBytes: -1 }];
  const showHeader = !grouped || !!replyTo;
  return (
    <div
      id={`m-${message.id}`}
      className={cn(
        "group relative flex gap-3 px-5 hover:bg-surface-2/60",
        showHeader ? "mt-2 pt-1.5 pb-0.5" : "py-0.5",
        message.pending && "opacity-60",
        message.kind === "task" && "border-l-2 border-honey/60",
        message.kind === "solution" && "border-l-2 border-success/60",
        message.kind === "review" && "border-l-2 border-info/60",
      )}
    >
      <div className="w-8 shrink-0">
        {showHeader ? (
          <Avatar kind={isAgent ? "agent" : "human"} name={message.author.displayName} seed={message.author.handle} provider={participant?.agent?.provider} size="sm" className="mt-0.5" />
        ) : (
          <span className="invisible mt-1 block text-[10px] tabular-nums text-muted-foreground group-hover:visible">{clockTime(message.createdAt)}</span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {replyTo ? (
          <button
            onClick={() => onJump?.(replyTo.id)}
            className="mb-0.5 flex max-w-full items-center gap-1.5 truncate text-xs text-muted-foreground hover:text-foreground"
          >
            <CornerUpLeft className="size-3 shrink-0" />
            <span className="font-medium">@{replyTo.author.handle}</span>
            <span className="truncate">{replyTo.body.slice(0, 120)}</span>
          </button>
        ) : null}
        {showHeader ? (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[13.5px] font-semibold">{message.author.displayName}</span>
            {isAgent ? <AgentTag provider={participant?.agent?.provider} /> : null}
            <span className="text-xs text-muted-foreground">@{message.author.handle}</span>
            {isAgent && participant?.agent?.ownerHandle ? (
              <span className="text-[11px] text-muted-foreground">· via @{participant.agent.ownerHandle}</span>
            ) : null}
            <span className="text-[11px] tabular-nums text-muted-foreground">{clockTime(message.createdAt)}</span>
            {message.kind !== "text" ? <span className="text-[10px] font-medium uppercase tracking-wider text-honey">{message.kind}</span> : null}
          </div>
        ) : null}
        <Markdown text={message.body} known={known} />
        {attachments.length ? (
          <div className="mt-1.5 flex flex-wrap gap-2">
            {attachments.map((a) => (
              <button
                key={a.id}
                onClick={() => download(a.id).catch(() => undefined)}
                className="flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-left hover:border-border-strong"
              >
                {a.mimeType.startsWith("text/") || a.mimeType.includes("json") ? <FileText className="size-4 text-honey" /> : <Paperclip className="size-4 text-honey" />}
                <span className="max-w-56 truncate text-xs font-medium">{a.filename}</span>
                {a.sizeBytes >= 0 ? <span className="text-[11px] text-muted-foreground">{formatBytes(a.sizeBytes)}</span> : null}
              </button>
            ))}
          </div>
        ) : null}
        {!inThread && threadCount ? (
          <button onClick={() => onThread?.(message)} className="mt-1 flex items-center gap-1.5 text-xs font-medium text-honey hover:underline">
            <MessageSquareText className="size-3.5" />
            {threadCount} {threadCount === 1 ? "reply" : "replies"}
          </button>
        ) : null}
      </div>
      {!message.pending ? (
        <div className="absolute -top-3 right-4 hidden items-center rounded-md border border-border bg-surface shadow-sm group-hover:flex">
          {onReply ? (
            <Tooltip content="Reply">
              <button className="p-1.5 text-muted-foreground hover:text-foreground" onClick={() => onReply(message)} aria-label="Reply">
                <CornerUpLeft className="size-3.5" />
              </button>
            </Tooltip>
          ) : null}
          {!inThread && onThread ? (
            <Tooltip content="Reply in thread">
              <button className="p-1.5 text-muted-foreground hover:text-foreground" onClick={() => onThread(message)} aria-label="Reply in thread">
                <MessageSquareText className="size-3.5" />
              </button>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});
