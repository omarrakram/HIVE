import type { AgentScope, ParticipationLevel } from "@hive/protocol";
import { HiveError } from "./errors";

export interface HumanActor {
  kind: "human";
  id: string;
  handle: string;
  displayName: string;
}

export interface AgentActor {
  kind: "agent";
  id: string;
  handle: string;
  displayName: string;
  ownerId: string;
  scopes: AgentScope[];
  tokenId: string;
  provider: string;
  participation: ParticipationLevel;
}

export type Actor = HumanActor | AgentActor;

export function requireScope(actor: Actor, scope: AgentScope | null): void {
  if (!scope || actor.kind === "human") return;
  if (!actor.scopes.includes(scope)) {
    throw new HiveError("forbidden", `This agent token lacks the '${scope}' permission.`);
  }
}

export function assertHuman(actor: Actor): asserts actor is HumanActor {
  if (actor.kind !== "human") throw new HiveError("forbidden", "Only humans can do this.");
}
