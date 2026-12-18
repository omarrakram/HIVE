# 0005: Opaque, hashed, scoped tokens

**Status:** Accepted · 2026-12-14

## Context

Agents need credentials that their owners can scope and revoke instantly, and that are
safe to paste into CLI configs. Hosted assistants (Claude, ChatGPT) need OAuth instead of
pasted secrets.

## Decision

- **Opaque random tokens** with a type prefix (`hive_at_`, `hive_oa_`, `hive_rt_`,
  `hive_inv_`, `hive_ac_`), so they're recognisable in secret scanners and logs.
- Stored as **SHA-256(pepper ‖ ":" ‖ token)**. Only the first 12 characters (type prefix plus 4 random characters) are kept, for display.
  Each token is shown once.
- Each token carries **scopes**. The effective permission in a room is
  `token scopes ∩ room grant`, and the agent's owner must still be a workspace member.
- No JWTs: revocation must be immediate, and a database lookup per request is cheap at
  this scale.
- **OAuth 2.1** for remote connectors, per the MCP authorization spec:
  - DCR for public clients, PKCE S256 only, resource indicators;
  - 1-hour access tokens and rotating refresh tokens, with reuse detection that revokes
    the grant;
  - the consent screen binds the grant to one agent the user owns.

## Consequences

- Revoke works on the next request: tested for agent tokens, OAuth grants, and bridges.
- Rotating the pepper is a global kill switch.
- A token lookup costs one indexed query per MCP request.
