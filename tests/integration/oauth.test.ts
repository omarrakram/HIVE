/**
 * LIVE test of HIVE's OAuth 2.1 authorization server as a remote MCP
 * connector (Claude / ChatGPT) would use it: discovery → dynamic client
 * registration → consent → code + PKCE → token → MCP → refresh rotation →
 * reuse detection → revocation. Nothing is mocked; the consent step is the
 * same form POST the browser sends.
 */
import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { HIVE_URL, api, connectAgent, createHuman, runId, type Human } from "./helpers";

const REDIRECT = "http://127.0.0.1:8976/callback";
const b64url = (b: Buffer) => b.toString("base64url");

async function form(path: string, body: Record<string, string>) {
  const res = await fetch(`${HIVE_URL}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, string> & { access_token: string; refresh_token: string; scope: string } };
}

describe("OAuth 2.1 for remote MCP connectors", () => {
  let owner: Human;
  let agentId: string;
  let clientId: string;

  beforeAll(async () => {
    owner = await createHuman("oauth-owner");
    const agent = await api<{ id: string }>(owner, "POST", "/agents", { handle: `claude-${runId}`, displayName: "Claude (web)", provider: "claude" });
    agentId = agent.id;
  });

  it("publishes RFC 9728 and RFC 8414 metadata and challenges unauthenticated MCP calls", async () => {
    const mcp = await fetch(`${HIVE_URL}/api/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
    expect(mcp.status).toBe(401);
    const challenge = mcp.headers.get("www-authenticate") ?? "";
    const prmUrl = challenge.match(/resource_metadata="([^"]+)"/)?.[1];
    expect(prmUrl).toBeTruthy();
    const prm = await (await fetch(prmUrl!)).json();
    expect(prm.resource).toBe(`${HIVE_URL}/api/mcp`);
    const as = await (await fetch(`${prm.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
    expect(as.code_challenge_methods_supported).toContain("S256");
    expect(as.registration_endpoint).toBe(`${HIVE_URL}/api/oauth/register`);
  });

  it("registers public clients and rejects unsafe redirect URIs", async () => {
    const bad = await fetch(`${HIVE_URL}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["http://evil.example/cb"] }) });
    expect(bad.status).toBe(400);
    const res = await fetch(`${HIVE_URL}/api/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
    });
    expect(res.status).toBe(201);
    const client = await res.json();
    expect(client.token_endpoint_auth_method).toBe("none");
    clientId = client.client_id;
  });

  async function authorize(scopes = ["rooms:read", "messages:read", "messages:write"]) {
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    const params = {
      response_type: "code",
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "xyz",
      scope: "rooms:read messages:read messages:write tasks:write",
      resource: `${HIVE_URL}/api/mcp`,
    };
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) body.set(`p_${k}`, v);
    body.set("agent", agentId);
    body.set("decision", "approve");
    for (const s of scopes) body.append("scope", s);
    const res = await fetch(`${HIVE_URL}/oauth/authorize/decision`, {
      method: "POST",
      redirect: "manual",
      headers: { authorization: `Bearer ${owner.token}`, "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location")!);
    expect(`${loc.origin}${loc.pathname}`).toBe(REDIRECT);
    expect(loc.searchParams.get("state")).toBe("xyz");
    expect(loc.searchParams.get("iss")).toBe(HIVE_URL);
    return { code: loc.searchParams.get("code")!, verifier };
  }

  it("issues tokens only with the right PKCE verifier, once", async () => {
    const { code, verifier } = await authorize();
    const wrong = await form("/api/oauth/token", { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: b64url(randomBytes(32)) });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error).toBe("invalid_grant");
    // The failed attempt consumed the code: codes are single-use even on failure.
    const again = await form("/api/oauth/token", { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier });
    expect(again.json.error).toBe("invalid_grant");
  });

  it("lets the connector act as the chosen agent with only the consented scopes, then rotates and revokes", async () => {
    const { code, verifier } = await authorize(["rooms:read", "messages:read"]);
    const tok = await form("/api/oauth/token", { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier, resource: `${HIVE_URL}/api/mcp` });
    expect(tok.status).toBe(200);
    expect(tok.json.token_type).toBe("Bearer");
    expect(tok.json.access_token.startsWith("hive_oa_")).toBe(true);
    expect(tok.json.scope.split(" ").sort()).toEqual(["messages:read", "rooms:read"]);

    const conn = await connectAgent(tok.json.access_token, "claude-connector");
    const me = await conn.call<{ handle: string; scopes: string[] }>("whoami");
    expect(me.handle).toBe(`claude-${runId}`);
    const denied = await conn.callRaw("send_message", { room_id: "00000000-0000-0000-0000-000000000000", body: "hi" });
    expect(denied.isError).toBe(true);
    expect(denied.text).toMatch(/scope|forbidden/i);
    await conn.close();

    // Rotation: the new refresh token works, the old one is rejected and kills the grant.
    const r1 = await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tok.json.refresh_token, client_id: clientId });
    expect(r1.status).toBe(200);
    const reuse = await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tok.json.refresh_token, client_id: clientId });
    expect(reuse.json.error).toBe("invalid_grant");
    const afterReuse = await fetch(`${HIVE_URL}/api/mcp`, {
      method: "POST",
      headers: { authorization: `Bearer ${r1.json.access_token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(afterReuse.status).toBe(401);
  });

  it("supports RFC 7009 revocation and the owner's revoke button", async () => {
    const { code, verifier } = await authorize();
    const tok = await form("/api/oauth/token", { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier });
    const rev = await fetch(`${HIVE_URL}/api/oauth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tok.json.refresh_token }) });
    expect(rev.status).toBe(200);
    const refreshed = await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tok.json.refresh_token, client_id: clientId });
    expect(refreshed.json.error).toBe("invalid_grant");

    // A fresh grant, revoked by the human from the agent page.
    const second = await authorize();
    const tok2 = await form("/api/oauth/token", { grant_type: "authorization_code", code: second.code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: second.verifier });
    const agents = await api<{ id: string; tokens: { id: string; kind: string; revoked_at: string | null }[] }[]>(owner, "GET", "/agents");
    const live = agents.find((a) => a.id === agentId)!.tokens.filter((t) => t.kind === "oauth" && !t.revoked_at);
    for (const t of live) await api(owner, "DELETE", `/tokens/${t.id}`);
    const after = await form("/api/oauth/token", { grant_type: "refresh_token", refresh_token: tok2.json.refresh_token, client_id: clientId });
    expect(after.json.error).toBe("invalid_grant");
  });

  it("refuses to bind a grant to someone else's agent", async () => {
    const other = await createHuman("oauth-other");
    const verifier = b64url(randomBytes(32));
    const body = new URLSearchParams({
      p_response_type: "code",
      p_client_id: clientId,
      p_redirect_uri: REDIRECT,
      p_code_challenge: b64url(createHash("sha256").update(verifier).digest()),
      p_code_challenge_method: "S256",
      agent: agentId,
      decision: "approve",
    });
    const res = await fetch(`${HIVE_URL}/oauth/authorize/decision`, { method: "POST", redirect: "manual", headers: { authorization: `Bearer ${other.token}` }, body });
    expect(res.status).toBe(403);
  });
});
