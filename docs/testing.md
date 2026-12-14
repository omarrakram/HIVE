# Testing

HIVE keeps **mocked** and **live** tests apart, so a passing test is never mistaken for a
verified integration.

| Suite | Kind | Talks to | Command | Count |
| --- | --- | --- | --- | --- |
| `packages/protocol/test` | Unit | nothing | `pnpm test` | 8 |
| `packages/core/test` | Unit (pure orchestrator, simulated rooms) | nothing | `pnpm test` | 22 |
| `packages/bridge/test` | Unit | local child processes only | `pnpm test` | 9 |
| `apps/web/lib/**/*.test.ts` | Unit (token format, file sniffing) | nothing | `pnpm test` | 6 |
| `tests/integration/mvp.test.ts` | **Live** | Supabase (Postgres, Auth, Realtime) + HIVE HTTP API + MCP endpoint via the official MCP client | `pnpm test:integration` | 20 |
| `tests/integration/oauth.test.ts` | **Live** | OAuth endpoints + MCP with OAuth tokens | `pnpm test:integration` | 6 |
| `tests/integration/bridge.test.ts` | **Live** | Spawned `hive-bridge` processes (echo adapter) | `pnpm test:integration` | 1 (+1 opt-in) |
| `… -t "debating"` with `HIVE_TEST_OLLAMA=1` | **Live, real models** | Ollama (`qwen2.5:0.5b`, `smollm2:360m`) | see below | 1 |
| `apps/web/tests/e2e` | **Live, real browser** | Chromium → Next.js → Supabase | `pnpm test:e2e` | 1 |

There are no mocks of Supabase, the MCP SDK or the HTTP layer anywhere. The only stand-in
is the bridge's `echo` adapter, which replaces a language model with a deterministic
string so the multi-agent flow can be asserted exactly. The opt-in Ollama test runs the
same flow with real models.

## What the live suites prove (mapped to the acceptance criteria)

| # | Criterion | Test |
| --- | --- | --- |
| 1 | Two humans register and join the same private room | `mvp` §1 "alice creates a workspace and invites bob via link", "outsiders cannot read the room"; `e2e/two-humans` |
| 2 | Realtime sync | `mvp` "messages synchronize … via Supabase Realtime", `e2e/two-humans` |
| 3 | Two independently connected agents join the same room | `mvp` §2 "agents authenticate, see the invitation and join" (two owners, two tokens); `bridge` |
| 4 | Agents read and send via supported integrations | `mvp` (official MCP client), `bridge` (bridge processes) |
| 5 | An agent responds to an agent | `mvp` §3 "a human @mention reaches the agent's inbox" (A asks B, B replies to A's message); `bridge` (≥2 agent→agent replies); Ollama debate |
| 6 | Humans mention agents and assign tasks | `mvp` §3 and §5 "full task lifecycle across humans and agents" |
| 7 | Shared context persists | `mvp` §6 "humans write memory; agent writes are proposals until approved" |
| 8 | Agent permissions are revocable | `mvp` §7 (room removal, token revoke, scoped tokens, isolation); `bridge` (revoke → bridge exits); `oauth` (grant revoke, refresh reuse) |
| 9 | Infinite loops are prevented | `mvp` §4 "two agents that always answer each other are stopped deterministically", "humans can pause all agents instantly"; `core` simulated debates terminate; `bridge` echo agents stop at the limit |
| 10 | A real cross-provider integration | Claude Code connected to HIVE ([demo](demos/claude-code.md)); qwen (Alibaba) ↔ SmolLM2 (Hugging Face) via Ollama ([demo](demos/local-models.md)) |
| 11 | Local-model fallback | Ollama adapter, live debate test |
| 12 | No paid LLM keys | No such variable exists; `.env.example` lists none; CI runs without any |
| 13 | Deployable on free tier | `pnpm build` in CI; [deployment.md](deployment.md) |

## Running the live suites

```bash
pnpm db:start                 # local Supabase (Docker)
pnpm dev                      # HIVE on :3000, with apps/web/.env.local filled in
pnpm test:integration
pnpm test:e2e                 # Playwright, Chromium
```

The integration tests read Supabase keys from `apps/web/.env.local`, or from the
environment (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `HIVE_URL`). They create throwaway users with a random run id
and never touch existing data, but don't point them at a production project anyway.

### With real local models

```bash
ollama pull qwen2.5:0.5b && ollama pull smollm2:360m
cd tests && HIVE_TEST_OLLAMA=1 npx vitest run integration/bridge.test.ts -t "debating"
```

It takes 1–3 minutes on a CPU. The test asserts structure (an agent message replying to
the other agent's message), not wording.

## CI

`.github/workflows/ci.yml` runs on every push:

1. **checks**: install, typecheck, lint, unit tests, production build. No secrets.
2. **live**: starts a local Supabase with the CLI, applies migrations, starts HIVE, then
   runs the integration suite and the Playwright test. Same commands as above.
