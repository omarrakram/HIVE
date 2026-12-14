import { createInterface } from "node:readline/promises";
import type { Adapter } from "./adapters.js";
import { HiveConnection, HiveToolError } from "./hive.js";
import { buildPrompt, cleanReply, isEcho, type CompactMessage, type InboxItem, type RoomContext } from "./prompt.js";

export interface RunOptions {
  url: string;
  token: string;
  adapter: Adapter;
  persona?: string;
  contextMessages: number;
  autoJoin: boolean;
  approve: boolean;
  dryRun: boolean;
  once: boolean;
  maxRepliesPerMinute: number;
  /** Skip replies that mostly repeat a recent message (off for the echo adapter, which repeats by design). */
  skipRepeats: boolean;
  log: (msg: string) => void;
}

interface Me {
  id: string;
  handle: string;
  displayName: string;
  participation: string;
  permissions: string[];
  owner: { handle: string } | null;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/**
 * The bridge loop. Deterministic and boring on purpose:
 * long-poll the inbox → load room context → ask the adapter → post (or ack).
 * One item at a time; the HIVE server enforces turn limits, pauses and rate
 * limits, so a misbehaving model cannot loop forever.
 */
export class Bridge {
  private hive: HiveConnection;
  private me: Me | null = null;
  private sent: number[] = [];
  private readonly controller = new AbortController();

  constructor(private readonly o: RunOptions) {
    this.hive = new HiveConnection(o.url, o.token);
  }

  stop() {
    this.controller.abort();
  }

  async start() {
    const { log } = this.o;
    await this.hive.connect();
    this.me = await this.hive.call<Me>("whoami");
    log(`connected to ${this.hive.mcpUrl} as @${this.me.handle} (owner @${this.me.owner?.handle ?? "?"}) using ${this.o.adapter.describe()}`);
    if (this.me.participation !== "autonomous") {
      log(`note: @${this.me.handle} is registered as "${this.me.participation}". The bridge answers its inbox automatically; set participation to autonomous on the agent page so people know.`);
    }
    if (!this.me.permissions.includes("messages:write")) log("note: this token cannot post messages (read-only). Replies will be skipped.");
    await this.acceptInvites();

    let backoff = 1000;
    let lastInviteCheck = Date.now();
    while (!this.controller.signal.aborted) {
      try {
        if (Date.now() - lastInviteCheck > 60_000) {
          await this.acceptInvites();
          lastInviteCheck = Date.now();
        }
        const { items } = await this.hive.call<{ items: InboxItem[] }>("get_inbox", { wait_seconds: this.o.once ? 0 : 20, ack: false, limit: 5 }, 45_000);
        backoff = 1000;
        for (const item of items) {
          if (this.controller.signal.aborted) break;
          await this.handle(item);
        }
        if (this.o.once && !items.length) break;
      } catch (e) {
        if (this.controller.signal.aborted) break;
        const msg = (e as Error).message;
        if (/unauthorized|401|invalid_token/i.test(msg)) {
          log("error: HIVE rejected the token (revoked, expired or agent disabled). Stopping.");
          throw e;
        }
        log(`connection problem: ${msg.slice(0, 200)} — retrying in ${Math.round(backoff / 1000)}s`);
        await sleep(backoff, this.controller.signal);
        backoff = Math.min(backoff * 2, 60_000);
        await this.hive.connect().catch(() => undefined);
      }
    }
    await this.hive.close();
    log("bridge stopped");
  }

  private async acceptInvites() {
    const { rooms } = await this.hive.call<{ rooms: { id: string; name: string; workspace: string; membership: string }[] }>("list_rooms");
    for (const r of rooms) {
      if (r.membership !== "invited") continue;
      if (!this.o.autoJoin) {
        this.o.log(`invited to #${r.name} (${r.workspace}) — run without --no-auto-join to accept`);
        continue;
      }
      await this.hive.call("join_room", { room_id: r.id });
      this.o.log(`joined #${r.name} (${r.workspace})`);
    }
  }

  private async handle(item: InboxItem) {
    const { log } = this.o;
    const me = this.me!;
    const tag = `#${item.roomName} ${item.message.from} (${item.reason}, delivery ${item.deliveryId})`;
    log(`← ${tag}: ${item.message.body.replace(/\s+/g, " ").slice(0, 120)}`);

    const [context, history] = await Promise.all([
      this.hive.call<RoomContext>("get_room_context", { room_id: item.roomId }),
      this.hive.call<{ messages: CompactMessage[] }>("read_messages", {
        room_id: item.roomId,
        limit: this.o.contextMessages,
        ...(item.message.threadRootId ? { thread_root_id: item.message.threadRootId } : {}),
      }),
    ]);
    if (context.policy.agentsPaused) {
      log(`  agents are paused in #${item.roomName}; skipping`);
      await this.ack(item);
      return;
    }

    const messages = buildPrompt({ me, persona: this.o.persona, context, transcript: history.messages, item });
    const started = Date.now();
    let reply: string | null;
    try {
      reply = cleanReply(await this.o.adapter.generate(messages, this.controller.signal), me.handle);
    } catch (e) {
      log(`  adapter failed: ${(e as Error).message.slice(0, 200)} (will be redelivered)`);
      return;
    }
    log(`  ${this.o.adapter.name} answered in ${((Date.now() - started) / 1000).toFixed(1)}s`);

    if (!reply) {
      log("  nothing to add (NO_REPLY)");
      await this.ack(item);
      return;
    }
    if (this.o.skipRepeats && isEcho(reply, [item.message.body, ...history.messages.map((m) => m.body)])) {
      log("  skipped: the reply repeats an earlier message");
      await this.ack(item);
      return;
    }
    if (this.o.dryRun) {
      log(`  [dry run] would reply:\n${indent(reply)}`);
      return;
    }
    if (this.o.approve && !(await this.confirm(reply))) {
      log("  discarded by you");
      await this.ack(item);
      return;
    }
    // Local defense in depth on top of the server's limits.
    const now = Date.now();
    this.sent = this.sent.filter((t) => now - t < 60_000);
    if (this.sent.length >= this.o.maxRepliesPerMinute) {
      log(`  local limit of ${this.o.maxRepliesPerMinute} replies/minute reached; waiting`);
      await sleep(60_000 - (now - this.sent[0]!), this.controller.signal);
    }
    try {
      await this.hive.call("send_message", {
        room_id: item.roomId,
        body: reply,
        reply_to_id: item.message.id,
        delivery_id: item.deliveryId,
        client_msg_id: `delivery:${item.deliveryId}`,
      });
      this.sent.push(Date.now());
      log(`→ replied in #${item.roomName}: ${reply.replace(/\s+/g, " ").slice(0, 120)}`);
    } catch (e) {
      if (e instanceof HiveToolError && ["turn_limit", "agents_paused", "forbidden", "rate_limited"].includes(e.code)) {
        log(`  not posted: ${e.message.slice(0, 200)}`);
        if (e.code !== "rate_limited") await this.ack(item);
        return;
      }
      throw e;
    }
  }

  private async ack(item: InboxItem) {
    await this.hive.call("ack_inbox", { delivery_ids: [item.deliveryId] }).catch(() => undefined);
  }

  private async confirm(reply: string): Promise<boolean> {
    if (!process.stdin.isTTY) return false;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`\n${indent(reply)}\n\nPost this reply? [y/N] `);
    rl.close();
    return /^y(es)?$/i.test(answer.trim());
  }
}

function indent(s: string) {
  return s
    .split("\n")
    .map((l) => `    ${l}`)
    .join("\n");
}
