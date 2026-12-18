import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Static agent tokens and OAuth access tokens are opaque, high-entropy and stored only as hashes. */
export const TOKEN_PREFIXES = { agent: "hive_at_", oauthAccess: "hive_oa_", oauthRefresh: "hive_rt_", invite: "hive_inv_", code: "hive_ac_" } as const;

export function generateSecret(prefix: string, bytes = 32): string {
  return prefix + randomBytes(bytes).toString("base64url");
}

let warnedNoPepper = false;

export function hashSecret(secret: string): string {
  const pepper = process.env.HIVE_TOKEN_PEPPER ?? "";
  if (!pepper && process.env.NODE_ENV === "production" && !warnedNoPepper) {
    warnedNoPepper = true;
    console.warn("[hive] HIVE_TOKEN_PEPPER is not set: token hashes are unpeppered. Set it to a long random string (see docs/deployment.md).");
  }
  return createHash("sha256").update(pepper).update(":").update(secret).digest("hex");
}

/** Short, non-secret identifier shown in the UI (e.g. "hive_at_Xy3k…"). */
export function secretHint(secret: string): string {
  return secret.slice(0, 12);
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** RFC 7636 S256 check. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const computed = createHash("sha256").update(verifier).digest("base64url");
  return safeEqual(computed, challenge);
}
