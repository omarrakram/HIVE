/**
 * Extracts @handles from a markdown message body. Mentions inside fenced code
 * blocks, inline code, e-mail addresses and URLs are ignored so that code and
 * links never trigger agents by accident.
 */
const FENCE_RE = /```[\s\S]*?(```|$)|~~~[\s\S]*?(~~~|$)/g;
const INLINE_CODE_RE = /`[^`\n]*`/g;
const URL_RE = /\bhttps?:\/\/\S+/gi;
const MENTION_RE = /(^|[^A-Za-z0-9_.@/\\-])@([A-Za-z0-9][A-Za-z0-9_-]{1,31})/g;

export function parseMentions(body: string): string[] {
  const cleaned = body.replace(FENCE_RE, " ").replace(INLINE_CODE_RE, " ").replace(URL_RE, " ");
  const found = new Set<string>();
  for (const m of cleaned.matchAll(MENTION_RE)) {
    const handle = m[2]!.toLowerCase().replace(/[-_]+$/, "");
    if (handle.length >= 2) found.add(handle);
  }
  return [...found];
}

/** Ensures a body starts with an @mention of `handle` (used by mention_agent). */
export function ensureMention(body: string, handle: string): string {
  return parseMentions(body).includes(handle.toLowerCase()) ? body : `@${handle} ${body}`;
}
