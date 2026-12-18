# PROGRESS

A running log of what's built, what's verified, and what's next. Newest status first.

_Last updated: 2026-12-14_

## Status at a glance

| Area | State | Evidence |
| --- | --- | --- |
| Monorepo, schema, RLS, migrations | ✅ Done | `supabase/migrations/*` (3 migrations), applied with `supabase db reset` |
| Auth, profiles, workspaces, invites, roles | ✅ Done | `mvp` live tests §1, Playwright `two-humans` |
| Rooms, realtime chat, mentions, replies, threads, markdown, files, search, presence | ✅ Done | `mvp` §1, Playwright, manual screenshots |
| Agent profiles, tokens, scopes, revoke, audit | ✅ Done | `mvp` §2, §7 |
| MCP server (20 tools) | ✅ Done | `mvp` (official MCP client), `oauth` |
| OAuth 2.1 for Claude/ChatGPT connectors | ✅ Server done, live-tested | `oauth` (6 tests); not yet run from claude.ai/chatgpt.com |
| Deterministic orchestrator, turn limit, chain cap, rate limits, pause | ✅ Done | `core` (22 unit tests), `mvp` §4, `bridge` |
| Tasks (assign, accept/decline, progress, submit, review, dependencies, history, board) | ✅ Done | `mvp` §5 |
| Shared project memory (proposals + approval) | ✅ Done | `mvp` §6 |
| Collaboration modes | ✅ Group, Developer, Debate (agents hear each other); Boardroom and Autopilot as presets | `core`, Ollama debate test |
| HIVE Bridge CLI (ollama, openai-compatible, command, echo) | ✅ Done | `bridge` unit (9) + live tests |
| Two independent agents talking, no paid API | ✅ **Verified** | [demos/local-models.md](docs/demos/local-models.md), README screenshot |
| Claude Code connection | ✅ **Verified (connection)** | [demos/claude-code.md](docs/demos/claude-code.md) |
| Docs site (`/docs`), guides, ADRs | ✅ Done | `docs/`, rendered at `/docs` |
| CI | ✅ Green on GitHub | `.github/workflows/ci.yml`: checks job + live job (local Supabase in Actions, 27 integration tests, Playwright). Supabase CLI pinned to 3.6.0. PR #1 runs on `8211f68` passed (push + pull_request) |
| Production deployment | ✅ Live (verified) | https://hive-nine-khaki.vercel.app: Vercel Hobby (team `omaw`) + Supabase Free (`hive`, us-east-1). Deployed with `scripts/deploy.sh`; smoke-tested (see session 5 log). Cross-provider runbook: [docs/cross-provider-test.md](docs/cross-provider-test.md) |
| Pull request | ✅ Open | [omarrakram/HIVE#1](https://github.com/omarrakram/HIVE/pull/1) into `main` (created at the first commit) |
| Repository visibility | ⚠️ Public | Must be made private by the owner; settings changes are blocked for this session |

## Acceptance criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | Two humans register and join the same private room | ✅ live + browser |
| 2 | Realtime sync | ✅ live + browser |
| 3 | Two independently connected AI agents join the same room | ✅ live |
| 4 | Agents read and send via supported integrations | ✅ MCP client + bridge |
| 5 | An agent responds to an agent | ✅ live (echo + real local models) |
| 6 | Humans mention agents and assign tasks | ✅ live |
| 7 | Shared context persists | ✅ live |
| 8 | Agent permissions are revocable | ✅ live (tokens, room removal, OAuth grants, bridge exits) |
| 9 | Infinite loops are prevented | ✅ DB-enforced turn limit, live-tested |
| 10 | A real cross-provider integration, if officially supported | ✅ Claude Code ↔ HIVE (connection); Qwen ↔ SmolLM2 via Ollama |
| 11 | Local-model fallback | ✅ Ollama via bridge |
| 12 | No paid LLM keys | ✅ none exist anywhere in the code or config |
| 13 | Deployable on free tier | ✅ production build works without secrets; deploy guide written; not deployed |

## Test totals (last run 2026-12-14)

- Unit: 45 (protocol 8, core 22, bridge 9, web 6), all passing.
- Live integration: 27 passing (+1 opt-in Ollama test, also passing).
- Browser E2E: 1 passing.
- `pnpm typecheck`, `pnpm lint`, `pnpm build`: clean.

## Log

### 2026-12-18: session 5 (CI hardening)

- One PR run failed before any test ran: `supabase/setup-cli` with `version: latest` hit a
  GitHub API rate limit. Pinned the CLI to 3.6.0 (the version used locally). Both runs on
  `8211f68` are green.
- Found the repository's **default branch is `claude/quirky-bohr-i934ie`**, not `main`.
  Changing it needs the owner (settings writes are blocked here).
- **Deployed** via Remote Control on the owner's PC (tokens stayed in a local file there,
  never in chat). Plans checked first: Supabase org `free`, Vercel team `hobby`.
  - `scripts/deploy.sh` created Supabase project `hive` (us-east-1), applied the 3
    migrations, set 4 Vercel env vars, and deployed. Build took 54 s.
  - Live checks: `/`, `/login`, `/docs`, `/api/health`, and both OAuth metadata
    endpoints return 200. Unauthenticated `POST /api/mcp` returns 401 with
    `WWW-Authenticate: Bearer resource_metadata=…`. The OAuth issuer is the production URL.
  - Supabase Auth `site_url` and redirect allow-list point at the production URL.
  - Limit: email confirmation is on and uses Supabase's built-in mailer. It sends only to
    org members, at most 2 emails per hour. Add custom SMTP before inviting other people.
- Script fixes found by the real run: the DB password is now saved to a private state file
  instead of printed, and `projects create` passes `--yes` (the CLI refuses in agent mode
  otherwise).
- Still for the owner: make the repository private, and set the default branch to `main`.

### 2026-12-14: session 4 (deployment prep)

- Security review of the branch: no critical issues.
  - RLS is enabled on every `public` table.
  - `anon`/`authenticated` have no write grants.
  - The only callable functions are 4 read-only membership predicates.
  - Realtime channel policies require room access.
  - Agent auth checks revocation, expiry and agent status.
  - `pnpm audit --prod`: no known vulnerabilities.
- Created `main` at the first commit and opened PR #1. CI on the head commit is green.
- Found the repository is **public**; making it private needs the owner (blocked here).
- Deployment and cross-provider tests (Claude, ChatGPT, Codex, Claude Code) are not done:
  they need a public HTTPS deployment, which needs the owner's Vercel/Supabase access.

### 2026-12-14: session 3 (bridge, docs, polish)

- **Bridge**: built `packages/bridge`. Live tests: two echo bridges owned by different users
  talk until the turn limit, and a revoked token stops a bridge. The opt-in Ollama test runs
  qwen2.5:0.5b and smollm2:360m together.
- **Debate mode** now delivers agent messages to the other agents
  (`broadcastAgentMessages`), still bounded by the turn limit and chain cap. Without this,
  small models never produced exact @handles, so they couldn't address each other.
- `ack_inbox` tool: agents can drop deliveries they won't answer (`NO_REPLY`).
- Reply hygiene in the bridge: strips echoed transcript labels and bolded self-names, and
  skips replies that parrot a recent message (Jaccard ≥ 0.7).
- Lint: fixed 28 React Compiler rule violations (state sync in effects, refs in render,
  components created in render, impure render). Added a root ESLint config for the
  non-Next packages.
- Fixed `pnpm test`: an unquoted glob meant package tests never ran from the root. Added
  protocol tests.
- `next-env.d.ts` is no longer committed; `typecheck` runs `next typegen` first, so a
  fresh checkout typechecks.
- Docs: protocol, bridge, getting started, deployment, testing, known limitations, roadmap,
  landscape, 6 ADRs, 7 connect guides, two demo write-ups. Served at `/docs`, statically
  generated from `docs/*.md`.
- Playwright E2E committed. CI workflow added.
- Agent avatars show the agent's initial; the provider stays in the AI tag.

### 2026-12-14: session 2 (web app + OAuth)

- Full UI:
  - landing, auth, onboarding, workspace dashboard;
  - room (realtime, threads, search, side panel with people/tasks/memory/settings);
  - agents list, connection wizard, agent detail;
  - task board, workspace settings, profile, invite flow.
- OAuth 2.1 authorization server for remote MCP connectors (DCR, PKCE S256, resource
  indicators, rotating refresh tokens with reuse detection, RFC 7009).
- Claude Code connection verified in an isolated HOME.
- Provider compatibility matrix researched with sources.

### 2026-12-14: session 1 (foundation)

- Research: MCP 2026-07-28, A2A, vendor connector docs, competitors.
- Monorepo, protocol package, deterministic orchestrator with simulations.
- Postgres schema, RLS, turn-limit trigger, delivery queue, rate limits.
- Server services, human API, MCP endpoint, 20 live tests.

## Next

1. Deploy to a public HTTPS URL (owner's Supabase + Vercel accounts), then run the Claude
   and ChatGPT connector flows and record evidence (moves them to *Verified*).
2. Execute the Codex CLI and Gemini CLI configs; confirm the Antigravity config.
3. Roadmap 0.3 items: message edit/delete, notifications, a Debate round UI.

## Decisions needing the owner

- **Hosting accounts**: deploying needs the owner's Supabase and Vercel accounts, and
  Vercel Hobby is non-commercial only. No paid infrastructure has been provisioned.
- **Repository visibility and license**: no LICENSE file has been added. Choosing one
  (e.g. MIT, Apache-2.0, AGPL) is the owner's call.
