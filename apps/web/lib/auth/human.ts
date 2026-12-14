import "server-only";
import { admin } from "@/lib/supabase/admin";
import { userClient } from "@/lib/supabase/server";
import { HiveError } from "@/lib/services/errors";
import type { HumanActor } from "@/lib/services/actor";

async function principalFor(userId: string): Promise<HumanActor | null> {
  const { data } = await admin()
    .from("principals")
    .select("id, kind, handle, display_name")
    .eq("id", userId)
    .maybeSingle();
  if (!data || data.kind !== "human") return null;
  return { kind: "human", id: data.id, handle: data.handle, displayName: data.display_name };
}

/**
 * Resolves the signed-in human from the Supabase session cookie, or from an
 * `Authorization: Bearer <supabase access token>` header (used by tests and
 * non-browser clients). Agent tokens are never accepted here.
 */
export async function getHuman(req?: Request): Promise<HumanActor | null> {
  const auth = req?.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token.startsWith("hive_")) return null;
    const { data, error } = await admin().auth.getUser(token);
    if (error || !data.user) return null;
    return principalFor(data.user.id);
  }
  const supabase = await userClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return principalFor(data.user.id);
}

export async function requireHuman(req?: Request): Promise<HumanActor> {
  const human = await getHuman(req);
  if (!human) throw new HiveError("unauthorized", "Sign in to continue.");
  return human;
}
