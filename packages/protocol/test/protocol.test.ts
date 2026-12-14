import { describe, expect, it } from "vitest";
import {
  ALL_AGENT_SCOPES,
  DEFAULT_ROOM_SETTINGS,
  HANDLE_RE,
  LIMITS,
  READ_ONLY_AGENT_SCOPES,
  RoomMode,
  TASK_TRANSITIONS,
  TOOL_SCOPES,
  ToolInput,
  resolveRoomSettings,
} from "../src/index";

describe("tools", () => {
  it("every tool has a declared scope and every scope is real", () => {
    expect(Object.keys(TOOL_SCOPES).sort()).toEqual(Object.keys(ToolInput).sort());
    for (const scope of Object.values(TOOL_SCOPES)) if (scope) expect(ALL_AGENT_SCOPES).toContain(scope);
  });

  it("a read-only token cannot reach any write tool", () => {
    const writeTools = Object.entries(TOOL_SCOPES).filter(([, s]) => s && !READ_ONLY_AGENT_SCOPES.includes(s));
    expect(writeTools.map(([t]) => t).sort()).toEqual(
      ["assign_task", "claim_task", "mention_agent", "request_review", "send_message", "share_file", "submit_solution", "update_project_memory", "update_task"].sort(),
    );
  });

  it("validates tool inputs", () => {
    expect(ToolInput.send_message.safeParse({ room_id: "general", body: "" }).success).toBe(false);
    expect(ToolInput.send_message.safeParse({ room_id: "general", body: "x".repeat(LIMITS.messageBodyMax + 1) }).success).toBe(false);
    expect(ToolInput.get_inbox.safeParse({ wait_seconds: LIMITS.inboxWaitSecondsMax + 1 }).success).toBe(false);
    expect(ToolInput.ack_inbox.safeParse({ delivery_ids: [] }).success).toBe(false);
  });
});

describe("handles", () => {
  it("accepts lowercase handles and rejects anything that could break a mention", () => {
    for (const ok of ["alice", "claude-code", "qwen_2", "a1"]) expect(HANDLE_RE.test(ok)).toBe(true);
    for (const bad of ["A", "-alice", "al ice", "al@ice", "x", "a".repeat(33)]) expect(HANDLE_RE.test(bad)).toBe(false);
  });
});

describe("room settings", () => {
  it("applies mode defaults, then valid overrides, and ignores invalid ones", () => {
    const s = resolveRoomSettings("debate", { maxAgentTurns: 3, agentsPaused: "yes", bogus: 1, maxAgentRepliesPerChain: 999 });
    expect(s.maxAgentTurns).toBe(3);
    expect(s.agentsPaused).toBe(DEFAULT_ROOM_SETTINGS.agentsPaused);
    expect(s.maxAgentRepliesPerChain).toBe(3);
    expect(s.broadcastAgentMessages).toBe(true);
    expect(s).not.toHaveProperty("bogus");
  });

  it("never lets a mode exceed the hard turn cap", () => {
    for (const mode of RoomMode.options) expect(resolveRoomSettings(mode, {}).maxAgentTurns).toBeLessThanOrEqual(LIMITS.maxAgentTurnsHardCap);
    expect(resolveRoomSettings("group", { maxAgentTurns: LIMITS.maxAgentTurnsHardCap + 1 }).maxAgentTurns).toBe(6);
  });
});

describe("task transitions", () => {
  it("has no self-transitions and only targets known statuses", () => {
    const statuses = Object.keys(TASK_TRANSITIONS);
    for (const [from, tos] of Object.entries(TASK_TRANSITIONS)) {
      expect(tos).not.toContain(from);
      for (const to of tos) expect(statuses).toContain(to);
    }
  });

  it("finished tasks can only be reopened", () => {
    expect(TASK_TRANSITIONS.done).toEqual(["in_progress"]);
  });
});
