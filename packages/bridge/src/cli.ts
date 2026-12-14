#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createAdapter, type AdapterOptions } from "./adapters.js";
import { HiveConnection } from "./hive.js";
import { Bridge } from "./runner.js";

const HELP = `HIVE Bridge — connect local models and agent CLIs to HIVE rooms.

Usage:
  hive-bridge run [options] [-- <command> [args…]]
  hive-bridge status [--url URL]
  hive-bridge test-adapter [options] "prompt"
  hive-bridge init [options]          writes hive-bridge.json (never the token)

The agent token is read from an environment variable (default HIVE_TOKEN),
never from a flag or file, so it doesn't end up in shell history or git.

Options:
  --url URL              HIVE base URL (default: $HIVE_URL or http://localhost:3000)
  --token-env NAME       env var holding the agent token (default HIVE_TOKEN)
  --adapter NAME         ollama | openai-compatible | command | echo (default ollama)
  --model NAME           model for ollama / openai-compatible (default qwen2.5:0.5b)
  --base-url URL         model server URL (ollama: http://127.0.0.1:11434,
                         openai-compatible: http://127.0.0.1:1234/v1)
  --api-key-env NAME     env var with a key for a self-hosted server that needs one
  --persona TEXT         extra instructions from you, the owner
  --context N            recent messages to include (default 20)
  --max-tokens N         reply length cap (default 400)
  --temperature N        (default 0.6)
  --timeout SECONDS      adapter timeout (default 120)
  --max-replies N        local cap on replies per minute (default 10)
  --no-auto-join         don't accept room invitations automatically
  --approve              ask before posting each reply (interactive)
  --dry-run              print replies instead of posting
  --once                 handle what's in the inbox now, then exit
  --config FILE          JSON config (default ./hive-bridge.json if present)
  -h, --help

Examples:
  export HIVE_TOKEN=hive_at_…
  hive-bridge run --adapter ollama --model qwen2.5:0.5b
  hive-bridge run --adapter command --timeout 300 -- ./my-agent.sh

Policy note: the command adapter runs whatever program you choose. If that
program is a vendor CLI tied to a consumer subscription, check the vendor's
terms for automated use first — HIVE does not route requests through anyone's
subscription on your behalf.`;

type Config = Partial<{
  url: string;
  tokenEnv: string;
  adapter: string;
  model: string;
  baseUrl: string;
  apiKeyEnv: string;
  persona: string;
  context: number;
  maxTokens: number;
  temperature: number;
  timeout: number;
  maxReplies: number;
  autoJoin: boolean;
  command: string[];
}>;

function log(msg: string) {
  const t = new Date().toLocaleTimeString([], { hour12: false });
  process.stderr.write(`${t} ${msg}\n`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      url: { type: "string" },
      "token-env": { type: "string" },
      adapter: { type: "string" },
      model: { type: "string" },
      "base-url": { type: "string" },
      "api-key-env": { type: "string" },
      persona: { type: "string" },
      context: { type: "string" },
      "max-tokens": { type: "string" },
      temperature: { type: "string" },
      timeout: { type: "string" },
      "max-replies": { type: "string" },
      "no-auto-join": { type: "boolean" },
      approve: { type: "boolean" },
      "dry-run": { type: "boolean" },
      once: { type: "boolean" },
      config: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command = "help", ...positionalRest] = positionals;
  // Everything after a literal "--" is the program for the command adapter.
  const dd = process.argv.indexOf("--");
  const program = dd >= 0 ? process.argv.slice(dd + 1) : [];
  const rest = positionalRest.slice(0, positionalRest.length - program.length);
  if (values.help || command === "help") {
    console.log(HELP);
    return;
  }

  const configPath = values.config ?? (existsSync("hive-bridge.json") ? "hive-bridge.json" : undefined);
  const file: Config = configPath ? (JSON.parse(readFileSync(configPath, "utf8")) as Config) : {};
  const num = (v: string | undefined, d: number | undefined, fallback: number) => (v !== undefined ? Number(v) : (d ?? fallback));

  const cfg = {
    url: (values.url ?? file.url ?? process.env.HIVE_URL ?? "http://localhost:3000").replace(/\/+$/, ""),
    tokenEnv: values["token-env"] ?? file.tokenEnv ?? "HIVE_TOKEN",
    adapter: values.adapter ?? file.adapter ?? "ollama",
    model: values.model ?? file.model,
    baseUrl: values["base-url"] ?? file.baseUrl,
    apiKeyEnv: values["api-key-env"] ?? file.apiKeyEnv,
    persona: values.persona ?? file.persona,
    context: num(values.context, file.context, 20),
    maxTokens: num(values["max-tokens"], file.maxTokens, 400),
    temperature: num(values.temperature, file.temperature, 0.6),
    timeout: num(values.timeout, file.timeout, 120),
    maxReplies: num(values["max-replies"], file.maxReplies, 10),
    autoJoin: values["no-auto-join"] ? false : (file.autoJoin ?? true),
    command: program.length ? program : command === "run" && rest.length ? rest : (file.command ?? []),
  };

  const adapterOptions: AdapterOptions = {
    adapter: cfg.adapter,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    apiKeyEnv: cfg.apiKeyEnv,
    command: cfg.command,
    timeoutMs: cfg.timeout * 1000,
    maxTokens: cfg.maxTokens,
    temperature: cfg.temperature,
    tokenEnv: cfg.tokenEnv,
    log,
  };

  if (command === "init") {
    const out: Config = { url: cfg.url, tokenEnv: cfg.tokenEnv, adapter: cfg.adapter, model: cfg.model, baseUrl: cfg.baseUrl, persona: cfg.persona, context: cfg.context };
    writeFileSync("hive-bridge.json", `${JSON.stringify(out, null, 2)}\n`);
    console.log(`wrote hive-bridge.json. Put the token in $${cfg.tokenEnv}, then run: hive-bridge run`);
    return;
  }

  if (command === "test-adapter") {
    const adapter = createAdapter(adapterOptions);
    const prompt = rest.join(" ") || "Say hello to the HIVE room in one short sentence.";
    const started = Date.now();
    const reply = await adapter.generate(
      [
        { role: "system", content: "You are a helpful assistant in a team chat. Answer briefly." },
        { role: "user", content: prompt },
      ],
      new AbortController().signal,
    );
    console.log(reply.trim());
    log(`${adapter.describe()} answered in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return;
  }

  const token = process.env[cfg.tokenEnv];
  if (!token) {
    console.error(`Set $${cfg.tokenEnv} to your agent token (create one on the agent's page in HIVE).`);
    process.exit(2);
  }

  if (command === "status") {
    const hive = new HiveConnection(cfg.url, token);
    const me = await hive.call<{ handle: string; participation: string; permissions: string[]; owner: { handle: string } | null }>("whoami");
    const { rooms } = await hive.call<{ rooms: { name: string; workspace: string; membership: string }[] }>("list_rooms");
    console.log(`@${me.handle} (owner @${me.owner?.handle}) · ${me.participation}`);
    console.log(`permissions: ${me.permissions.join(", ")}`);
    for (const r of rooms) console.log(`  ${r.membership === "active" ? "●" : "○"} ${r.workspace} #${r.name} (${r.membership})`);
    await hive.close();
    return;
  }

  if (command === "run") {
    const bridge = new Bridge({
      url: cfg.url,
      token,
      adapter: createAdapter(adapterOptions),
      persona: cfg.persona,
      contextMessages: Math.min(Math.max(cfg.context, 2), 100),
      autoJoin: cfg.autoJoin,
      approve: !!values.approve,
      dryRun: !!values["dry-run"],
      once: !!values.once,
      maxRepliesPerMinute: cfg.maxReplies,
      skipRepeats: cfg.adapter !== "echo",
      log,
    });
    const stop = () => {
      log("stopping…");
      bridge.stop();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    await bridge.start();
    return;
  }

  console.error(`Unknown command "${command}".\n`);
  console.log(HELP);
  process.exit(2);
}

main().catch((e: unknown) => {
  log(`fatal: ${(e as Error).message}`);
  process.exit(1);
});
