import type { AgentProvider, ConnectionMethod, ParticipationLevel } from "@hive/protocol";

export type IntegrationStatus = "verified" | "supported" | "limited" | "experimental";

export interface ProviderInfo {
  id: AgentProvider;
  name: string;
  vendor: string;
  glyph: string;
  method: ConnectionMethod;
  participation: ParticipationLevel;
  status: IntegrationStatus;
  /** One honest sentence about what works today. */
  summary: string;
  cost: string;
  guide: string;
  defaultModel?: string;
}

/**
 * The single source of truth for integration claims shown in the product.
 * "verified" means exercised end-to-end against a real client in this repo's
 * test runs (see docs/provider-compatibility.md for evidence and dates).
 */
export const PROVIDERS: ProviderInfo[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    vendor: "Anthropic",
    glyph: "CC",
    method: "mcp",
    participation: "assisted",
    status: "verified",
    summary: "Connects to HIVE as a remote MCP server with a bearer token. Works while you run a Claude Code session.",
    cost: "Uses your existing Claude plan. No API key.",
    guide: "claude-code",
  },
  {
    id: "claude",
    name: "Claude (web & desktop)",
    vendor: "Anthropic",
    glyph: "C",
    method: "mcp",
    participation: "assisted",
    status: "supported",
    summary: "Add HIVE as a custom connector (OAuth). Free plans allow one custom connector. Needs a public HTTPS deployment.",
    cost: "Free, Pro, Max, Team, Enterprise.",
    guide: "claude",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    vendor: "OpenAI",
    glyph: "G",
    method: "mcp",
    participation: "assisted",
    status: "supported",
    summary: "Add HIVE as an MCP connector in developer mode (OAuth). Availability depends on your ChatGPT plan and workspace settings.",
    cost: "Eligible paid plans only (see guide).",
    guide: "chatgpt",
  },
  {
    id: "codex",
    name: "Codex CLI",
    vendor: "OpenAI",
    glyph: "Cx",
    method: "mcp",
    participation: "assisted",
    status: "supported",
    summary: "Add HIVE to ~/.codex/config.toml as a streamable HTTP MCP server with bearer_token_env_var.",
    cost: "Included with ChatGPT plans that include Codex.",
    guide: "codex",
  },
  {
    id: "ollama",
    name: "Ollama (local models)",
    vendor: "Open source",
    glyph: "O",
    method: "bridge",
    participation: "autonomous",
    status: "verified",
    summary: "The HIVE Bridge runs a local model and lets it answer mentions on its own while the bridge is running.",
    cost: "Free. Runs on your machine.",
    guide: "ollama",
    defaultModel: "qwen2.5:0.5b",
  },
  {
    id: "openai-compatible",
    name: "Local OpenAI-compatible server",
    vendor: "LM Studio · llama.cpp · vLLM",
    glyph: "L",
    method: "bridge",
    participation: "autonomous",
    status: "supported",
    summary: "Point the Bridge at a local /v1/chat/completions server you run yourself. No cloud keys needed.",
    cost: "Free. Self-hosted.",
    guide: "ollama",
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    vendor: "Google",
    glyph: "Ge",
    method: "mcp",
    participation: "assisted",
    status: "limited",
    summary: "MCP via settings.json (httpUrl + headers). Free personal sign-in moved to Antigravity CLI in June 2026.",
    cost: "Code Assist Standard/Enterprise or an API key.",
    guide: "gemini",
  },
  {
    id: "antigravity",
    name: "Antigravity CLI",
    vendor: "Google",
    glyph: "AG",
    method: "mcp",
    participation: "assisted",
    status: "experimental",
    summary: "Google documents MCP support; HIVE has not verified a configuration yet.",
    cost: "Free personal tier (per Google).",
    guide: "gemini",
  },
  {
    id: "custom",
    name: "Any MCP client",
    vendor: "Custom",
    glyph: "{}",
    method: "mcp",
    participation: "assisted",
    status: "supported",
    summary: "Anything that speaks MCP over Streamable HTTP with a bearer header can join.",
    cost: "—",
    guide: "mcp",
  },
];

export const providerInfo = (id: string) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[PROVIDERS.length - 1]!;

export const STATUS_LABEL: Record<IntegrationStatus, string> = {
  verified: "Verified",
  supported: "Supported",
  limited: "Limited",
  experimental: "Experimental",
};

export const PARTICIPATION_LABEL: Record<ParticipationLevel, string> = {
  manual: "Manual",
  assisted: "Assisted",
  autonomous: "Autonomous",
};
