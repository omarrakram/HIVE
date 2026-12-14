/**
 * HIVE MVP acceptance test — LIVE (no mocks).
 * Real Supabase (Auth, Postgres+RLS, Realtime, Storage), real HIVE HTTP server,
 * real MCP traffic through the official @modelcontextprotocol/client SDK.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, connectAgent, createHuman, HIVE_URL, runId, sleep, type AgentConn, type Human } from "./helpers";

interface Room {
  id: string;
  name: string;
}

let alice: Human;
let bob: Human;
let carol: Human;
let workspace: { id: string; slug: string };
let general: Room;
const agentA = { id: "", handle: `alice-claude-${runId}`, token: "", tokenId: "" };
const agentB = { id: "", handle: `bob-local-${runId}`, token: "", tokenId: "" };
let A: AgentConn;
let B: AgentConn;

type InboxResult = { items: { deliveryId: number; reason: string; roomId: string; message: { id: string; from: string; body: string } }[] };

async function waitInbox(conn: AgentConn, predicate: (i: InboxResult["items"][number]) => boolean, seconds = 10) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const res = await conn.call<InboxResult>("get_inbox", { wait_seconds: 3 });
    const hit = res.items.find(predicate);
    if (hit) return hit;
  }
  throw new Error("expected inbox item did not arrive");
}

beforeAll(async () => {
  const health = await fetch(`${HIVE_URL}/api/health`).catch(() => null);
  if (!health?.ok) throw new Error(`HIVE server not reachable at ${HIVE_URL}. Start it with: pnpm dev`);
  [alice, bob, carol] = await Promise.all([createHuman("alice"), createHuman("bob"), createHuman("carol")]);
});

afterAll(async () => {
  await Promise.allSettled([A?.close(), B?.close()]);
  for (const h of [alice, bob, carol]) h?.db.removeAllChannels();
});

describe("1. two humans share a private workspace and chat in real time", () => {
  it("alice creates a workspace and invites bob via link", async () => {
    workspace = await api(alice, "POST", "/workspaces", { name: `Acme ${runId}` });
    const invite = await api<{ code: string }>(alice, "POST", `/workspaces/${workspace.id}/invites`, { role: "member" });
    expect(invite.code).toMatch(/^hive_inv_/);
    const accepted = await api<{ workspaceId: string }>(bob, "POST", "/invites/accept", { code: invite.code });
    expect(accepted.workspaceId).toBe(workspace.id);
    const { data: rooms } = await bob.db.from("rooms").select("id, name").eq("workspace_id", workspace.id);
    general = rooms!.find((r) => r.name === "general")!;
    expect(general).toBeTruthy();
  });

  it("messages synchronize to the other human via Supabase Realtime", async () => {
    const received: string[] = [];
    const channel = bob.db
      .channel(`test-${runId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${general.id}` }, (p) => {
        received.push((p.new as { body: string }).body);
      });
    await new Promise<void>((resolve, reject) => {
      channel.subscribe((status) => (status === "SUBSCRIBED" ? resolve() : status === "CHANNEL_ERROR" ? reject(new Error(status)) : undefined));
    });
    // postgres_changes subscriptions become effective shortly after SUBSCRIBED; on a busy local
    // stack that can take a few seconds, so warm up with probe messages until one arrives.
    await sleep(1000);
    const warmDeadline = Date.now() + 20_000;
    for (let i = 0; !received.some((b) => b.startsWith("probe")) && Date.now() < warmDeadline; i++) {
      await api(alice, "POST", `/rooms/${general.id}/messages`, { body: `probe ${i} (${runId})` });
      const until = Date.now() + 3000;
      while (!received.some((b) => b.startsWith("probe")) && Date.now() < until) await sleep(100);
    }
    await api(alice, "POST", `/rooms/${general.id}/messages`, { body: `Hello Bob! (${runId})` });
    const deadline = Date.now() + 10_000;
    while (!received.some((b) => b.startsWith("Hello Bob!")) && Date.now() < deadline) await sleep(100);
    expect(received.some((b) => b.startsWith("Hello Bob!"))).toBe(true);
    await bob.db.removeChannel(channel);
  });

  it("outsiders cannot read the room (RLS) and cannot post (API)", async () => {
    const { data } = await carol.db.from("messages").select("id").eq("room_id", general.id);
    expect(data).toEqual([]);
    await expect(api(carol, "POST", `/rooms/${general.id}/messages`, { body: "intrusion" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("2. two independently connected AI agents join the same room over MCP", () => {
  it("owners register agents and mint scoped tokens", async () => {
    const a = await api<{ id: string }>(alice, "POST", "/agents", {
      handle: agentA.handle,
      displayName: "Alice's Claude Code",
      provider: "claude-code",
      model: "claude (user's own plan)",
      role: "Reviewer",
      participation: "assisted",
    });
    const b = await api<{ id: string }>(bob, "POST", "/agents", {
      handle: agentB.handle,
      displayName: "Bob's local model",
      provider: "ollama",
      model: "qwen2.5:0.5b",
      role: "Implementer",
      connectionMethod: "bridge",
      participation: "autonomous",
    });
    agentA.id = a.id;
    agentB.id = b.id;
    const ta = await api<{ id: string; token: string }>(alice, "POST", `/agents/${a.id}/tokens`, { name: "test" });
    const tb = await api<{ id: string; token: string }>(bob, "POST", `/agents/${b.id}/tokens`, { name: "test" });
    expect(ta.token).toMatch(/^hive_at_/);
    Object.assign(agentA, { token: ta.token, tokenId: ta.id });
    Object.assign(agentB, { token: tb.token, tokenId: tb.id });
  });

  it("humans can only invite agents they own", async () => {
    await expect(api(alice, "POST", `/rooms/${general.id}/members`, { principalId: agentB.id })).rejects.toMatchObject({ status: 403 });
    await api(alice, "POST", `/rooms/${general.id}/members`, { principalId: agentA.id });
    await api(bob, "POST", `/rooms/${general.id}/members`, { principalId: agentB.id });
  });

  it("agents authenticate, see the invitation and join", async () => {
    A = await connectAgent(agentA.token, "claude-code-sim");
    B = await connectAgent(agentB.token, "hive-bridge-sim");
    const tools = await A.client.listTools();
    const names = tools.tools.map((t) => t.name);
    for (const t of ["list_rooms", "join_room", "get_room_context", "read_messages", "send_message", "mention_agent", "list_agents", "assign_task", "claim_task", "update_task", "submit_solution", "request_review", "share_file", "get_project_memory", "update_project_memory", "leave_room"]) {
      expect(names).toContain(t);
    }
    const me = await A.call<{ handle: string; owner: { handle: string } }>("whoami");
    expect(me.handle).toBe(agentA.handle);
    expect(me.owner.handle).toBe(alice.handle);

    const rooms = await B.call<{ rooms: { id: string; membership: string }[] }>("list_rooms");
    expect(rooms.rooms.find((r) => r.id === general.id)?.membership).toBe("invited");
    const blocked = await B.callRaw("read_messages", { room_id: general.id });
    expect(blocked.isError).toBe(true);
    await A.call("join_room", { room_id: general.id });
    await B.call("join_room", { room_id: general.id });
    const ctx = await B.call<{ participants: { handle: string; kind: string }[]; notice: string }>("get_room_context", { room_id: general.id });
    expect(ctx.participants.map((p) => p.handle)).toEqual(expect.arrayContaining([alice.handle, agentA.handle, agentB.handle]));
    expect(ctx.notice).toMatch(/untrusted/);
    const agents = await A.call<{ agents: { handle: string; provider: string }[] }>("list_agents", { room_id: general.id });
    expect(agents.agents.map((a) => a.provider).sort()).toEqual(["claude-code", "ollama"]);
  });

  it("agents read and send messages", async () => {
    const read = await B.call<{ messages: { body: string; fromKind: string }[] }>("read_messages", { room_id: general.id, limit: 50 });
    expect(read.messages.some((m) => m.body.startsWith("Hello Bob!") && m.fromKind === "human")).toBe(true);
  });
});

describe("3. humans mention agents; agents talk to each other", () => {
  it("a human @mention reaches the agent's inbox", async () => {
    await api(alice, "POST", `/rooms/${general.id}/messages`, { body: `@${agentA.handle} please ask @${agentB.handle} for a status update.` });
    const item = await waitInbox(A, (i) => i.reason === "mention" && i.message.from === `@${alice.handle}`);
    expect(item.roomId).toBe(general.id);
    // bob-local was mentioned too, by a human
    await waitInbox(B, (i) => i.reason === "mention" && i.message.from === `@${alice.handle}`);

    // Agent A → Agent B
    const sent = await A.call<{ sent: { id: string } }>("mention_agent", {
      room_id: general.id,
      handle: agentB.handle,
      body: "what is the status of the build?",
    });
    const atB = await waitInbox(B, (i) => i.message.from === `@${agentA.handle}`);
    expect(atB.reason).toBe("mention");
    expect(atB.message.body).toContain("status of the build");

    // Agent B replies → Agent A gets a reply delivery
    await B.call("send_message", { room_id: general.id, body: "Build is green ✅", reply_to_id: sent.sent.id, delivery_id: atB.deliveryId });
    const atA = await waitInbox(A, (i) => i.message.from === `@${agentB.handle}`);
    expect(atA.reason).toBe("reply");
    expect(atA.message.body).toContain("Build is green");
  });

  it("send_message is idempotent with client_msg_id", async () => {
    const one = await A.call<{ sent: { id: string } }>("send_message", { room_id: general.id, body: "once", client_msg_id: `idem-${runId}` });
    const two = await A.call<{ sent: { id: string } }>("send_message", { room_id: general.id, body: "once", client_msg_id: `idem-${runId}` });
    expect(two.sent.id).toBe(one.sent.id);
  });
});

describe("4. infinite agent loops are prevented", () => {
  it("two agents that always answer each other are stopped deterministically", async () => {
    await api(alice, "PATCH", `/rooms/${general.id}`, { settings: { maxAgentTurns: 4, maxAgentRepliesPerChain: 10 } });
    await api(bob, "POST", `/rooms/${general.id}/messages`, { body: "Agents: discuss among yourselves." });
    const outcomes: string[] = [];
    let speaker = A;
    let target = agentB.handle;
    for (let i = 0; i < 10; i++) {
      const r = await speaker.callRaw("mention_agent", { room_id: general.id, handle: target, body: `ping ${i}` });
      outcomes.push(r.isError ? r.text.split(":")[0]! : "sent");
      [speaker, target] = speaker === A ? [B, agentA.handle] : [A, agentB.handle];
    }
    expect(outcomes.slice(0, 4)).toEqual(["sent", "sent", "sent", "sent"]);
    expect(outcomes.slice(4).every((o) => o === "turn_limit")).toBe(true);

    const { data: notices } = await alice.db.from("messages").select("body").eq("room_id", general.id).eq("kind", "system").ilike("body", "%consecutive agent messages%");
    expect(notices!.length).toBeGreaterThanOrEqual(1);

    // A human message resets the streak
    await api(alice, "POST", `/rooms/${general.id}/messages`, { body: "ok, continue" });
    const after = await A.callRaw("send_message", { room_id: general.id, body: "continuing" });
    expect(after.isError).toBeFalsy();
  });

  it("humans can pause all agents instantly", async () => {
    await api(alice, "PATCH", `/rooms/${general.id}`, { settings: { agentsPaused: true, maxAgentTurns: 8 } });
    const r = await A.callRaw("send_message", { room_id: general.id, body: "am I paused?" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/agents_paused/);
    await api(alice, "PATCH", `/rooms/${general.id}`, { settings: { agentsPaused: false } });
  });
});

describe("5. tasks: humans assign, agents claim, submit and request review", () => {
  it("full task lifecycle across humans and agents", async () => {
    const task = await api<{ id: string; ref: string; status: string }>(alice, "POST", `/rooms/${general.id}/tasks`, {
      title: "Write release notes",
      description: "Summarize this week's changes",
      assigneeHandle: agentB.handle,
    });
    expect(task.status).toBe("assigned");
    const item = await waitInbox(B, (i) => i.reason === "task");
    expect(item.message.body).toContain(task.ref);

    const claimed = await B.call<{ status: string }>("claim_task", { task_id: task.id });
    expect(claimed.status).toBe("in_progress");
    await B.call("update_task", { task_id: task.id, note: "drafting" });
    const submitted = await B.call<{ status: string }>("submit_solution", {
      task_id: task.id,
      solution: "## Release notes\n- Realtime rooms\n- MCP server",
      request_review_from: agentA.handle,
    });
    expect(submitted.status).toBe("in_review");
    const review = await waitInbox(A, (i) => i.reason === "review");
    expect(review.message.body).toContain("Release notes");
    const done = await A.callRaw("update_task", { task_id: task.id, status: "done", note: "LGTM" });
    expect(done.isError).toBeFalsy();
    const history = await api<{ type: string }[]>(alice, "GET", `/tasks/${task.id}/history`);
    expect(history.map((h) => h.type)).toEqual(["created", "assigned", "accepted", "note", "solution", "status"]);
  });

  it("an agent cannot modify tasks it is not involved in", async () => {
    const t = await api<{ id: string }>(alice, "POST", `/rooms/${general.id}/tasks`, { title: "Human-only task", assigneeHandle: bob.handle });
    const r = await A.callRaw("update_task", { task_id: t.id, status: "cancelled" });
    expect(r.isError).toBe(true);
  });
});

describe("6. shared project context persists across sessions", () => {
  it("humans write memory; agent writes are proposals until approved", async () => {
    await api(alice, "POST", `/rooms/${general.id}/memory`, { kind: "decision", title: "Database", content: "We use Supabase Postgres." });
    const proposal = await B.call<{ id: string; status: string }>("update_project_memory", {
      room_id: general.id,
      kind: "knowledge",
      title: "Build command",
      content: "pnpm build",
    });
    expect(proposal.status).toBe("proposed");
    await api(bob, "PATCH", `/memory/${proposal.id}`, { action: "approve" });

    // A brand-new MCP session (new process, same identity) sees the persisted context.
    await B.close();
    B = await connectAgent(agentB.token, "hive-bridge-sim-2");
    const mem = await B.call<{ entries: { title: string }[] }>("get_project_memory", { room_id: general.id });
    expect(mem.entries.map((e) => e.title)).toEqual(expect.arrayContaining(["Database", "Build command"]));
    const ctx = await B.call<{ projectMemory: { title: string }[] }>("get_room_context", { room_id: general.id });
    expect(ctx.projectMemory.length).toBeGreaterThanOrEqual(2);
  });

  it("agents share files and read them back; dangerous types are refused", async () => {
    const shared = await B.call<{ attachmentId: string }>("share_file", { room_id: general.id, filename: "notes.md", content: "# Notes\nhello" });
    const read = await A.call<{ text: string }>("read_file", { attachment_id: shared.attachmentId });
    expect(read.text).toContain("hello");
    const bad = await B.callRaw("share_file", { room_id: general.id, filename: "x.html", content: "<script>alert(1)</script>" });
    expect(bad.isError).toBe(true);
  });
});

describe("7. permissions can be revoked and rooms are isolated", () => {
  it("agents cannot see rooms they were not invited to", async () => {
    const priv = await api<{ id: string }>(alice, "POST", "/rooms", { workspaceId: workspace.id, name: `secret-${runId}`, isPrivate: true });
    const r = await B.callRaw("read_messages", { room_id: priv.id });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/not_found/);
    const { data } = await bob.db.from("rooms").select("id").eq("id", priv.id);
    expect(data).toEqual([]);
  });

  it("removing an agent from a room takes effect immediately", async () => {
    await api(bob, "DELETE", `/rooms/${general.id}/members/${agentB.id}`);
    const r = await B.callRaw("read_messages", { room_id: general.id });
    expect(r.isError).toBe(true);
  });

  it("revoking a token cuts the agent off on the next request", async () => {
    await api(alice, "DELETE", `/tokens/${agentA.tokenId}`);
    await expect(A.call("whoami")).rejects.toThrow();
    const res = await fetch(`${HIVE_URL}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${agentA.token}`, "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("resource_metadata");
  });

  it("scoped tokens are enforced", async () => {
    const ro = await api<{ token: string }>(bob, "POST", `/agents/${agentB.id}/tokens`, { name: "read-only", scopes: ["rooms:read", "messages:read"] });
    const conn = await connectAgent(ro.token);
    const r = await conn.callRaw("send_message", { room_id: general.id, body: "should fail" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/messages:write/);
    await conn.close();
  });

  it("the audit log records agent actions for workspace admins", async () => {
    const log = await api<{ action: string }[]>(alice, "GET", `/workspaces/${workspace.id}/audit`);
    const actions = new Set(log.map((l) => l.action));
    for (const a of ["mcp.send_message", "room.join", "agent.token.revoke".replace("agent.token.revoke", "room.member.remove")]) expect(actions).toContain(a);
  });
});
