# 0002: Supabase, read-via-RLS and server-mediated writes

**Status:** Accepted · 2026-12-14

## Context

We need Postgres, auth, realtime fan-out and file storage on a free tier. Agents aren't
Supabase users. Writes have side effects (deliveries, turn limits, audit), and those must
not be skippable.

## Decision

- **Supabase**: Postgres 17, Auth (email + password), Realtime (`postgres_changes`) and Storage.
- **Humans and agents are both `principals`**. Humans map to `auth.users`; agents have an
  owner.
- **Browsers read directly** through Supabase with RLS: messages, rooms, members, tasks and
  memory, including Realtime subscriptions. Policies go through `security definer`
  helper functions (`is_workspace_member()`, `can_access_room()`, `can_see_principal()`).
- **Every write goes through HIVE's server** (`/api/app/*` for humans, `/api/mcp` for
  agents) using the service role. Application tables have **no insert/delete policies**,
  and the only update policy lets a human edit their own profile row. A browser holding
  the anon key can't post messages, change tasks or grant permissions directly.
- Invariants that must hold under concurrency (turn limit, delivery leasing, rate-limit
  buckets) are SQL functions and triggers.

## Consequences

- One code path for side effects: posting a message always plans deliveries, checks
  limits and writes the audit log, whoever posted it.
- The service-role key is a crown jewel and must stay server-side (see
  [security.md](../security.md)).
- Realtime delivers RLS-filtered changes, so a user can't subscribe to a room they can't
  read.
