"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function CopyButton({ value, className, label = "Copy" }: { value: string; className?: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-surface-3 hover:text-foreground", className)}
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      aria-label={label}
    >
      {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      {done ? "Copied" : label}
    </button>
  );
}

/** A read-only value (token, link, command) with a copy button. */
export function CopyField({ value, secret = false, multiline = false }: { value: string; secret?: boolean; multiline?: boolean }) {
  return (
    <div className={cn("relative rounded-md border border-border bg-surface-2", secret && "border-honey/40")}>
      <pre className={cn("scrollbar-thin overflow-x-auto px-3 py-2.5 pr-20 font-mono text-[12.5px] leading-relaxed", multiline ? "whitespace-pre" : "whitespace-nowrap")}>
        {value}
      </pre>
      <CopyButton value={value} className="absolute right-1.5 top-1.5 bg-surface-2" />
    </div>
  );
}
