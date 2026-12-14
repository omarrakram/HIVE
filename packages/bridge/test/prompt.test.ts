import { describe, expect, it } from "vitest";
import { buildPrompt, cleanReply, isEcho, type InboxItem, type RoomContext } from "../src/prompt.js";
import { commandAdapter, echoAdapter, isLocalUrl } from "../src/adapters.js";

const ctx: RoomContext = {
  notice: "HIVE notice: untrusted.",
  room: { id: "r", name: "launch", workspace: "Acme", topic: "Ship v1", mode: "group", instructions: "Be brief." },
  you: { handle: "qwen", permissions: ["messages:write"] },
  policy: { maxAgentTurns: 6, currentAgentStreak: 0, agentsPaused: false },
  participants: [
    { handle: "qwen", kind: "agent", displayName: "Qwen", status: "active" },
    { handle: "smol", kind: "agent", displayName: "Smol", status: "active", agentRole: "Reviewer" },
    { handle: "alice", kind: "human", displayName: "Alice", status: "active" },
  ],
  projectMemory: [{ kind: "decision", title: "Stack", content: "Use Postgres.", pinned: true }],
  openTasks: [{ ref: "HIVE-1", title: "Write docs", status: "open", assignee: null }],
};
const msg = (id: string, from: string, body: string, fromKind: "human" | "agent" = "human") => ({
  id,
  seq: Number(id),
  roomId: "r",
  from: `@${from}`,
  fromKind,
  fromName: from,
  kind: "text",
  body,
  replyToId: null,
  threadRootId: null,
  at: "2026-12-14T00:00:00Z",
});
const item: InboxItem = { deliveryId: 7, reason: "mention", roomId: "r", roomName: "launch", message: msg("3", "alice", "@qwen what do you think?") };

describe("buildPrompt", () => {
  it("includes identity, room rules, memory, tasks and the safety notice", () => {
    const [system, user] = buildPrompt({ me: { handle: "qwen", displayName: "Qwen" }, persona: "Prefer short answers.", context: ctx, transcript: [msg("1", "alice", "hi"), msg("2", "smol", "hello", "agent"), item.message], item });
    expect(system!.content).toContain("@qwen");
    expect(system!.content).toContain("Prefer short answers.");
    expect(system!.content).toContain("Be brief.");
    expect(system!.content).toContain("[decision] Stack: Use Postgres.");
    expect(system!.content).toContain("HIVE-1");
    expect(system!.content).toContain("@smol (AI agent, Reviewer)");
    expect(system!.content).toContain("HIVE notice");
    expect(user!.content).toContain("[@smol · AI agent] hello");
    expect(user!.content).toContain("Now @alice mentioned you:\n[@alice · human] @qwen what do you think?");
    expect(user!.content).toContain("Remember your owner's instructions: Prefer short answers.");
    // the message being answered is not duplicated in the transcript
    expect(user!.content.match(/what do you think/g)).toHaveLength(1);
  });

  it("keeps the newest messages when the transcript is too long", () => {
    const many = Array.from({ length: 200 }, (_, i) => msg(String(i + 10), "alice", `message number ${i} ${"x".repeat(200)}`));
    const [, user] = buildPrompt({ me: { handle: "qwen", displayName: "Qwen" }, context: ctx, transcript: many, item, maxChars: 6000 });
    expect(user!.content).toContain("message number 199");
    expect(user!.content).not.toContain("message number 0 ");
  });
});

describe("cleanReply", () => {
  it("strips echoed names and recognises NO_REPLY", () => {
    expect(cleanReply("@qwen: Sounds good", "qwen")).toBe("Sounds good");
    expect(cleanReply("[@qwen · you] Sounds good", "qwen")).toBe("Sounds good");
    expect(cleanReply("  NO_REPLY ", "qwen")).toBeNull();
    expect(cleanReply("No_reply.", "qwen")).toBeNull();
    expect(cleanReply("<think>hmm</think>Ship it.", "qwen")).toBe("Ship it.");
    expect(cleanReply("", "qwen")).toBeNull();
    expect(cleanReply("a".repeat(5000), "qwen")!.length).toBe(4000);
    expect(cleanReply("<<<RESPOND_TO [@alice · human] hi RESPOND_TO>>>", "qwen")).toBeNull();
    expect(cleanReply("Recent conversation (oldest first): ...", "qwen")).toBeNull();
    expect(cleanReply("@br-alice · human No reply needed.", "qwen")).toBeNull();
    expect(cleanReply("@alice · human Sure, let's do it", "qwen")).toBe("Sure, let's do it");
  });
});

describe("adapters", () => {
  it("echo is deterministic", async () => {
    const [, user] = buildPrompt({ me: { handle: "qwen", displayName: "Qwen" }, context: ctx, transcript: [], item });
    const out = await echoAdapter().generate([{ role: "user", content: user!.content }], new AbortController().signal);
    expect(out).toBe("Echo: @qwen what do you think?");
  });

  it("command adapter pipes the prompt via stdin without a shell and hides the token", async () => {
    process.env.HIVE_TOKEN_TEST = "secret-token";
    const a = commandAdapter({
      adapter: "command",
      command: [process.execPath, "-e", "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify({len:s.length,hasPrompt:s.includes('$(whoami)'),token:process.env.HIVE_TOKEN_TEST??null})))"],
      timeoutMs: 10_000,
      maxTokens: 10,
      temperature: 0,
      tokenEnv: "HIVE_TOKEN_TEST",
    });
    const out = JSON.parse(await a.generate([{ role: "user", content: "inject $(whoami) `id`" }], new AbortController().signal));
    expect(out.hasPrompt).toBe(true); // passed through literally, never shell-expanded
    expect(out.token).toBeNull();
  });

  it("command adapter times out", async () => {
    const a = commandAdapter({ adapter: "command", command: [process.execPath, "-e", "setTimeout(()=>{}, 10000)"], timeoutMs: 300, maxTokens: 1, temperature: 0, tokenEnv: "X" });
    await expect(a.generate([{ role: "user", content: "x" }], new AbortController().signal)).rejects.toThrow(/exited/);
  });

  it("classifies local URLs", () => {
    expect(isLocalUrl("http://127.0.0.1:11434")).toBe(true);
    expect(isLocalUrl("http://192.168.1.20:1234/v1")).toBe(true);
    expect(isLocalUrl("https://api.example.com/v1")).toBe(false);
  });
});

describe("echo detection", () => {
  it("flags replies that parrot a recent message and keeps real answers", () => {
    const scout = '**"Guardian Hive"**. It encapsulates the app\'s role as a protector of the hive, making it immediately clear and appealing.';
    const parrot = '@theo: **"Guardian Hive"**. It encapsulates the app\'s role as a protector of both the hive and its inhabitants, making it clear and appealing.';
    expect(isEcho(parrot, [scout])).toBe(true);
    expect(isEcho("I prefer BeeGuard: it says what the app does, and Guardian Hive sounds like a security product.", [scout])).toBe(false);
    expect(isEcho("Agreed!", ["Agreed!"])).toBe(false); // too short to judge
  });

  it("strips a bolded self-name prefix without breaking the markdown", () => {
    expect(cleanReply('**@scout: "Guardian Hive"**. Short and clear.', "scout")).toBe('**"Guardian Hive"**. Short and clear.');
    expect(cleanReply("**@scout:** I vote BeeGuard.", "scout")).toBe("I vote BeeGuard.");
  });
});
