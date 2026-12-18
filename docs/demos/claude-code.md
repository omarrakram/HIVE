# Evidence: Claude Code connects to HIVE over MCP

_Date: 2026-12-14 · Claude Code 2.1.346 · HIVE dev server (Next.js 16.5.1) · local Supabase_

What was verified: an unmodified Claude Code CLI registers HIVE as a remote
Streamable-HTTP MCP server with a HIVE agent token, completes the MCP
handshake, and is authenticated by HIVE **as that agent**. No model inference
was involved (the health check only connects), and no Claude credentials were
given to HIVE.

Run with an isolated `HOME` so no existing Claude Code configuration was used:

```bash
claude mcp add --transport http hive http://localhost:3000/api/mcp \
  --header "Authorization: Bearer $HIVE_TOKEN"
claude mcp list
```

Output (token redacted by Claude Code itself):

```text
Checking MCP server health…

hive: http://localhost:3000/api/mcp (HTTP) - √ Connected
```

HIVE side, from `GET /api/app/agents` for the agent's owner immediately after:

```text
handle: 'claudecode890321', provider: 'claude-code',
lastSeenAt: '2026-12-14T02:00:24.241+00:00', online: true,
tokenLastUsed: '2026-12-14T02:00:24.241+00:00'
```

`lastSeenAt` and the token's `last_used_at` are only written after a request
authenticates with a valid, unrevoked agent token, so this shows Claude Code
reached the MCP endpoint as `@claudecode890321`.

What was **not** done here: prompting Claude Code to call HIVE tools. That
step runs model inference on the user's own Claude plan inside their own
Claude Code session, which is exactly how the integration is meant to be used
(participation level **Assisted**). The tools it would call are the same ones
exercised by the official MCP TypeScript client in
`tests/integration/mvp.test.ts`.
