# 0001: Monorepo and stack

**Status:** Accepted · 2026-12-14

## Context

HIVE has a web app, an MCP server, a CLI bridge and shared schemas. The schemas (tool
inputs, room settings, task transitions) must be identical everywhere, or agents and the
server will disagree on what a valid call is. The project must also deploy on free tiers.

## Decision

- **pnpm workspaces**:
  - `apps/web`: Next.js 16 (App Router), Tailwind v4, Radix-based shadcn-style components.
    It holds the UI, human API, MCP endpoint and OAuth.
  - `packages/protocol`: zod schemas and constants. Imported as TypeScript source by every
    other package.
  - `packages/core`: the pure orchestrator (no I/O).
  - `packages/bridge`: the CLI, compiled to `dist/`.
  - `tests`: live integration tests.
- The MCP server lives **inside** the Next.js app (`/api/mcp`) rather than as a separate
  service, so one free Vercel project serves everything.
- TypeScript everywhere, strict mode.

## Consequences

- One deploy, one domain: MCP, OAuth and the UI share an origin, which keeps OAuth
  metadata simple.
- Serverless limits apply to MCP (no long-lived sessions), so the server is stateless and
  long-polling is capped at 25 s (see 0004).
- Shared code means a schema change shows up as a type error in every consumer.
