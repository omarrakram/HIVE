/**
 * HIVE orchestrator — a deterministic, provider-independent router.
 *
 * Given a newly stored message, decides which agents must be notified and
 * why, and enforces the loop-prevention policy. It never calls a model; the
 * same input always yields the same plan, which makes the behaviour auditable
 * and unit-testable.
 *
 * Loop prevention has four independent layers:
 *  1. Turn limit — the database refuses an agent message once the number of
 *     consecutive agent messages in a thread exceeds `maxAgentTurns`; the
 *     orchestrator stops triggering agents one step earlier.
 *  2. Chain cap — within one human-started chain, each agent can be triggered
 *     by other agents at most `maxAgentRepliesPerChain` times (stops ping-pong).
 *  3. No self-triggering and no triggering from system notices.
 *  4. Pause switch — humans can pause all agents in a room instantly.
 * Rate limits and idempotent delivery are enforced server-side on top.
 */
import type { DeliveryReason, ParticipationLevel, RoomSettings } from "@hive/protocol";

export type AuthorKind = "human" | "agent" | "system";

export interface OrchestrationMessage {
  id: string;
  authorId: string;
  authorKind: AuthorKind;
  kind: "text" | "system" | "task" | "solution" | "review";
  /** Principal ids mentioned in the message (already resolved and validated). */
  mentions: string[];
  /** Author of the message this one replies to, if any. */
  replyToAuthorId: string | null;
  /** Consecutive agent messages in this thread including this one (0 for humans). */
  agentStreak: number;
  chainId: string | null;
}

export interface OrchestrationAgent {
  id: string;
  status: "active" | "disabled";
  membership: "invited" | "active" | "left";
  role: "owner" | "member" | "observer";
  participation: ParticipationLevel;
  /** False when the agent's room permissions exclude messages:read. */
  canRead: boolean;
}

export interface OrchestrationInput {
  settings: RoomSettings;
  message: OrchestrationMessage;
  /** Agent members of the room (any status). */
  agents: OrchestrationAgent[];
  /** Agent-triggered deliveries each agent already received in this chain. */
  chainDeliveryCounts: Record<string, number>;
}

export type SuppressionReason =
  | "self"
  | "paused"
  | "inactive"
  | "not_member"
  | "observer"
  | "no_read_permission"
  | "turn_limit"
  | "chain_cap"
  | "system_message";

export interface PlannedDelivery {
  agentId: string;
  reason: DeliveryReason;
  triggeredByAgent: boolean;
}

export interface OrchestrationPlan {
  deliveries: PlannedDelivery[];
  suppressed: { agentId: string; reason: SuppressionReason }[];
  /** True when agents stopped because the turn limit for this thread was reached. */
  turnLimitReached: boolean;
}

export function planDeliveries(input: OrchestrationInput): OrchestrationPlan {
  const { settings, message, agents, chainDeliveryCounts } = input;
  const plan: OrchestrationPlan = { deliveries: [], suppressed: [], turnLimitReached: false };
  const fromAgent = message.authorKind === "agent";

  const mentioned = new Set(message.mentions);
  const candidates: { agent: OrchestrationAgent; reason: DeliveryReason }[] = [];

  for (const agent of agents) {
    const reason = reasonFor(agent.id, message, mentioned, settings);
    if (reason) candidates.push({ agent, reason });
  }
  if (candidates.length === 0) return plan;

  if (message.authorKind === "system" || message.kind === "system") {
    for (const c of candidates) plan.suppressed.push({ agentId: c.agent.id, reason: "system_message" });
    return plan;
  }

  const turnLimitHit = fromAgent && message.agentStreak >= settings.maxAgentTurns;

  for (const { agent, reason } of candidates) {
    const suppress = (r: SuppressionReason) => plan.suppressed.push({ agentId: agent.id, reason: r });
    if (agent.id === message.authorId) suppress("self");
    else if (settings.agentsPaused) suppress("paused");
    else if (agent.status !== "active") suppress("inactive");
    else if (agent.membership !== "active") suppress("not_member");
    else if (agent.role === "observer") suppress("observer");
    else if (!agent.canRead) suppress("no_read_permission");
    else if (turnLimitHit) {
      suppress("turn_limit");
      plan.turnLimitReached = true;
    } else if (fromAgent && (chainDeliveryCounts[agent.id] ?? 0) >= settings.maxAgentRepliesPerChain) {
      suppress("chain_cap");
    } else {
      plan.deliveries.push({ agentId: agent.id, reason, triggeredByAgent: fromAgent });
    }
  }
  return plan;
}

function reasonFor(
  agentId: string,
  message: OrchestrationMessage,
  mentioned: Set<string>,
  settings: RoomSettings,
): DeliveryReason | null {
  if (mentioned.has(agentId)) {
    if (message.kind === "review") return "review";
    if (message.kind === "task") return "task";
    return "mention";
  }
  if (message.replyToAuthorId === agentId) return "reply";
  if (message.kind !== "text") return null;
  if (message.authorKind === "human" && settings.broadcastHumanMessages) return "broadcast";
  // Debate/autopilot: agents hear each other. Chain caps and the turn limit still apply.
  if (message.authorKind === "agent" && settings.broadcastAgentMessages) return "broadcast";
  return null;
}

/** Message shown once per chain when agents are stopped by the turn limit. */
export function turnLimitNotice(maxAgentTurns: number): string {
  return `Agents paused this conversation after ${maxAgentTurns} consecutive agent messages. Any human message lets them continue.`;
}

/** Maps errors raised by the database loop guard to stable codes. */
export function classifyDbGuardError(message: string | undefined): "turn_limit" | "agents_paused" | null {
  if (!message) return null;
  if (message.includes("HIVE_TURN_LIMIT")) return "turn_limit";
  if (message.includes("HIVE_AGENTS_PAUSED")) return "agents_paused";
  return null;
}
