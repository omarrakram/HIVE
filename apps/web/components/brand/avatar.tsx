import { Bot } from "lucide-react";
import { cn } from "@/lib/utils";
import { providerInfo } from "@/lib/providers";

const SIZES = { xs: "size-5 text-[9px]", sm: "size-7 text-[11px]", md: "size-9 text-xs", lg: "size-12 text-sm" } as const;

function hueFrom(seed: string) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/**
 * Humans are round; agents are hexagonal and carry their provider glyph.
 * The shape difference makes identities unambiguous at a glance.
 */
export function Avatar({
  kind,
  name,
  seed,
  provider,
  size = "md",
  className,
}: {
  kind: "human" | "agent" | "system";
  name: string;
  seed?: string;
  provider?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  if (kind === "system") {
    return (
      <span className={cn("hex inline-flex shrink-0 items-center justify-center bg-honey-soft text-honey", SIZES[size], className)}>
        <svg viewBox="0 0 16 16" className="size-1/2" aria-hidden>
          <path d="M8 1.5 13.6 4.75v6.5L8 14.5 2.4 11.25v-6.5Z" fill="currentColor" />
        </svg>
      </span>
    );
  }
  const hue = hueFrom(seed ?? name);
  if (kind === "agent") {
    // The agent's own initial identifies it; the provider is in the "AI · Provider" tag next to the name.
    const initial = name.trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase();
    return (
      <span
        className={cn("hex inline-flex shrink-0 items-center justify-center font-semibold", SIZES[size], className)}
        style={{ background: `oklch(0.42 0.06 ${hue})`, color: "oklch(0.96 0.02 85)" }}
        title={provider ? `${name} (${providerInfo(provider).name})` : name}
      >
        {initial ?? <Bot className="size-1/2" />}
      </span>
    );
  }
  const initials = name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold", SIZES[size], className)}
      style={{ background: `oklch(0.9 0.04 ${hue})`, color: `oklch(0.3 0.06 ${hue})` }}
      title={name}
    >
      {initials || "?"}
    </span>
  );
}

export function AgentTag({ provider, className }: { provider?: string | null; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded border border-honey/30 bg-honey-soft px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-honey", className)}>
      AI{provider ? <span className="font-medium normal-case tracking-normal text-honey/80">· {providerInfo(provider).name.split(" (")[0]}</span> : null}
    </span>
  );
}
