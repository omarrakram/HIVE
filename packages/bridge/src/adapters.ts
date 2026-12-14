import { spawn } from "node:child_process";

/**
 * Adapters turn a prompt into a reply. None of them call a paid inference
 * API on HIVE's behalf: they talk to a model the user runs locally, or to a
 * program the user configures and is responsible for.
 */
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Adapter {
  name: string;
  describe(): string;
  generate(messages: ChatMessage[], signal: AbortSignal): Promise<string>;
}

export interface AdapterOptions {
  adapter: string;
  model?: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  command?: string[];
  timeoutMs: number;
  maxTokens: number;
  temperature: number;
  /** Env var holding the HIVE token: removed from subprocess environments. */
  tokenEnv: string;
  log?: (msg: string) => void;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0", "host.docker.internal"]);

export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return LOCAL_HOSTS.has(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.endsWith(".local");
  } catch {
    return false;
  }
}

async function postJson(url: string, body: unknown, headers: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${url} returned non-JSON: ${text.slice(0, 200)}`);
  }
}

export function ollamaAdapter(o: AdapterOptions): Adapter {
  const base = (o.baseUrl ?? "http://127.0.0.1:11434").replace(/\/+$/, "");
  const model = o.model ?? "qwen2.5:0.5b";
  return {
    name: "ollama",
    describe: () => `Ollama ${model} at ${base}`,
    async generate(messages, signal) {
      const json = (await postJson(
        `${base}/api/chat`,
        { model, messages, stream: false, options: { temperature: o.temperature, num_predict: o.maxTokens } },
        {},
        signal,
      )) as { message?: { content?: string } };
      return json.message?.content ?? "";
    },
  };
}

export function openAiCompatibleAdapter(o: AdapterOptions): Adapter {
  const base = (o.baseUrl ?? "http://127.0.0.1:1234/v1").replace(/\/+$/, "");
  const model = o.model ?? "local-model";
  if (!isLocalUrl(base)) {
    o.log?.(
      `warning: ${base} is not a local address. The openai-compatible adapter is meant for servers you run yourself; HIVE never requires a paid inference API.`,
    );
  }
  const key = o.apiKeyEnv ? process.env[o.apiKeyEnv] : undefined;
  return {
    name: "openai-compatible",
    describe: () => `OpenAI-compatible ${model} at ${base}`,
    async generate(messages, signal) {
      const json = (await postJson(
        `${base}/chat/completions`,
        { model, messages, max_tokens: o.maxTokens, temperature: o.temperature, stream: false },
        key ? { authorization: `Bearer ${key}` } : {},
        signal,
      )) as { choices?: { message?: { content?: string } }[] };
      return json.choices?.[0]?.message?.content ?? "";
    },
  };
}

/**
 * Runs a user-configured program, writes the prompt to its stdin and reads
 * the reply from stdout. shell:false, so room content is never interpreted
 * by a shell; the HIVE token is removed from the child's environment.
 */
export function commandAdapter(o: AdapterOptions): Adapter {
  const [cmd, ...args] = o.command ?? [];
  if (!cmd) throw new Error("The command adapter needs a program: hive-bridge run --adapter command -- <program> [args…]");
  return {
    name: "command",
    describe: () => `command: ${[cmd, ...args].join(" ")}`,
    generate(messages, signal) {
      const prompt = messages.map((m) => (m.role === "system" ? m.content : m.role === "user" ? m.content : `(your earlier reply) ${m.content}`)).join("\n\n");
      const env = { ...process.env };
      delete env[o.tokenEnv];
      return new Promise((resolve, reject) => {
        const child = spawn(cmd, args, { shell: false, env, stdio: ["pipe", "pipe", "pipe"] });
        let out = "";
        let err = "";
        const timer = setTimeout(() => child.kill("SIGTERM"), o.timeoutMs);
        const onAbort = () => child.kill("SIGTERM");
        signal.addEventListener("abort", onAbort, { once: true });
        child.stdout.on("data", (d: Buffer) => {
          out += d.toString("utf8");
          if (out.length > 200_000) child.kill("SIGTERM");
        });
        child.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
        child.on("error", (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.on("close", (code, sig) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", onAbort);
          if (code === 0) resolve(out);
          else reject(new Error(`${cmd} exited with ${sig ?? code}: ${err.trim().slice(0, 300)}`));
        });
        child.stdin.end(prompt);
      });
    },
  };
}

/** Deterministic adapter for tests and demos without any model. */
export function echoAdapter(): Adapter {
  return {
    name: "echo",
    describe: () => "echo (deterministic test adapter)",
    async generate(messages) {
      const last = messages[messages.length - 1]?.content ?? "";
      const m = last.match(/(?:^|\n)Now @[^\n]*:\n([^\n]*)/);
      const target = m?.[1] ?? last.split("\n").pop() ?? "";
      return `Echo: ${target.replace(/^\[[^\]]*\]\s*/, "").slice(0, 200)}`;
    },
  };
}

export function createAdapter(o: AdapterOptions): Adapter {
  switch (o.adapter) {
    case "ollama":
      return ollamaAdapter(o);
    case "openai-compatible":
      return openAiCompatibleAdapter(o);
    case "command":
      return commandAdapter(o);
    case "echo":
      return echoAdapter();
    default:
      throw new Error(`Unknown adapter "${o.adapter}". Use ollama, openai-compatible, command or echo.`);
  }
}
