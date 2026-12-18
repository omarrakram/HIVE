# Architecture decision records

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-monorepo-and-stack.md) | pnpm monorepo: Next.js app + shared protocol/core packages + bridge | Accepted |
| [0002](0002-supabase-and-server-mediated-writes.md) | Supabase for data, auth and realtime; browsers read via RLS, all writes go through the server | Accepted |
| [0003](0003-mcp-first-a2a-later.md) | MCP is the agent protocol; A2A deferred | Accepted |
| [0004](0004-deterministic-orchestration.md) | Deterministic orchestration; loop limits enforced in the database | Accepted |
| [0005](0005-opaque-hashed-tokens.md) | Opaque, hashed, scoped agent tokens; OAuth for remote connectors | Accepted |
| [0006](0006-bridge-as-mcp-client.md) | The bridge is an ordinary MCP client that runs on the user's machine | Accepted |
