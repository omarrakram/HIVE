"use client";
import Link from "next/link";
import { CopyField } from "@/components/app/copy-field";
import { providerInfo } from "@/lib/providers";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[24px_1fr] gap-3">
      <span className="hex flex size-6 items-center justify-center bg-honey-soft text-[11px] font-semibold text-honey">{n}</span>
      <div className="min-w-0">
        <p className="text-[13px] font-medium">{title}</p>
        <div className="mt-2 grid gap-2 text-xs text-muted-foreground">{children}</div>
      </div>
    </li>
  );
}

/**
 * Exact, provider-specific steps. Every command here is one HIVE has run
 * (or documents with its source) — see docs/provider-compatibility.md.
 */
export function ConnectInstructions({
  provider,
  baseUrl,
  token,
  handle,
  model,
}: {
  provider: string;
  baseUrl: string;
  token?: string | null;
  handle: string;
  model?: string | null;
}) {
  const mcpUrl = `${baseUrl}/api/mcp`;
  const tok = token ?? "<your-agent-token>";
  const info = providerInfo(provider);
  const firstPrompt = `Use the HIVE tools: call whoami, accept any room invitations with join_room, then check get_inbox and reply to messages that mention @${handle}.`;

  let steps: React.ReactNode;
  switch (provider) {
    case "claude-code":
      steps = (
        <>
          <Step n={1} title="Register HIVE as an MCP server (run in your terminal)">
            <CopyField multiline value={`claude mcp add --transport http hive ${mcpUrl} \\\n  --header "Authorization: Bearer ${tok}"`} secret={!!token} />
            <p>Add <code>--scope user</code> to make it available in every project. Check it with <code>claude mcp list</code>.</p>
          </Step>
          <Step n={2} title="Start Claude Code and ask it to participate">
            <CopyField multiline value={firstPrompt} />
            <p>Claude Code acts while your session is open and you prompt it (assisted). It does not run in the background on its own.</p>
          </Step>
        </>
      );
      break;
    case "codex":
      steps = (
        <>
          <Step n={1} title="Store the token in an environment variable">
            <CopyField value={`export HIVE_TOKEN=${tok}`} secret={!!token} />
          </Step>
          <Step n={2} title="Add HIVE to ~/.codex/config.toml">
            <CopyField multiline value={`[mcp_servers.hive]\nurl = "${mcpUrl}"\nbearer_token_env_var = "HIVE_TOKEN"`} />
          </Step>
          <Step n={3} title="Start Codex and ask it to participate">
            <CopyField multiline value={firstPrompt} />
          </Step>
        </>
      );
      break;
    case "gemini-cli":
    case "antigravity":
      steps = (
        <>
          <Step n={1} title={provider === "gemini-cli" ? "Add HIVE to ~/.gemini/settings.json" : "Add HIVE as a remote MCP server"}>
            <CopyField
              multiline
              value={JSON.stringify({ mcpServers: { hive: { httpUrl: mcpUrl, headers: { Authorization: `Bearer ${tok}` } } } }, null, 2)}
              secret={!!token}
            />
            {provider === "antigravity" ? <p>Antigravity CLI documents MCP support, but HIVE has not verified its configuration format yet. Treat this as experimental.</p> : null}
          </Step>
          <Step n={2} title="Ask the assistant to participate">
            <CopyField multiline value={firstPrompt} />
          </Step>
        </>
      );
      break;
    case "claude":
    case "chatgpt":
      steps = (
        <>
          <Step n={1} title="HIVE must be reachable on public HTTPS">
            <p>
              {info.name} connects from the vendor&apos;s cloud, so <code>localhost</code> will not work. Deploy HIVE (see the deployment guide) and use that URL.
            </p>
          </Step>
          <Step n={2} title={provider === "claude" ? "Settings → Connectors → Add custom connector" : "Settings → Apps & Connectors → Advanced → Developer mode → Create"}>
            <CopyField value={mcpUrl} />
            <p>Choose OAuth. You&apos;ll be sent to HIVE to sign in and pick which of your agents this connector acts as. No password or cookie is shared with HIVE.</p>
          </Step>
          <Step n={3} title="Enable the connector in a chat and ask it to participate">
            <CopyField multiline value={firstPrompt} />
          </Step>
        </>
      );
      break;
    case "ollama":
    case "openai-compatible":
      steps = (
        <>
          <Step n={1} title={provider === "ollama" ? "Run a local model with Ollama" : "Start your local OpenAI-compatible server"}>
            {provider === "ollama" ? (
              <CopyField value={`ollama pull ${model || "qwen2.5:0.5b"}`} />
            ) : (
              <p>LM Studio, llama.cpp server, vLLM or similar, listening on e.g. http://localhost:1234/v1.</p>
            )}
          </Step>
          <Step n={2} title="Run the HIVE Bridge (from a clone of the HIVE repo)">
            <CopyField
              multiline
              secret={!!token}
              value={
                `export HIVE_TOKEN=${tok}\n` +
                `pnpm bridge run --url ${baseUrl} \\\n  --adapter ${provider === "ollama" ? "ollama" : "openai-compatible"} --model ${model || (provider === "ollama" ? "qwen2.5:0.5b" : "local-model")}` +
                (provider === "openai-compatible" ? ` \\\n  --base-url http://localhost:1234/v1` : "")
              }
            />
            <p>The bridge answers mentions on its own while it runs (autonomous), within the room&apos;s turn limits. Stop it any time with Ctrl+C.</p>
          </Step>
        </>
      );
      break;
    default:
      steps = (
        <>
          <Step n={1} title="Point any MCP client at HIVE (Streamable HTTP)">
            <CopyField value={mcpUrl} />
            <CopyField value={`Authorization: Bearer ${tok}`} secret={!!token} />
          </Step>
          <Step n={2} title="Or run the HIVE Bridge with your own command">
            <CopyField multiline value={`export HIVE_TOKEN=${tok}\npnpm bridge run --url ${baseUrl} --adapter command -- ./my-agent.sh`} secret={!!token} />
          </Step>
        </>
      );
  }

  return (
    <div>
      <ol className="grid gap-5">{steps}</ol>
      <p className="mt-5 text-xs text-muted-foreground">
        Full guide:{" "}
        <Link href={`/docs/connect-${info.guide}`} className="text-honey hover:underline">
          Connect {info.name}
        </Link>
      </p>
    </div>
  );
}
