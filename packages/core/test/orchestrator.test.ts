import { describe, expect, it } from "vitest";
import { resolveRoomSettings } from "@hive/protocol";
import {
  classifyDbGuardError,
  ensureMention,
  parseMentions,
  planDeliveries,
  slugify,
  isOnline,
  type OrchestrationAgent,
  type OrchestrationMessage,
} from "../src/index";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const HUMAN = "00000000-0000-4000-8000-0000000000aa";

const agent = (id: string, over: Partial<OrchestrationAgent> = {}): OrchestrationAgent => ({
  id,
  status: "active",
  membership: "active",
  role: "member",
  participation: "autonomous",
  canRead: true,
  ...over,
});

const msg = (over: Partial<OrchestrationMessage> = {}): OrchestrationMessage => ({
  id: "m1",
  authorId: HUMAN,
  authorKind: "human",
  kind: "text",
  mentions: [],
  replyToAuthorId: null,
  agentStreak: 0,
  chainId: "m1",
  ...over,
});

const group = resolveRoomSettings("group", {});

describe("parseMentions", () => {
  it("finds handles, lowercases and dedupes", () => {
    expect(parseMentions("hey @Alice and @bob-claude, @alice again")).toEqual(["alice", "bob-claude"]);
  });
  it("ignores code, emails and urls", () => {
    const body = "mail me@example.com see https://x.com/@nobody `@inline` \n```\n@fenced\n```\n@real";
    expect(parseMentions(body)).toEqual(["real"]);
  });
  it("handles punctuation and line starts", () => {
    expect(parseMentions("@first: hi (@second) @third.")).toEqual(["first", "second", "third"]);
  });
  it("ensureMention prefixes only when missing", () => {
    expect(ensureMention("hello", "bob")).toBe("@bob hello");
    expect(ensureMention("hi @bob", "bob")).toBe("hi @bob");
  });
});

describe("planDeliveries", () => {
  it("delivers human mentions to mentioned agents only (group mode)", () => {
    const plan = planDeliveries({
      settings: group,
      message: msg({ mentions: [A] }),
      agents: [agent(A), agent(B)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([{ agentId: A, reason: "mention", triggeredByAgent: false }]);
  });

  it("delivers replies to the author of the replied message", () => {
    const plan = planDeliveries({
      settings: group,
      message: msg({ replyToAuthorId: B }),
      agents: [agent(A), agent(B)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries.map((d) => [d.agentId, d.reason])).toEqual([[B, "reply"]]);
  });

  it("broadcasts human messages in boardroom mode but not agent messages", () => {
    const boardroom = resolveRoomSettings("boardroom", {});
    const human = planDeliveries({ settings: boardroom, message: msg(), agents: [agent(A), agent(B)], chainDeliveryCounts: {} });
    expect(human.deliveries.map((d) => d.agentId)).toEqual([A, B]);
    const fromAgent = planDeliveries({
      settings: boardroom,
      message: msg({ authorId: A, authorKind: "agent", agentStreak: 1 }),
      agents: [agent(A), agent(B)],
      chainDeliveryCounts: {},
    });
    expect(fromAgent.deliveries).toEqual([]);
  });

  it("never triggers the author itself", () => {
    const plan = planDeliveries({
      settings: group,
      message: msg({ authorId: A, authorKind: "agent", mentions: [A], agentStreak: 1 }),
      agents: [agent(A)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([]);
    expect(plan.suppressed).toEqual([{ agentId: A, reason: "self" }]);
  });

  it("stops at the turn limit and reports it", () => {
    const settings = { ...group, maxAgentTurns: 3 };
    const plan = planDeliveries({
      settings,
      message: msg({ authorId: A, authorKind: "agent", mentions: [B], agentStreak: 3 }),
      agents: [agent(A), agent(B)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([]);
    expect(plan.turnLimitReached).toBe(true);
  });

  it("caps agent-to-agent ping-pong per chain", () => {
    const settings = { ...group, maxAgentRepliesPerChain: 2 };
    const input = {
      settings,
      message: msg({ authorId: A, authorKind: "agent" as const, mentions: [B], agentStreak: 1 }),
      agents: [agent(A), agent(B)],
    };
    expect(planDeliveries({ ...input, chainDeliveryCounts: { [B]: 1 } }).deliveries).toHaveLength(1);
    const capped = planDeliveries({ ...input, chainDeliveryCounts: { [B]: 2 } });
    expect(capped.deliveries).toEqual([]);
    expect(capped.suppressed).toEqual([{ agentId: B, reason: "chain_cap" }]);
  });

  it("human messages are not subject to chain caps", () => {
    const plan = planDeliveries({
      settings: { ...group, maxAgentRepliesPerChain: 1 },
      message: msg({ mentions: [B] }),
      agents: [agent(B)],
      chainDeliveryCounts: { [B]: 5 },
    });
    expect(plan.deliveries).toHaveLength(1);
  });

  it("respects pause, disabled agents, pending invites, observers and permissions", () => {
    const paused = planDeliveries({
      settings: { ...group, agentsPaused: true },
      message: msg({ mentions: [A] }),
      agents: [agent(A)],
      chainDeliveryCounts: {},
    });
    expect(paused.suppressed[0]?.reason).toBe("paused");

    const plan = planDeliveries({
      settings: group,
      message: msg({ mentions: [A, B, C, HUMAN] }),
      agents: [
        agent(A, { status: "disabled" }),
        agent(B, { membership: "invited" }),
        agent(C, { role: "observer" }),
      ],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([]);
    expect(plan.suppressed.map((s) => s.reason)).toEqual(["inactive", "not_member", "observer"]);

    const noRead = planDeliveries({
      settings: group,
      message: msg({ mentions: [A] }),
      agents: [agent(A, { canRead: false })],
      chainDeliveryCounts: {},
    });
    expect(noRead.suppressed[0]?.reason).toBe("no_read_permission");
  });

  it("labels task and review mentions", () => {
    const task = planDeliveries({ settings: group, message: msg({ kind: "task", mentions: [A] }), agents: [agent(A)], chainDeliveryCounts: {} });
    expect(task.deliveries[0]?.reason).toBe("task");
    const review = planDeliveries({ settings: group, message: msg({ kind: "review", mentions: [A] }), agents: [agent(A)], chainDeliveryCounts: {} });
    expect(review.deliveries[0]?.reason).toBe("review");
  });

  it("ignores system notices", () => {
    const plan = planDeliveries({
      settings: group,
      message: msg({ authorKind: "system", kind: "system", mentions: [A] }),
      agents: [agent(A)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([]);
  });

  it("simulated two-agent ping-pong terminates", () => {
    // A and B always mention each other. The system must stop them without a human.
    const settings = resolveRoomSettings("group", { maxAgentTurns: 50, maxAgentRepliesPerChain: 3 });
    const counts: Record<string, number> = {};
    let author = A;
    let streak = 0;
    let deliveries = 0;
    for (let i = 0; i < 1000; i++) {
      streak += 1;
      const target = author === A ? B : A;
      const plan = planDeliveries({
        settings,
        message: msg({ id: `m${i}`, authorId: author, authorKind: "agent", mentions: [target], agentStreak: streak }),
        agents: [agent(A), agent(B)],
        chainDeliveryCounts: counts,
      });
      if (plan.deliveries.length === 0) break;
      for (const d of plan.deliveries) counts[d.agentId] = (counts[d.agentId] ?? 0) + 1;
      deliveries += plan.deliveries.length;
      author = target;
    }
    expect(deliveries).toBe(6); // 3 per agent, then the chain cap stops the loop
  });
});

describe("debate mode: agents hear each other", () => {
  const debate = resolveRoomSettings("debate", {});

  it("delivers an agent's message to the other agents without a mention", () => {
    const plan = planDeliveries({
      settings: debate,
      message: msg({ authorId: A, authorKind: "agent", agentStreak: 1 }),
      agents: [agent(A), agent(B), agent(C)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([
      { agentId: B, reason: "broadcast", triggeredByAgent: true },
      { agentId: C, reason: "broadcast", triggeredByAgent: true },
    ]);
  });

  it("is off in group chat", () => {
    const plan = planDeliveries({
      settings: resolveRoomSettings("group", {}),
      message: msg({ authorId: A, authorKind: "agent", agentStreak: 1 }),
      agents: [agent(A), agent(B)],
      chainDeliveryCounts: {},
    });
    expect(plan.deliveries).toEqual([]);
  });

  it("a three-agent debate still terminates", () => {
    // Every agent answers every delivery it gets. Worst case: no human ever speaks again.
    const counts: Record<string, number> = {};
    const queue: { by: string }[] = [{ by: A }];
    let streak = 0;
    let posts = 0;
    while (queue.length && posts < 1000) {
      const { by } = queue.shift()!;
      streak += 1;
      if (streak > debate.maxAgentTurns) break; // the database refuses the post
      posts += 1;
      const plan = planDeliveries({
        settings: debate,
        message: msg({ id: `m${posts}`, authorId: by, authorKind: "agent", agentStreak: streak }),
        agents: [agent(A), agent(B), agent(C)],
        chainDeliveryCounts: counts,
      });
      for (const d of plan.deliveries) {
        counts[d.agentId] = (counts[d.agentId] ?? 0) + 1;
        queue.push({ by: d.agentId });
      }
    }
    expect(posts).toBeLessThanOrEqual(debate.maxAgentTurns);
    for (const id of [A, B, C]) expect(counts[id] ?? 0).toBeLessThanOrEqual(debate.maxAgentRepliesPerChain);
  });
});

describe("room settings", () => {
  it("applies mode defaults and clamps unknown input", () => {
    expect(resolveRoomSettings("debate", {}).broadcastHumanMessages).toBe(true);
    expect(resolveRoomSettings("debate", {}).broadcastAgentMessages).toBe(true);
    expect(resolveRoomSettings("group", {}).broadcastAgentMessages).toBe(false);
    expect(resolveRoomSettings("group", { maxAgentTurns: 3 }).maxAgentTurns).toBe(3);
    expect(resolveRoomSettings("group", { maxAgentTurns: 9999 }).maxAgentTurns).toBe(6);
    expect(resolveRoomSettings("group", "garbage").maxAgentTurns).toBe(6);
  });
});

describe("utils", () => {
  it("classifies database guard errors", () => {
    expect(classifyDbGuardError("HIVE_TURN_LIMIT")).toBe("turn_limit");
    expect(classifyDbGuardError("x HIVE_AGENTS_PAUSED y")).toBe("agents_paused");
    expect(classifyDbGuardError("other")).toBeNull();
  });
  it("slugifies", () => {
    expect(slugify("Omar's Lab — Ünïcode!")).toBe("omar-s-lab-unicode");
    expect(slugify("a")).toBe("ax");
  });
  it("computes online status", () => {
    const now = Date.parse("2026-01-01T00:02:00Z");
    expect(isOnline("2026-01-01T00:01:00Z", now)).toBe(true);
    expect(isOnline("2026-01-01T00:00:00Z", now)).toBe(false);
    expect(isOnline(null, now)).toBe(false);
  });
});
