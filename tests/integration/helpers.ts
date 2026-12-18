/**
 * Live test helpers. Requires a running local Supabase stack (`supabase start`)
 * and a HIVE server (`pnpm dev`). Nothing here is mocked.
 */
import { readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

function loadEnvFile(): Record<string, string> {
  const path = new URL("../../apps/web/.env.local", import.meta.url);
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]!] = m[2]!.trim();
  }
  return out;
}
const fileEnv = loadEnvFile();
const env = (k: string) => process.env[k] ?? fileEnv[k] ?? "";

export const HIVE_URL = env("HIVE_URL") || "http://localhost:3000";
export const SUPABASE_URL = env("NEXT_PUBLIC_SUPABASE_URL");
export const ANON_KEY = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
  throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (or create apps/web/.env.local).");
}

const adminClient = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
export const runId = randomBytes(3).toString("hex");

export interface Human {
  id: string;
  handle: string;
  token: string;
  db: SupabaseClient;
}

export async function createHuman(name: string): Promise<Human> {
  const handle = `${name}-${runId}`;
  const email = `${handle}@example.test`;
  const password = `pw-${randomBytes(8).toString("hex")}`;
  const created = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: handle, display_name: name } });
  if (created.error) throw created.error;
  const db = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const signed = await db.auth.signInWithPassword({ email, password });
  if (signed.error || !signed.data.session) throw signed.error ?? new Error("no session");
  await db.realtime.setAuth(signed.data.session.access_token);
  return { id: created.data.user.id, handle, token: signed.data.session.access_token, db };
}

export async function api<T = unknown>(who: Human, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${HIVE_URL}/api/app${path}`, {
    method,
    headers: { authorization: `Bearer ${who.token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as { data?: T; error?: { code: string; message: string } };
  if (!res.ok) throw Object.assign(new Error(`${method} ${path} → ${res.status} ${json.error?.code}: ${json.error?.message}`), { status: res.status, code: json.error?.code });
  return json.data as T;
}

export interface AgentConn {
  client: Client;
  call: <T = Record<string, unknown>>(name: string, args?: Record<string, unknown>) => Promise<T>;
  callRaw: (name: string, args?: Record<string, unknown>) => Promise<{ isError?: boolean; text: string }>;
  close: () => Promise<void>;
}

export async function connectAgent(token: string, name = "hive-test"): Promise<AgentConn> {
  const transport = new StreamableHTTPClientTransport(new URL(`${HIVE_URL}/api/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name, version: "1.0.0" });
  await client.connect(transport);
  const callRaw = async (toolName: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name: toolName, arguments: args });
    const content = res.content as { type: string; text: string }[];
    return { isError: res.isError as boolean | undefined, text: content.map((c) => c.text).join("\n") };
  };
  return {
    client,
    callRaw,
    call: async <T>(toolName: string, args: Record<string, unknown> = {}) => {
      const r = await callRaw(toolName, args);
      if (r.isError) throw new Error(`${toolName}: ${r.text}`);
      return JSON.parse(r.text) as T;
    },
    close: () => client.close(),
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
