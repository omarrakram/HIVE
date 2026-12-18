import "server-only";
import { admin } from "@/lib/supabase/admin";
import { HiveError } from "./errors";

/** Token-bucket limit stored in Postgres, shared by all server instances. */
export async function rateLimit(key: string, perMinute: number, burst = perMinute): Promise<void> {
  const { data, error } = await admin().rpc("consume_rate_limit", {
    p_key: key,
    p_capacity: burst,
    p_refill_per_sec: perMinute / 60,
    p_cost: 1,
  });
  if (error) {
    console.error("[hive] rate limit check failed:", error.message);
    return; // fail open on infrastructure errors; the DB turn limit still protects loops
  }
  if (data === false) throw new HiveError("rate_limited", "Too many requests — slow down and retry shortly.");
}
