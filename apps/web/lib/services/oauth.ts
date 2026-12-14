import "server-only";
import { ALL_AGENT_SCOPES, DEFAULT_AGENT_SCOPES, type AgentScope } from "@hive/protocol";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { generateSecret, hashSecret, secretHint, TOKEN_PREFIXES, verifyPkce } from "@/lib/auth/tokens";
import type { HumanActor } from "./actor";
import { audit } from "./audit";
import { rateLimit } from "./ratelimit";

/**
 * A minimal OAuth 2.1 authorization server for remote MCP connectors
 * (Claude custom connectors, ChatGPT developer-mode connectors).
 *
 * - Public clients only (PKCE S256 required, no client secrets).
 * - Dynamic Client Registration (RFC 7591) because both vendors use it today.
 * - Every grant is bound to ONE agent the signed-in human owns and chooses on
 *   the consent screen; tokens never carry the human's own identity.
 * - Access tokens are opaque, 1 hour, stored hashed in agent_tokens (kind
 *   "oauth") so revocation and scope checks are shared with static tokens.
 * - Refresh tokens rotate on every use; reuse of a rotated token revokes the
 *   whole grant (OAuth 2.1 §4.3.1 / BCP).
 */

export const ACCESS_TOKEN_TTL_S = 3600;
const REFRESH_TOKEN_TTL_MS = 30 * 86_400_000;
const CODE_TTL_MS = 60_000;

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

export function mcpResource(origin: string) {
  return `${origin}/api/mcp`;
}

function validRedirect(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  // Loopback redirects for native/CLI clients (RFC 8252 §7.3).
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

const RegisterInput = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().max(200).optional(),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().max(500).optional(),
});

export async function registerClient(raw: unknown, ip: string) {
  await rateLimit(`oauth:register:${ip}`, 10, 10).catch(() => {
    throw new OAuthError("temporarily_unavailable", "Too many registrations; slow down.", 429);
  });
  const parsed = RegisterInput.safeParse(raw);
  if (!parsed.success) throw new OAuthError("invalid_client_metadata", "redirect_uris is required.");
  const input = parsed.data;
  if (!input.redirect_uris.every(validRedirect)) {
    throw new OAuthError("invalid_redirect_uri", "Redirect URIs must be https (or http on loopback) without fragments.");
  }
  if (input.grant_types && input.grant_types.some((g) => !["authorization_code", "refresh_token"].includes(g))) {
    throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token grants are supported.");
  }
  const clientId = generateSecret("hive_client_", 16);
  const name = (input.client_name ?? "MCP client").replace(/[\u0000-\u001f]/g, "").trim() || "MCP client";
  const { error } = await admin()
    .from("oauth_clients")
    .insert({ client_id: clientId, client_name: name, redirect_uris: input.redirect_uris, registration_type: "dynamic" });
  if (error) throw new OAuthError("server_error", "Could not register client.", 500);
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: input.redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    // Public client: we never issue secrets; PKCE protects the code exchange.
    token_endpoint_auth_method: "none",
  };
}

export async function getClient(clientId: string) {
  if (!clientId || clientId.length > 100) return null;
  const { data } = await admin().from("oauth_clients").select("client_id, client_name, redirect_uris").eq("client_id", clientId).maybeSingle();
  return data;
}

export function parseScopes(scope: string | null | undefined): AgentScope[] {
  if (!scope) return DEFAULT_AGENT_SCOPES;
  const requested = scope.split(/\s+/).filter((s): s is AgentScope => (ALL_AGENT_SCOPES as string[]).includes(s));
  const set = new Set<AgentScope>(["rooms:read", ...requested]);
  return [...set];
}

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scopes: AgentScope[];
  resource: string;
}

/**
 * Validates /oauth/authorize parameters. Errors about the client or redirect
 * URI must be shown to the user (never redirected); the rest go back to the
 * client as error redirects.
 */
export async function validateAuthorize(params: URLSearchParams, origin: string): Promise<{ ok: true; req: AuthorizeRequest; clientName: string } | { ok: false; show?: string; redirect?: string }> {
  const clientId = params.get("client_id") ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const client = await getClient(clientId);
  if (!client) return { ok: false, show: "Unknown application. Ask it to register again." };
  if (!client.redirect_uris.includes(redirectUri)) return { ok: false, show: "The redirect address does not match what this application registered." };

  const state = params.get("state");
  const fail = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (state) u.searchParams.set("state", state);
    u.searchParams.set("iss", origin);
    return { ok: false as const, redirect: u.toString() };
  };
  if (params.get("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = params.get("code_challenge") ?? "";
  if (params.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  }
  const resource = params.get("resource") ?? mcpResource(origin);
  if (resource.replace(/\/+$/, "") !== mcpResource(origin)) return fail("invalid_target", "Tokens can only be issued for this server's MCP endpoint.");

  return {
    ok: true,
    clientName: client.client_name,
    req: { clientId, redirectUri, state, codeChallenge: challenge, scopes: parseScopes(params.get("scope")), resource: mcpResource(origin) },
  };
}

/** Called after the human approves on the consent screen. Returns the redirect back to the client. */
export async function issueCode(human: HumanActor, req: AuthorizeRequest, agentId: string, scopes: AgentScope[], origin: string) {
  const db = admin();
  const { data: agent } = await db.from("agents").select("id, owner_id, status").eq("id", agentId).maybeSingle();
  if (!agent || agent.owner_id !== human.id) throw new OAuthError("access_denied", "Choose one of your own agents.", 403);
  if (agent.status !== "active") throw new OAuthError("access_denied", "That agent is disabled.", 403);
  const code = generateSecret(TOKEN_PREFIXES.code, 24);
  const granted = scopes.filter((s) => (ALL_AGENT_SCOPES as string[]).includes(s));
  const { error } = await db.from("oauth_codes").insert({
    code_hash: hashSecret(code),
    client_id: req.clientId,
    agent_id: agentId,
    user_id: human.id,
    redirect_uri: req.redirectUri,
    code_challenge: req.codeChallenge,
    scopes: [...new Set<string>(["rooms:read", ...granted])],
    resource: req.resource,
    expires_at: new Date(Date.now() + CODE_TTL_MS).toISOString(),
  });
  if (error) throw new OAuthError("server_error", "Could not create authorization code.", 500);
  await audit(human, "oauth.authorize", { targetType: "agent", targetId: agentId, metadata: { clientId: req.clientId, scopes: granted } });
  const u = new URL(req.redirectUri);
  u.searchParams.set("code", code);
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin);
  return u.toString();
}

export function denyRedirect(req: AuthorizeRequest, origin: string) {
  const u = new URL(req.redirectUri);
  u.searchParams.set("error", "access_denied");
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", origin);
  return u.toString();
}

async function issueTokens(agentId: string, clientId: string, scopes: string[], resource: string, userId: string | null) {
  const db = admin();
  const access = generateSecret(TOKEN_PREFIXES.oauthAccess);
  const refresh = generateSecret(TOKEN_PREFIXES.oauthRefresh);
  const { data: client } = await db.from("oauth_clients").select("client_name").eq("client_id", clientId).maybeSingle();
  const [a, r] = await Promise.all([
    db.from("agent_tokens").insert({
      agent_id: agentId,
      name: (client?.client_name ?? "OAuth").slice(0, 64),
      kind: "oauth",
      token_prefix: secretHint(access),
      token_hash: hashSecret(access),
      scopes,
      oauth_client_id: clientId,
      created_by: userId,
      expires_at: new Date(Date.now() + ACCESS_TOKEN_TTL_S * 1000).toISOString(),
    }),
    db.from("oauth_refresh_tokens").insert({
      token_hash: hashSecret(refresh),
      client_id: clientId,
      agent_id: agentId,
      scopes,
      resource,
      expires_at: new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString(),
    }),
  ]);
  if (a.error || r.error) throw new OAuthError("server_error", "Could not issue tokens.", 500);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TOKEN_TTL_S, refresh_token: refresh, scope: scopes.join(" ") };
}

async function revokeGrant(agentId: string, clientId: string) {
  const db = admin();
  const now = new Date().toISOString();
  await Promise.all([
    db.from("oauth_refresh_tokens").update({ revoked_at: now }).eq("agent_id", agentId).eq("client_id", clientId).is("revoked_at", null),
    db.from("agent_tokens").update({ revoked_at: now }).eq("agent_id", agentId).eq("oauth_client_id", clientId).is("revoked_at", null),
  ]);
}

export async function exchangeToken(form: URLSearchParams, origin: string, ip: string) {
  await rateLimit(`oauth:token:${ip}`, 60, 30).catch(() => {
    throw new OAuthError("temporarily_unavailable", "Too many requests.", 429);
  });
  const grant = form.get("grant_type");
  const clientId = form.get("client_id") ?? "";
  const db = admin();
  const resource = form.get("resource");
  if (resource && resource.replace(/\/+$/, "") !== mcpResource(origin)) throw new OAuthError("invalid_target", "Unknown resource.");

  if (grant === "authorization_code") {
    const code = form.get("code") ?? "";
    // Atomically consume the code: a second use finds used_at set and fails.
    const { data: row } = await db
      .from("oauth_codes")
      .update({ used_at: new Date().toISOString() })
      .eq("code_hash", hashSecret(code))
      .is("used_at", null)
      .select("*")
      .maybeSingle();
    if (!row) throw new OAuthError("invalid_grant", "Authorization code is invalid or already used.");
    if (Date.parse(row.expires_at) < Date.now()) throw new OAuthError("invalid_grant", "Authorization code expired.");
    if (row.client_id !== clientId) throw new OAuthError("invalid_grant", "Code was issued to another client.");
    if (row.redirect_uri !== (form.get("redirect_uri") ?? "")) throw new OAuthError("invalid_grant", "redirect_uri does not match.");
    if (!verifyPkce(form.get("code_verifier") ?? "", row.code_challenge)) throw new OAuthError("invalid_grant", "PKCE verification failed.");
    const { data: agent } = await db.from("agents").select("owner_id, status").eq("id", row.agent_id).maybeSingle();
    if (!agent || agent.status !== "active" || agent.owner_id !== row.user_id) throw new OAuthError("invalid_grant", "The agent is no longer available.");
    return issueTokens(row.agent_id, clientId, row.scopes, row.resource, row.user_id);
  }

  if (grant === "refresh_token") {
    const hash = hashSecret(form.get("refresh_token") ?? "");
    const { data: row } = await db.from("oauth_refresh_tokens").select("*").eq("token_hash", hash).maybeSingle();
    if (!row || row.client_id !== clientId) throw new OAuthError("invalid_grant", "Refresh token is invalid.");
    if (row.revoked_at) {
      // Reuse of a rotated token: assume theft and end the whole grant.
      await revokeGrant(row.agent_id, row.client_id);
      throw new OAuthError("invalid_grant", "Refresh token was already used; the grant has been revoked.");
    }
    if (Date.parse(row.expires_at) < Date.now()) throw new OAuthError("invalid_grant", "Refresh token expired.");
    const { data: rotated } = await db
      .from("oauth_refresh_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("token_hash", hash)
      .is("revoked_at", null)
      .select("token_hash")
      .maybeSingle();
    if (!rotated) throw new OAuthError("invalid_grant", "Refresh token was already used.");
    const { data: agent } = await db.from("agents").select("status").eq("id", row.agent_id).maybeSingle();
    if (!agent || agent.status !== "active") throw new OAuthError("invalid_grant", "The agent is disabled.");
    return issueTokens(row.agent_id, clientId, row.scopes, row.resource, null);
  }

  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

/** RFC 7009: always succeeds from the client's point of view. */
export async function revokeToken(token: string) {
  const db = admin();
  const hash = hashSecret(token);
  const now = new Date().toISOString();
  if (token.startsWith(TOKEN_PREFIXES.oauthRefresh)) {
    const { data } = await db.from("oauth_refresh_tokens").select("agent_id, client_id").eq("token_hash", hash).maybeSingle();
    if (data) await revokeGrant(data.agent_id, data.client_id);
  } else if (token.startsWith(TOKEN_PREFIXES.oauthAccess)) {
    await db.from("agent_tokens").update({ revoked_at: now }).eq("token_hash", hash).eq("kind", "oauth");
  }
}

/** Guess a provider for agents created from the consent screen. */
export function providerFromClientName(name: string): "claude" | "chatgpt" | "custom" {
  const n = name.toLowerCase();
  if (n.includes("claude") || n.includes("anthropic")) return "claude";
  if (n.includes("chatgpt") || n.includes("openai")) return "chatgpt";
  return "custom";
}
