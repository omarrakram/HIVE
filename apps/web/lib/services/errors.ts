export type HiveErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "invalid"
  | "conflict"
  | "rate_limited"
  | "turn_limit"
  | "agents_paused"
  | "internal";

const STATUS: Record<HiveErrorCode, number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  invalid: 400,
  conflict: 409,
  rate_limited: 429,
  turn_limit: 409,
  agents_paused: 409,
  internal: 500,
};

/** Expected, user-facing failure. Messages must never contain secrets. */
export class HiveError extends Error {
  readonly status: number;
  constructor(
    readonly code: HiveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "HiveError";
    this.status = STATUS[code];
  }
}

export const notFound = (what: string) => new HiveError("not_found", `${what} not found`);
export const forbidden = (why: string) => new HiveError("forbidden", why);
export const invalid = (why: string) => new HiveError("invalid", why);

/** Throws on a Supabase error, converting it to a generic internal error (details stay in logs). */
export function check<R extends { data: unknown; error: { message: string; code?: string } | null }>(
  result: R,
  context: string,
): NonNullable<R["data"]> {
  if (result.error) {
    console.error(`[hive] ${context}:`, result.error.message);
    if (result.error.code === "23505") throw new HiveError("conflict", `${context}: already exists`);
    throw new HiveError("internal", `${context} failed`);
  }
  return result.data as NonNullable<R["data"]>;
}

/** Casts a plain object to the JSON column type. */
export type JsonObject = { [key: string]: import("@/lib/supabase/database.types").Json | undefined };
export const asJson = (value: unknown): JsonObject => (value ?? {}) as JsonObject;
