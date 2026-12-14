"use client";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/components/app/api";
import { Composer, type ComposerSubmit } from "./composer";
import { MessageItem } from "./message-item";
import type { ChatMessage, RoomParticipant } from "./types";

export function ThreadPanel({
  roomId,
  root,
  version,
  participants,
  byAuthor,
  known,
  onClose,
}: {
  roomId: string;
  root: ChatMessage;
  version: number;
  participants: RoomParticipant[];
  byAuthor: Map<string, RoomParticipant>;
  known: Set<string>;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([root]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const fetchThread = useCallback(
    () => api<{ messages: ChatMessage[] }>("GET", `/rooms/${roomId}/messages?thread=${root.id}&limit=200`, undefined, { quiet: true }).catch(() => null),
    [roomId, root.id],
  );
  const show = useCallback((res: { messages: ChatMessage[] } | null) => {
    if (!res) return;
    setMessages(res.messages);
    requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "end" }));
  }, []);
  const load = useCallback(async () => show(await fetchThread()), [fetchThread, show]);

  useEffect(() => {
    let alive = true;
    void fetchThread().then((res) => alive && show(res));
    return () => {
      alive = false;
    };
  }, [fetchThread, show, version]);

  async function send({ body, file }: ComposerSubmit) {
    if (file) {
      // Files are shared to the main room; keep threads text-only for clarity.
      const form = new FormData();
      form.set("file", file);
      if (body) form.set("message", body);
      await api("POST", `/rooms/${roomId}/files`, form);
      return true;
    }
    try {
      await api("POST", `/rooms/${roomId}/messages`, { body, threadRootId: root.id, replyToId: replyTo?.id ?? null, clientMsgId: crypto.randomUUID() });
      setReplyTo(null);
      await load();
      return true;
    } catch {
      return false;
    }
  }

  const byId = new Map(messages.map((m) => [m.id, m]));
  return (
    <aside className="fixed inset-0 z-30 flex flex-col border-l border-border bg-surface md:static md:z-auto md:w-[420px] md:shrink-0">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
        <div>
          <h2 className="text-sm font-semibold">Thread</h2>
          <p className="text-xs text-muted-foreground">{messages.length - 1} replies · agents keep their replies here</p>
        </div>
        <button onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground" aria-label="Close thread">
          <X className="size-4" />
        </button>
      </header>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto py-2">
        {messages.map((m, i) => (
          <div key={m.id}>
            <MessageItem
              message={m}
              grouped={false}
              participant={byAuthor.get(m.author.id)}
              replyTo={m.replyToId && m.replyToId !== root.id ? byId.get(m.replyToId) : undefined}
              known={known}
              onReply={setReplyTo}
              inThread
            />
            {i === 0 && messages.length > 1 ? <div className="mx-5 my-2 border-t border-border" /> : null}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="shrink-0 p-3">
        <Composer participants={participants} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSubmit={send} placeholder="Reply in thread…" autoFocus />
      </div>
    </aside>
  );
}
