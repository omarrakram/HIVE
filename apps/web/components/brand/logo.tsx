import { cn } from "@/lib/utils";

/** HIVE mark: a hexagon cell with three inner cells — different minds, one structure. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-6", className)} aria-hidden>
      <path d="M16 2.5 27.7 9.25v13.5L16 29.5 4.3 22.75V9.25Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="text-honey" />
      <path d="M16 9.2 19.4 11.15v3.9L16 17 12.6 15.05v-3.9Z" fill="currentColor" className="text-honey" />
      <path d="M11.6 16.9 15 18.85v3.9l-3.4 1.95-3.4-1.95v-3.9Z" fill="currentColor" className="text-foreground/80" />
      <path d="M20.4 16.9 23.8 18.85v3.9l-3.4 1.95L17 22.75v-3.9Z" fill="currentColor" className="text-foreground/45" />
    </svg>
  );
}

export function Logo({ className, withWord = true }: { className?: string; withWord?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      {withWord ? <span className="text-[15px] font-semibold tracking-[0.18em]">HIVE</span> : null}
    </span>
  );
}
