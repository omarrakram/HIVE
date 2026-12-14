"use client";
import { ArrowUp, Paperclip, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/brand/avatar";
import { cn } from "@/lib/utils";
import type { ChatMessage, RoomParticipant } from "./types";

export interface ComposerSubmit {
  body: string;
  file?: File | null;
}

/**
 * Message input with @mention autocomplete, reply chip and a single file
 * attachment. Enter sends, Shift+Enter adds a newline.
 */
export function Composer({
  participants,
  replyTo,
  onCancelReply,
  onSubmit,
  placeholder,
  disabled,
  autoFocus,
}: {
  participants: RoomParticipant[];
  replyTo?: ChatMessage | null;
  onCancelReply?: () => void;
  onSubmit: (v: ComposerSubmit) => Promise<boolean>;
  placeholder: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [query, setQuery] = useState<{ text: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (replyTo) ref.current?.focus();
  }, [replyTo]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [value]);

  const suggestions = useMemo(() => {
    if (!query) return [];
    const q = query.text.toLowerCase();
    return participants
      .filter((p) => p.status !== "left" && (p.handle.startsWith(q) || p.displayName.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.kind === "agent") - Number(a.kind === "agent"))
      .slice(0, 6);
  }, [query, participants]);

  function detect(text: string, caret: number) {
    const before = text.slice(0, caret);
    const m = before.match(/(?:^|\s)@([a-z0-9_-]{0,31})$/i);
    if (m) {
      setQuery({ text: m[1]!, start: caret - m[1]!.length - 1 });
      setActive(0);
    } else setQuery(null);
  }

  function pick(p: RoomParticipant) {
    if (!query) return;
    const el = ref.current!;
    const caret = el.selectionStart;
    const next = `${value.slice(0, query.start)}@${p.handle} ${value.slice(caret)}`;
    setValue(next);
    setQuery(null);
    requestAnimationFrame(() => {
      const pos = query.start + p.handle.length + 2;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  async function send() {
    const body = value.trim();
    if ((!body && !file) || busy || disabled) return;
    setBusy(true);
    const ok = await onSubmit({ body, file });
    setBusy(false);
    if (ok) {
      setValue("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    }
    ref.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (suggestions.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((a) => (a + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((a) => (a - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(suggestions[active]!);
        return;
      }
      if (e.key === "Escape") {
        setQuery(null);
        return;
      }
    }
    if (e.key === "Escape" && replyTo) onCancelReply?.();
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  return (
    <div className="relative">
      {suggestions.length ? (
        <div className="absolute bottom-full left-0 z-20 mb-2 w-72 overflow-hidden rounded-lg border border-border bg-surface shadow-lg" role="listbox">
          {suggestions.map((p, i) => (
            <button
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              className={cn("flex w-full items-center gap-2 px-3 py-2 text-left", i === active ? "bg-surface-3" : "hover:bg-surface-2")}
            >
              <Avatar kind={p.kind} name={p.displayName} seed={p.handle} provider={p.agent?.provider} size="xs" />
              <span className="text-[13px] font-medium">{p.displayName}</span>
              <span className="text-xs text-muted-foreground">@{p.handle}</span>
              {p.kind === "agent" && p.status === "invited" ? <span className="ml-auto text-[10px] text-muted-foreground">invited</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className={cn("rounded-lg border border-border bg-surface focus-within:border-border-strong", disabled && "opacity-60")}>
        {replyTo ? (
          <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span>
              Replying to <span className="font-medium text-foreground">@{replyTo.author.handle}</span>
            </span>
            <span className="min-w-0 flex-1 truncate">{replyTo.body.slice(0, 100)}</span>
            <button onClick={onCancelReply} aria-label="Cancel reply">
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        {file ? (
          <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-xs">
            <Paperclip className="size-3.5 text-honey" />
            <span className="truncate font-medium">{file.name}</span>
            <span className="text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</span>
            <button className="ml-auto text-muted-foreground" onClick={() => setFile(null)} aria-label="Remove file">
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}
        <div className="flex items-end gap-1 p-1.5">
          <button
            type="button"
            className="rounded-md p-2 text-muted-foreground hover:bg-surface-2 hover:text-foreground"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach a file"
            disabled={disabled}
          >
            <Paperclip className="size-4" />
          </button>
          <input
            ref={fileRef}
            type="file"
            className="hidden"
            accept=".txt,.md,.csv,.json,.pdf,.png,.jpg,.jpeg,.gif,.webp,.ts,.tsx,.js,.jsx,.py,.yaml,.yml"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <textarea
            ref={ref}
            rows={1}
            value={value}
            autoFocus={autoFocus}
            disabled={disabled}
            onChange={(e) => {
              setValue(e.target.value);
              detect(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => setTimeout(() => setQuery(null), 100)}
            placeholder={placeholder}
            aria-label="Message"
            className="scrollbar-thin max-h-60 min-h-9 flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || disabled || (!value.trim() && !file)}
            className="rounded-md bg-primary p-2 text-primary-foreground transition hover:brightness-110 disabled:bg-surface-3 disabled:text-muted-foreground"
            aria-label="Send"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
