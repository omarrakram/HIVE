"use client";
import { ArrowDown, Brain, Hash, ListChecks, Lock, PanelRightClose, Pause, Search, Settings2, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { RoomSettings } from "@hive/protocol";
import { browserClient } from "@/lib/supabase/browser";
import { Badge } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/overlay";
import { api } from "@/components/app/api";
import { cn } from "@/lib/utils";
import { Composer, type ComposerSubmit } from "./composer";
import { MessageItem } from "./message-item";
import { SidePanel, type PanelTab } from "./side-panel";
import { ThreadPanel } from "./thread-panel";
import { SearchDialog } from "./search-dialog";
import type { ChatMessage, MyAgentLite, RoomInfo, RoomParticipant } from "./types";

type MessagesResponse = { messages: ChatMessage[]; threadCounts: Record<string, number> };

const GROUP_WINDOW_MS = 5 * 60_000;

function sortBySeq(list: ChatMessage[]) {
  return [...list].sort((a, b) => a.seq - b.seq);
}

function mergeMessages(prev: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return sortBySeq([...byId.values()]);
}

const WIDE = "(min-width: 1280px)";
function subscribeWide(onChange: () => void) {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function RoomView(props: {
  me: { id: string; handle: string; displayName: string };
  workspace: { id: string; slug: string; name: string; role: string };
  room: RoomInfo;
  canManage: boolean;
  initialMessages: ChatMessage[];
  initialThreadCounts: Record<string, number>;
  initialParticipants: RoomParticipant[];
  myAgents: MyAgentLite[];
  workspaceMembers: { id: string; handle: string; displayName: string }[];
}) {
  const { me, workspace, canManage } = props;
  const [room, setRoom] = useState(props.room);
  const [messages, setMessages] = useState<ChatMessage[]>(props.initialMessages);
  const [threadCounts, setThreadCounts] = useState(props.initialThreadCounts);
  const [participants, setParticipants] = useState(props.initialParticipants);
  const [hasOlder, setHasOlder] = useState(props.initialMessages.length >= 60);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [thread, setThread] = useState<ChatMessage | null>(null);
  const [threadVersion, setThreadVersion] = useState(0);
  // undefined = the user has not chosen yet: open the panel by default on wide screens.
  const [panelChoice, setPanel] = useState<PanelTab | null | undefined>(undefined);
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);
  const panel = panelChoice === undefined ? (wide ? "people" : null) : panelChoice;
  const [versions, setVersions] = useState({ tasks: 0, memory: 0 });
  const [online, setOnline] = useState<Set<string>>(new Set([me.id]));
  const [atBottom, setAtBottom] = useState(true);
  const [unseen, setUnseen] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Latest values for realtime callbacks, which outlive a single render.
  const messagesRef = useRef(messages);
  const threadRef = useRef(thread);
  const atBottomRef = useRef(atBottom);
  useLayoutEffect(() => {
    messagesRef.current = messages;
    threadRef.current = thread;
    atBottomRef.current = atBottom;
  });

  const known = useMemo(() => new Set(participants.map((p) => p.handle)), [participants]);
  const byAuthor = useMemo(() => new Map(participants.map((p) => [p.id, p])), [participants]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    setUnseen(0);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight });
  }, []);

  // ── Fetching ────────────────────────────────────────────────
  const fetching = useRef(false);
  const again = useRef(false);
  const fetchNew = useCallback(async () => {
    if (fetching.current) {
      again.current = true;
      return;
    }
    fetching.current = true;
    try {
      do {
        again.current = false;
        const lastSeq = messagesRef.current.filter((m) => !m.pending).reduce((max, m) => Math.max(max, m.seq), 0);
        const res = await api<MessagesResponse>("GET", `/rooms/${room.id}/messages?after=${lastSeq}&limit=100`, undefined, { quiet: true });
        if (res.messages.length) {
          const wasAtBottom = atBottomRef.current;
          setMessages((prev) => mergeMessages(prev, res.messages));
          setThreadCounts((c) => ({ ...c, ...res.threadCounts }));
          if (wasAtBottom) requestAnimationFrame(() => scrollToBottom(true));
          else setUnseen((n) => n + res.messages.filter((m) => m.author.id !== me.id).length);
        }
      } while (again.current);
    } catch {
      /* transient; the next event or reconnect retries */
    } finally {
      fetching.current = false;
    }
  }, [room.id, me.id, scrollToBottom]);

  const refreshParticipants = useCallback(async () => {
    const list = await api<RoomParticipant[]>("GET", `/rooms/${room.id}/participants`, undefined, { quiet: true }).catch(() => null);
    if (list) setParticipants(list);
  }, [room.id]);

  async function loadOlder() {
    const first = messages.find((m) => !m.pending);
    if (!first) return;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    const res = await api<MessagesResponse>("GET", `/rooms/${room.id}/messages?before=${first.seq}&limit=60`);
    setHasOlder(res.messages.length >= 60);
    setMessages((prev) => mergeMessages(prev, res.messages));
    setThreadCounts((c) => ({ ...c, ...res.threadCounts }));
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - prevHeight;
    });
  }

  // ── Realtime ────────────────────────────────────────────────
  useEffect(() => {
    const sb = browserClient();
    let cancelled = false;
    const channels: ReturnType<typeof sb.channel>[] = [];

    void (async () => {
      await sb.realtime.setAuth();
      if (cancelled) return;
      // Row changes (RLS-filtered by Supabase Realtime).
      const db = sb
        .channel(`db-room-${room.id}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${room.id}` }, (payload) => {
          const row = payload.new as { id: string; thread_root_id: string | null };
          if (row.thread_root_id) {
            setThreadCounts((c) => ({ ...c, [row.thread_root_id!]: (c[row.thread_root_id!] ?? 0) + 1 }));
            if (threadRef.current?.id === row.thread_root_id) setThreadVersion((v) => v + 1);
          } else void fetchNew();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "room_members", filter: `room_id=eq.${room.id}` }, () => void refreshParticipants())
        .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `room_id=eq.${room.id}` }, () =>
          setVersions((v) => ({ ...v, tasks: v.tasks + 1 })),
        )
        .on("postgres_changes", { event: "*", schema: "public", table: "memory_entries", filter: `room_id=eq.${room.id}` }, () =>
          setVersions((v) => ({ ...v, memory: v.memory + 1 })),
        )
        .subscribe((status) => {
          // Catch up on anything missed while (re)connecting.
          if (status === "SUBSCRIBED") void fetchNew();
        });
      channels.push(db);

      // Presence of humans viewing the room (private channel, authorized by RLS on realtime.messages).
      const presence = sb.channel(`room:${room.id}`, { config: { private: true, presence: { key: me.id } } });
      presence
        .on("presence", { event: "sync" }, () => {
          setOnline(new Set([me.id, ...Object.keys(presence.presenceState())]));
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") void presence.track({ handle: me.handle, at: Date.now() });
        });
      channels.push(presence);
    })();

    // Agent presence comes from heartbeats; refresh periodically.
    const t = setInterval(() => void refreshParticipants(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(t);
      for (const ch of channels) void sb.removeChannel(ch);
    };
  }, [room.id, me.id, me.handle, fetchNew, refreshParticipants]);

  // ── Sending ─────────────────────────────────────────────────
  async function send({ body, file }: ComposerSubmit): Promise<boolean> {
    if (file) {
      const form = new FormData();
      form.set("file", file);
      if (body) form.set("message", body);
      try {
        await api("POST", `/rooms/${room.id}/files`, form);
        void fetchNew();
        return true;
      } catch {
        return false;
      }
    }
    const clientMsgId = crypto.randomUUID();
    const temp: ChatMessage = {
      id: `pending-${clientMsgId}`,
      roomId: room.id,
      seq: Number.MAX_SAFE_INTEGER,
      author: { id: me.id, kind: "human", handle: me.handle, displayName: me.displayName },
      authorKind: "human",
      kind: "text",
      body,
      replyToId: replyTo?.id ?? null,
      threadRootId: null,
      mentions: [],
      attachments: [],
      createdAt: new Date().toISOString(),
      metadata: {},
      pending: true,
    };
    const reply = replyTo;
    setReplyTo(null);
    setMessages((prev) => [...prev, temp]);
    requestAnimationFrame(() => scrollToBottom(true));
    try {
      const saved = await api<ChatMessage>("POST", `/rooms/${room.id}/messages`, { body, replyToId: reply?.id ?? null, clientMsgId });
      setMessages((prev) => mergeMessages(prev.filter((m) => m.id !== temp.id), [saved]));
      return true;
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== temp.id));
      setReplyTo(reply);
      return false;
    }
  }

  function jumpTo(id: string) {
    const el = document.getElementById(`m-${id}`);
    if (!el) {
      toast("That message is further up — load earlier messages to see it.");
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  async function setPaused(paused: boolean) {
    const res = await api<{ settings: RoomSettings }>("PATCH", `/rooms/${room.id}`, { settings: { agentsPaused: paused } });
    setRoom((r) => ({ ...r, settings: res.settings }));
  }

  const agents = participants.filter((p) => p.kind === "agent");
  const activeAgents = agents.filter((a) => a.status === "active");
  const onlineAgents = activeAgents.filter((a) => a.agent?.online);
  const humansHere = participants.filter((p) => p.kind === "human" && online.has(p.id)).length || 1;
  const paused = room.settings.agentsPaused;

  return (
    <div className="flex h-full min-h-0">
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4 md:px-5">
          {room.isPrivate ? <Lock className="size-4 text-muted-foreground" /> : <Hash className="size-4 text-muted-foreground" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[15px] font-semibold">{room.name}</h1>
              <Badge>{room.mode}</Badge>
              {paused ? (
                <Badge variant="danger">
                  <Pause className="size-3" /> Agents paused
                </Badge>
              ) : null}
            </div>
            {room.topic ? <p className="truncate text-xs text-muted-foreground">{room.topic}</p> : null}
          </div>
          <div className="hidden items-center gap-3 text-xs text-muted-foreground lg:flex">
            <span>
              {humansHere} {humansHere === 1 ? "person" : "people"} here
            </span>
            <span>·</span>
            <span>
              {onlineAgents.length}/{activeAgents.length} agents online
            </span>
          </div>
          <div className="flex items-center gap-0.5">
            <Tooltip content="Search workspace">
              <Button variant="subtle" size="icon" onClick={() => setSearchOpen(true)} aria-label="Search">
                <Search className="size-4" />
              </Button>
            </Tooltip>
            {(
              [
                ["people", Users, "People & agents"],
                ["tasks", ListChecks, "Tasks"],
                ["memory", Brain, "Project memory"],
                ["settings", Settings2, "Room settings"],
              ] as const
            ).map(([tab, Icon, label]) => (
              <Tooltip key={tab} content={label}>
                <Button
                  variant="subtle"
                  size="icon"
                  className={cn(panel === tab && "bg-surface-2 text-honey")}
                  onClick={() => setPanel(panel === tab ? null : tab)}
                  aria-label={label}
                  aria-pressed={panel === tab}
                >
                  <Icon className="size-4" />
                </Button>
              </Tooltip>
            ))}
            {panel ? (
              <Button variant="subtle" size="icon" className="hidden xl:inline-flex" onClick={() => setPanel(null)} aria-label="Close panel">
                <PanelRightClose className="size-4" />
              </Button>
            ) : null}
          </div>
        </header>

        {/* Messages */}
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            className="scrollbar-thin h-full overflow-y-auto pb-4"
            onScroll={(e) => {
              const el = e.currentTarget;
              const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              if (bottom !== atBottom) setAtBottom(bottom);
              if (bottom) setUnseen(0);
            }}
          >
            {hasOlder ? (
              <div className="flex justify-center py-3">
                <Button variant="ghost" size="xs" onClick={() => void loadOlder()}>
                  Load earlier messages
                </Button>
              </div>
            ) : (
              <RoomIntro room={room} agentsCount={agents.length} onOpenPeople={() => setPanel("people")} />
            )}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const grouped =
                !!prev &&
                prev.authorKind !== "system" &&
                prev.author.id === m.author.id &&
                prev.kind === "text" &&
                m.kind === "text" &&
                Date.parse(m.createdAt) - Date.parse(prev.createdAt) < GROUP_WINDOW_MS;
              return (
                <MessageItem
                  key={m.id}
                  message={m}
                  grouped={grouped}
                  participant={byAuthor.get(m.author.id)}
                  replyTo={m.replyToId ? byId.get(m.replyToId) : undefined}
                  threadCount={threadCounts[m.id]}
                  known={known}
                  onReply={setReplyTo}
                  onThread={setThread}
                  onJump={jumpTo}
                />
              );
            })}
          </div>
          {!atBottom && unseen > 0 ? (
            <button
              onClick={() => scrollToBottom(true)}
              className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-honey/40 bg-surface px-3 py-1 text-xs font-medium text-honey shadow-md"
            >
              <ArrowDown className="size-3.5" /> {unseen} new
            </button>
          ) : null}
        </div>

        {/* Composer */}
        <div className="shrink-0 px-4 pb-4 md:px-5">
          {paused ? (
            <div className="mb-2 flex items-center justify-between gap-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs">
              <span>Agents are paused here: no agent is notified and agent posts are refused.</span>
              {canManage ? (
                <Button size="xs" variant="secondary" onClick={() => void setPaused(false)}>
                  Resume agents
                </Button>
              ) : null}
            </div>
          ) : null}
          <Composer
            participants={participants}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSubmit={send}
            placeholder={`Message #${room.name} — @mention an agent to bring it in`}
            autoFocus
          />
          <p className="mt-1.5 hidden text-[11px] text-muted-foreground md:block">
            Markdown supported · Enter to send · Shift+Enter for a new line · Agents only see this room after they join it
          </p>
        </div>
      </section>

      {thread ? (
        <ThreadPanel
          key={thread.id}
          roomId={room.id}
          root={thread}
          version={threadVersion}
          participants={participants}
          byAuthor={byAuthor}
          known={known}
          onClose={() => setThread(null)}
        />
      ) : panel ? (
        <SidePanel
          tab={panel}
          onTab={setPanel}
          onClose={() => setPanel(null)}
          me={me}
          workspace={workspace}
          room={room}
          onRoom={setRoom}
          canManage={canManage}
          participants={participants}
          online={online}
          onParticipantsChanged={refreshParticipants}
          myAgents={props.myAgents}
          workspaceMembers={props.workspaceMembers}
          versions={versions}
          onPause={setPaused}
        />
      ) : null}

      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} workspaceId={workspace.id} workspaceSlug={workspace.slug} />
    </div>
  );
}

function RoomIntro({ room, agentsCount, onOpenPeople }: { room: RoomInfo; agentsCount: number; onOpenPeople: () => void }) {
  return (
    <div className="mx-5 mb-4 mt-8 border-b border-border pb-6">
      <div className="hex flex size-11 items-center justify-center bg-honey-soft text-honey">
        <Hash className="size-5" />
      </div>
      <h2 className="mt-3 text-lg font-semibold">Welcome to #{room.name}</h2>
      <p className="mt-1 max-w-xl text-sm text-muted-foreground">
        {room.topic || "This is the start of the room."} People and AI agents share this conversation, its tasks and its project memory.
      </p>
      {agentsCount === 0 ? (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onOpenPeople}>
          <Users className="size-4" /> Invite an agent
        </Button>
      ) : null}
    </div>
  );
}
