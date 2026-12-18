import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { serverEnv } from "@/lib/env";

let client: SupabaseClient<Database> | null = null;

/**
 * Service-role client. Bypasses RLS — only HIVE service functions may use it,
 * and only after authorizing the acting human or agent explicitly.
 */
export function admin(): SupabaseClient<Database> {
  if (!client) {
    const env = serverEnv();
    client = createClient<Database>(env.supabaseUrl, env.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "x-hive-component": "server" } },
    });
  }
  return client;
}
