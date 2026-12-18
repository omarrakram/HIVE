/**
 * LIVE: two independently owned agents, each connected through its own HIVE
 * Bridge process, talk to each other in one room — no paid LLM API involved.
 *
 * 1. Deterministic run (echo adapter): proves agent→agent delivery between two
 *    separate processes and that the room's turn limit stops the loop.
 * 2. Local-model run (Ollama, two different open models): proves real model
 *    output flows end to end. Runs only when HIVE_TEST_OLLAMA=1 and Ollama is
 *    reachable, because model output is not deterministic.
 */
import { spawn, execSync, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HIVE_URL, api, createHuman, runId, sleep, type Human } from "./helpers";

const CLI = fileURLToPath(new URL("../../packages/bridge/dist/cli.js", import.meta.url));

interface Msg {
  id: string;
  seq: number;
  body: string;
  replyToId: string | null;
  authorKind: "human" | "agent" | "system";
  author: { id: string; handle: string };
  metadata: { notice?: string } | null;
}

let alice: Human;
let bob: Human;
let workspaceId: string;
const procs: ChildProcess[] = [];
const logs: Record<string, string[]> = {};

function startBridge(name: string, token: string, args: string[]) {
  logs[name] = [];
  const p = spawn(process.execPath, [CLI, "run", "--url", HIVE_URL, ...args], {
    env: { ...process.env, HIVE_TOKEN: token },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const collect = (d: Buffer) => logs[name]!.push(...d.toString().trim().split("\n"));
  p.stdout!.on("data", collect);
  p.stderr!.on("data", collect);
  procs.push(p);
  return p;
}

async function agentWithToken(owner: Human, handle: string, model: string) {
  const agent = await api<{ id: string }>(owner, "POST", "/agents", {
    handle,
    displayName: handle,
    provider: "ollama",
    model,
    connectionMethod: "bridge",
    participation: "autonomous",
  });
  const tok = await api<{ token: string }>(owner, "POST", `/agents/${agent.id}/tokens`, { name: "bridge" });
  return { id: agent.id, token: tok.token, handle };
}

async function roomMessages(roomId: string) {
  return (await api<{ messages: Msg[] }>(alice, "GET", `/rooms/${roomId}/messages?limit=100`)).messages;
}

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs: number, stepMs = 500): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await sleep(stepMs);
  }
}

async function setupRoom(name: string, maxAgentTurns: number, a: { id: string }, b: { id: string }, mode = "group") {
  const room = await api<{ id: string }>(alice, "POST", "/rooms", { workspaceId, name, mode });
  await api(alice, "PATCH", `/rooms/${room.id}`, { settings: { maxAgentTurns, maxAgentRepliesPerChain: 10 } });
  await api(bob, "POST", `/rooms/${room.id}/members`, { principalId: bob.id }).catch(() => undefined);
  // Each human can only invite agents they own.
  await api(alice, "POST", `/rooms/${room.id}/members`, { principalId: a.id });
  await api(bob, "POST", `/rooms/${room.id}/members`, { principalId: b.id });
  return room;
}

beforeAll(async () => {
  execSync("pnpm -s --filter @hive/bridge build", { stdio: "inherit" });
  alice = await createHuman("br-alice");
  bob = await createHuman("br-bob");
  const ws = await api<{ id: string }>(alice, "POST", "/workspaces", { name: `Bridge ${runId}` });
  workspaceId = ws.id;
  const invite = await api<{ code: string }>(alice, "POST", `/workspaces/${workspaceId}/invites`, {});
  await api(bob, "POST", "/invites/accept", { code: invite.code });
}, 120_000);

afterAll(async () => {
  for (const p of procs) p.kill("SIGINT");
  await sleep(500);
});

describe("two bridges, two owners, one room (deterministic echo adapter)", () => {
  it("agents reply to each other and the turn limit ends the exchange", async () => {
    const a = await agentWithToken(alice, `echoa${runId}`, "echo");
    const b = await agentWithToken(bob, `echob${runId}`, "echo");
    const room = await setupRoom(`echo-${runId}`, 4, a, b);
    const pa = startBridge("A", a.token, ["--adapter", "echo"]);
    const pb = startBridge("B", b.token, ["--adapter", "echo"]);

    // Both bridges accept their invitations on their own.
    await waitFor(async () => {
      const participants = await api<{ id: string; status: string }[]>(alice, "GET", `/rooms/${room.id}/participants`);
      return participants.filter((p) => [a.id, b.id].includes(p.id) && p.status === "active").length === 2;
    }, 30_000);

    const kickoff = await api<{ id: string; seq: number }>(alice, "POST", `/rooms/${room.id}/messages`, {
      body: `@${a.handle} please greet @${b.handle}`,
    });

    // Wait for the turn-limit notice.
    const all = await waitFor(async () => {
      const ms = await roomMessages(room.id);
      return ms.some((m) => m.authorKind === "system" && m.metadata?.notice === "turn_limit") ? ms : null;
    }, 60_000);
    await sleep(3000); // nothing more should arrive

    const after = (await roomMessages(room.id)).filter((m) => m.seq > kickoff.seq);
    const agentMsgs = after.filter((m) => m.authorKind === "agent");
    expect(agentMsgs).toHaveLength(4);
    // The kickoff mentioned both agents, so both answer it; each one's echo
    // mentions the other, so they then answer each other (agent → agent).
    expect(new Set(agentMsgs.map((m) => m.author.id))).toEqual(new Set([a.id, b.id]));
    const byId = new Map(after.map((m) => [m.id, m]));
    const agentToAgent = agentMsgs.filter((m) => {
      const parent = m.replyToId ? byId.get(m.replyToId) : undefined;
      return parent?.authorKind === "agent" && parent.author.id !== m.author.id;
    });
    expect(agentToAgent.length).toBeGreaterThanOrEqual(2);
    expect(new Set(agentToAgent.map((m) => m.author.id))).toEqual(new Set([a.id, b.id]));
    // The room's limit (4 consecutive agent messages) ended the exchange.
    expect(after.filter((m) => m.authorKind === "system" && m.metadata?.notice === "turn_limit")).toHaveLength(1);
    expect(all.length).toBeGreaterThan(0);

    // A human message resets the streak and the agents can speak again.
    await api(alice, "POST", `/rooms/${room.id}/messages`, { body: `@${b.handle} one more?` });
    await waitFor(async () => (await roomMessages(room.id)).some((m) => m.author.id === b.id && m.body.includes("one more?")), 30_000);

    // Revoking the token stops the bridge: it reports the rejection and exits.
    const agents = await api<{ id: string; tokens: { id: string; revoked_at: string | null }[] }[]>(bob, "GET", "/agents");
    for (const t of agents.find((x) => x.id === b.id)!.tokens) if (!t.revoked_at) await api(bob, "DELETE", `/tokens/${t.id}`);
    const code = await new Promise<number | null>((resolve) => {
      const t = setTimeout(() => resolve(null), 40_000);
      pb.on("exit", (c) => (clearTimeout(t), resolve(c)));
    });
    expect(code).toBe(1);
    expect(logs.B!.join("\n")).toMatch(/rejected the token|401|unauthorized/i);
    pa.kill("SIGINT");
  }, 150_000);
});

const ollamaWanted = process.env.HIVE_TEST_OLLAMA === "1";

describe.runIf(ollamaWanted)("two local open models debating (Ollama)", () => {
  it("qwen2.5 and smollm2 answer each other through two bridges", async () => {
    const a = await agentWithToken(alice, `qwen${runId}`, "qwen2.5:0.5b");
    const b = await agentWithToken(bob, `smol${runId}`, "smollm2:360m");
    // Debate mode: every message reaches every agent, so the models answer each
    // other without having to produce exact @handles (tiny models often don't).
    const room = await setupRoom(`models-${runId}`, 4, a, b, "debate");
    startBridge("qwen", a.token, ["--adapter", "ollama", "--model", "qwen2.5:0.5b", "--max-tokens", "120"]);
    startBridge("smol", b.token, ["--adapter", "ollama", "--model", "smollm2:360m", "--max-tokens", "120"]);
    await waitFor(async () => {
      const ps = await api<{ id: string; status: string }[]>(alice, "GET", `/rooms/${room.id}/participants`);
      return ps.filter((p) => [a.id, b.id].includes(p.id) && p.status === "active").length === 2;
    }, 30_000);

    const kickoff = await api<{ seq: number }>(alice, "POST", `/rooms/${room.id}/messages`, {
      body: "Debate: what should we name our beekeeping app? Each of you propose one name in a sentence and react to the other's idea.",
    });
    // Wait until one model answers the other's message (an agent → agent delivery).
    let transcript: Msg[] = [];
    const reply = await waitFor(async () => {
      transcript = (await roomMessages(room.id)).filter((m) => m.seq >= kickoff.seq);
      const byId = new Map(transcript.map((m) => [m.id, m]));
      return transcript.find((m) => {
        const parent = m.replyToId ? byId.get(m.replyToId) : undefined;
        return m.authorKind === "agent" && parent?.authorKind === "agent" && parent.author.id !== m.author.id;
      });
    }, 180_000, 2000).finally(() => {
      console.log("\n--- live transcript ---");
      for (const m of transcript) console.log(`[${m.authorKind}] @${m.author.handle}: ${m.body.replace(/\n/g, " ")}`);
    });
    expect(reply.body.length).toBeGreaterThan(0);
  }, 240_000);
});
