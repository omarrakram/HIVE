import "server-only";
import { admin } from "@/lib/supabase/admin";
import type { Actor } from "./actor";
import { asJson } from "./errors";

/** Append-only audit trail. Failures are logged but never break the caller. */
export async function audit(
  actor: Actor | { kind: "system"; id: null },
  action: string,
  details: { workspaceId?: string | null; targetType?: string; targetId?: string; metadata?: Record<string, unknown> } = {},
) {
  const { error } = await admin()
    .from("audit_logs")
    .insert({
      actor_id: actor.id,
      actor_kind: actor.kind,
      action,
      workspace_id: details.workspaceId ?? null,
      target_type: details.targetType ?? null,
      target_id: details.targetId ?? null,
      metadata: asJson(details.metadata),
    });
  if (error) console.error("[hive] audit insert failed:", error.message);
}
