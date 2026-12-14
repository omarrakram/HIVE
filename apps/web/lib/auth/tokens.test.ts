import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { generateSecret, hashSecret, secretHint, verifyPkce, TOKEN_PREFIXES } from "./tokens";

describe("tokens", () => {
  it("generates prefixed high-entropy secrets", () => {
    const a = generateSecret(TOKEN_PREFIXES.agent);
    const b = generateSecret(TOKEN_PREFIXES.agent);
    expect(a.startsWith("hive_at_")).toBe(true);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(40);
    expect(secretHint(a)).toBe(a.slice(0, 12));
  });
  it("hashes deterministically without storing the secret", () => {
    const s = generateSecret("x_");
    expect(hashSecret(s)).toBe(hashSecret(s));
    expect(hashSecret(s)).not.toContain(s);
    expect(hashSecret(s)).toHaveLength(64);
  });
  it("verifies PKCE S256", () => {
    const verifier = "a".repeat(43) + "-._~";
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    expect(verifyPkce(verifier, challenge)).toBe(true);
    expect(verifyPkce(verifier + "x", challenge)).toBe(false);
    expect(verifyPkce("short", challenge)).toBe(false);
  });
});
