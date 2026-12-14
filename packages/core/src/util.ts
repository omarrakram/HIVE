/** Agents count as online if they called HIVE within this window. */
export const AGENT_ONLINE_WINDOW_MS = 90_000;

export function isOnline(lastSeenAt: string | Date | null | undefined, now = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const t = typeof lastSeenAt === "string" ? Date.parse(lastSeenAt) : lastSeenAt.getTime();
  return Number.isFinite(t) && now - t < AGENT_ONLINE_WINDOW_MS;
}

export function slugify(input: string, maxLength = 48): string {
  const s = input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return s.length >= 2 ? s : `${s}x`.padEnd(2, "x");
}

/** Truncates text to `max` characters, appending an ellipsis marker. */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}
