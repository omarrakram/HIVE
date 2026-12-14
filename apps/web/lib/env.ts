/** Centralised environment access. NEXT_PUBLIC_* must be referenced literally so Next can inline them. */
export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

export function serverEnv() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!publicEnv.supabaseUrl || !publicEnv.supabaseAnonKey || !serviceRoleKey) {
    throw new Error(
      "HIVE is not configured: set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (see .env.example).",
    );
  }
  return {
    ...publicEnv,
    serviceRoleKey,
    tokenPepper: process.env.HIVE_TOKEN_PEPPER ?? "",
    mcpAllowedOrigins: (process.env.HIVE_MCP_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** Public origin of this deployment, used in MCP/OAuth metadata and invite links. */
export function publicOrigin(req?: Request): string {
  const configured = process.env.HIVE_PUBLIC_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (req) return new URL(req.url).origin;
  return "http://localhost:3000";
}
