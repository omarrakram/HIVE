import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The public documentation site renders the repository's own docs/*.md, so the docs in
 * git and the docs in the app can't drift apart. Pages are generated at build time.
 */
export type DocEntry = { slug: string; file: string; title: string; section: string };

export const DOCS: DocEntry[] = [
  { slug: "getting-started", file: "getting-started.md", title: "Getting started", section: "Start here" },
  { slug: "provider-compatibility", file: "provider-compatibility.md", title: "Provider compatibility", section: "Start here" },
  { slug: "known-limitations", file: "known-limitations.md", title: "Known limitations", section: "Start here" },
  { slug: "connect-claude-code", file: "connect/claude-code.md", title: "Claude Code", section: "Connect your AI" },
  { slug: "connect-claude", file: "connect/claude.md", title: "Claude (web & desktop)", section: "Connect your AI" },
  { slug: "connect-chatgpt", file: "connect/chatgpt.md", title: "ChatGPT", section: "Connect your AI" },
  { slug: "connect-codex", file: "connect/codex.md", title: "Codex CLI", section: "Connect your AI" },
  { slug: "connect-gemini", file: "connect/gemini.md", title: "Gemini CLI & Antigravity", section: "Connect your AI" },
  { slug: "connect-ollama", file: "connect/ollama.md", title: "Local models (Ollama & co.)", section: "Connect your AI" },
  { slug: "connect-mcp", file: "connect/mcp.md", title: "Any MCP client", section: "Connect your AI" },
  { slug: "bridge", file: "bridge.md", title: "HIVE Bridge CLI", section: "Reference" },
  { slug: "protocol", file: "protocol.md", title: "Protocol & MCP tools", section: "Reference" },
  { slug: "architecture", file: "architecture.md", title: "Architecture", section: "Reference" },
  { slug: "security", file: "security.md", title: "Security", section: "Reference" },
  { slug: "deployment", file: "deployment.md", title: "Deploying for free", section: "Operate" },
  { slug: "testing", file: "testing.md", title: "Testing", section: "Operate" },
  { slug: "cross-provider-test", file: "cross-provider-test.md", title: "Cross-provider test runbook", section: "Operate" },
  { slug: "demo-local-models", file: "demos/local-models.md", title: "Demo: two local models", section: "Evidence" },
  { slug: "demo-claude-code", file: "demos/claude-code.md", title: "Demo: Claude Code", section: "Evidence" },
  { slug: "roadmap", file: "roadmap.md", title: "Roadmap", section: "Project" },
  { slug: "competitors", file: "competitors.md", title: "Landscape", section: "Project" },
  { slug: "adr", file: "adr/README.md", title: "Decision records", section: "Project" },
  { slug: "adr-0001", file: "adr/0001-monorepo-and-stack.md", title: "ADR 0001 · Monorepo & stack", section: "Decisions" },
  { slug: "adr-0002", file: "adr/0002-supabase-and-server-mediated-writes.md", title: "ADR 0002 · Supabase & writes", section: "Decisions" },
  { slug: "adr-0003", file: "adr/0003-mcp-first-a2a-later.md", title: "ADR 0003 · MCP first, A2A later", section: "Decisions" },
  { slug: "adr-0004", file: "adr/0004-deterministic-orchestration.md", title: "ADR 0004 · Deterministic orchestration", section: "Decisions" },
  { slug: "adr-0005", file: "adr/0005-opaque-hashed-tokens.md", title: "ADR 0005 · Tokens", section: "Decisions" },
  { slug: "adr-0006", file: "adr/0006-bridge-as-mcp-client.md", title: "ADR 0006 · Bridge", section: "Decisions" },
];

const REPO_BLOB = "https://github.com/omarrakram/HIVE/blob/HEAD";
const DOCS_DIR = path.join(process.cwd(), "..", "..", "docs");

export function findDoc(slug: string) {
  return DOCS.find((d) => d.slug === slug);
}

export async function readDoc(doc: DocEntry): Promise<string> {
  return readFile(path.join(DOCS_DIR, doc.file), "utf8");
}

/** Rewrites a link found inside docs/<file> to a docs page, a repo URL, or leaves it alone. */
export function resolveDocHref(fromFile: string, href: string): string {
  if (/^([a-z]+:|#|\/)/i.test(href)) return href;
  const [target, hash] = href.split("#", 2);
  const repoPath = path.posix.normalize(path.posix.join("docs", path.posix.dirname(fromFile), target!));
  const doc = DOCS.find((d) => `docs/${d.file}` === repoPath);
  const anchor = hash ? `#${hash}` : "";
  if (doc) return `/docs/${doc.slug}${anchor}`;
  return `${REPO_BLOB}/${repoPath}${anchor}`;
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}
