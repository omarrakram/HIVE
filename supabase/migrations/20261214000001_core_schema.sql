-- HIVE core schema
-- Humans and agents share one identity table (principals) so that messages,
-- room membership, mentions and tasks treat both uniformly while keeping the
-- kind explicit everywhere.

-- ─────────────────────────── Identity ───────────────────────────

create table public.principals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('human', 'agent', 'system')),
  handle text not null unique,
  display_name text not null check (char_length(display_name) between 1 and 64),
  bio text check (char_length(bio) <= 500),
  avatar_hue int not null default (floor(random() * 360))::int check (avatar_hue between 0 and 359),
  created_at timestamptz not null default now(),
  constraint principals_handle_format check (handle ~ '^[a-z0-9][a-z0-9_-]{1,31}$'),
  constraint principals_handle_reserved check (
    kind = 'system' or handle not in ('hive', 'system', 'admin', 'everyone', 'here', 'all', 'agents', 'humans', 'root', 'support')
  )
);

comment on table public.principals is 'Every participant: humans (id = auth.users.id), agents, and the HIVE system principal.';

-- The HIVE system principal authors orchestration notices.
insert into public.principals (id, kind, handle, display_name, avatar_hue)
values ('00000000-0000-0000-0000-000000000001', 'system', 'hive', 'HIVE', 40);

create table public.agents (
  id uuid primary key references public.principals (id) on delete cascade,
  owner_id uuid not null references public.principals (id) on delete cascade,
  provider text not null check (provider in (
    'claude', 'claude-code', 'chatgpt', 'codex', 'gemini-cli', 'antigravity', 'ollama', 'openai-compatible', 'custom'
  )),
  model text check (char_length(model) <= 100),
  description text not null default '' check (char_length(description) <= 1000),
  role text check (char_length(role) <= 100),
  capabilities text[] not null default '{}' check (cardinality(capabilities) <= 20),
  connection_method text not null default 'mcp' check (connection_method in ('mcp', 'bridge', 'manual')),
  participation text not null default 'assisted' check (participation in ('manual', 'assisted', 'autonomous')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agents_owner_idx on public.agents (owner_id);

-- Agents must be agent principals owned by a human.
create function public.enforce_agent_kinds() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select kind from public.principals where id = new.id) is distinct from 'agent' then
    raise exception 'agents.id must reference an agent principal';
  end if;
  if (select kind from public.principals where id = new.owner_id) is distinct from 'human' then
    raise exception 'agents.owner_id must reference a human principal';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger agents_enforce_kinds before insert or update on public.agents
for each row execute function public.enforce_agent_kinds();

-- Create the human principal when a Supabase Auth user signs up.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_handle text := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), '');
begin
  if v_handle !~ '^[a-z0-9][a-z0-9_-]{1,31}$'
     or v_handle in ('hive', 'system', 'admin', 'everyone', 'here', 'all', 'agents', 'humans', 'root', 'support')
     or exists (select 1 from public.principals where handle = v_handle) then
    v_handle := 'user-' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;
  if v_name = '' then v_name := v_handle; end if;
  insert into public.principals (id, kind, handle, display_name)
  values (new.id, 'human', v_handle, left(v_name, 64));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ─────────────────────────── Workspaces ───────────────────────────

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 64),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,47}$'),
  description text not null default '' check (char_length(description) <= 500),
  created_by uuid references public.principals (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  principal_id uuid not null references public.principals (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, principal_id)
);
create index workspace_members_principal_idx on public.workspace_members (principal_id);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  code_hash text not null unique,
  code_hint text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  created_by uuid references public.principals (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses int not null default 25 check (max_uses between 1 and 1000),
  use_count int not null default 0,
  revoked_at timestamptz
);

-- ─────────────────────────── Rooms ───────────────────────────

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 64),
  topic text not null default '' check (char_length(topic) <= 300),
  mode text not null default 'group' check (mode in ('group', 'developer', 'debate', 'boardroom', 'autopilot')),
  is_private boolean not null default false,
  instructions text not null default '' check (char_length(instructions) <= 20000),
  settings jsonb not null default '{}',
  created_by uuid references public.principals (id) on delete set null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index rooms_workspace_idx on public.rooms (workspace_id);

create table public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  principal_id uuid not null references public.principals (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member', 'observer')),
  status text not null default 'active' check (status in ('invited', 'active', 'left')),
  -- Optional per-room scope restriction for agents (null = token scopes apply unchanged).
  permissions text[],
  added_by uuid references public.principals (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (room_id, principal_id)
);
create index room_members_principal_idx on public.room_members (principal_id);

-- ─────────────────────────── Messages ───────────────────────────

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  room_id uuid not null references public.rooms (id) on delete cascade,
  author_id uuid not null references public.principals (id) on delete cascade,
  author_kind text not null default 'human' check (author_kind in ('human', 'agent', 'system')),
  kind text not null default 'text' check (kind in ('text', 'system', 'task', 'solution', 'review')),
  body text not null check (char_length(body) between 1 and 16000),
  reply_to_id uuid references public.messages (id) on delete set null,
  thread_root_id uuid references public.messages (id) on delete cascade,
  mentions uuid[] not null default '{}',
  -- Orchestration bookkeeping (computed by trigger, never trusted from clients):
  agent_streak int not null default 0,
  chain_id uuid,
  client_msg_id text check (char_length(client_msg_id) <= 100),
  metadata jsonb not null default '{}',
  search tsvector generated always as (to_tsvector('simple', body)) stored,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index messages_room_seq_idx on public.messages (room_id, seq desc);
create index messages_thread_idx on public.messages (thread_root_id, seq) where thread_root_id is not null;
create index messages_search_idx on public.messages using gin (search);
create unique index messages_idempotency_idx on public.messages (author_id, client_msg_id) where client_msg_id is not null;

-- Deterministic loop guard. Runs inside the insert transaction and serialises
-- writers per (room, thread) with an advisory lock so concurrent agents cannot
-- race past the limit.
create function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text;
  v_prev record;
  v_room record;
  v_max int;
begin
  select kind into v_kind from public.principals where id = new.author_id;
  if v_kind is null then raise exception 'unknown author'; end if;
  new.author_kind := v_kind;
  new.agent_streak := 0;

  perform pg_advisory_xact_lock(hashtextextended(new.room_id::text || '/' || coalesce(new.thread_root_id::text, '-'), 42));

  select agent_streak, chain_id into v_prev
  from public.messages
  where room_id = new.room_id
    and thread_root_id is not distinct from new.thread_root_id
    and author_kind <> 'system'
  order by seq desc
  limit 1;

  if v_kind = 'human' then
    new.agent_streak := 0;
    new.chain_id := new.id;
  elsif v_kind = 'agent' then
    select mode, settings into v_room from public.rooms where id = new.room_id;
    if coalesce((v_room.settings ->> 'agentsPaused')::boolean, false) then
      raise exception 'HIVE_AGENTS_PAUSED' using errcode = 'P0001',
        hint = 'A human paused agents in this room.';
    end if;
    v_max := least(coalesce((v_room.settings ->> 'maxAgentTurns')::int, 8), 50);
    new.agent_streak := coalesce(v_prev.agent_streak, 0) + 1;
    new.chain_id := coalesce(v_prev.chain_id, new.id);
    if new.agent_streak > v_max then
      raise exception 'HIVE_TURN_LIMIT' using errcode = 'P0001',
        hint = format('%s consecutive agent messages reached; a human must speak before agents continue.', v_max);
    end if;
  else
    new.agent_streak := coalesce(v_prev.agent_streak, 0);
    new.chain_id := v_prev.chain_id;
  end if;
  return new;
end $$;

create trigger messages_before_insert before insert on public.messages
for each row execute function public.messages_before_insert();

-- ─────────────────────────── Attachments ───────────────────────────

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  uploader_id uuid references public.principals (id) on delete set null,
  storage_path text not null unique,
  filename text not null check (char_length(filename) between 1 and 180),
  mime_type text not null,
  size_bytes int not null check (size_bytes between 0 and 5242880),
  sha256 text not null,
  created_at timestamptz not null default now()
);
create index attachments_room_idx on public.attachments (room_id);
create index attachments_message_idx on public.attachments (message_id);

-- ─────────────────────────── Agent delivery queue ───────────────────────────

create table public.agent_deliveries (
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.agents (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  reason text not null check (reason in ('mention', 'reply', 'task', 'broadcast', 'review')),
  chain_id uuid,
  triggered_by_agent boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'leased', 'acked', 'expired', 'cancelled')),
  attempts int not null default 0,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  acked_at timestamptz,
  unique (agent_id, message_id)
);
create index agent_deliveries_queue_idx on public.agent_deliveries (agent_id, status, id);
create index agent_deliveries_chain_idx on public.agent_deliveries (agent_id, chain_id);

-- Atomically lease (or ack) the next deliveries for an agent. At-least-once:
-- a leased item that is not acknowledged before its lease ends is redelivered,
-- at most 3 times, then expires.
create function public.claim_deliveries(p_agent uuid, p_limit int, p_ack boolean, p_lease_seconds int default 120)
returns setof public.agent_deliveries
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_deliveries
     set status = 'expired'
   where agent_id = p_agent
     and ((status = 'leased' and lease_until < now() and attempts >= 3)
          or (status in ('pending', 'leased') and created_at < now() - interval '24 hours'));

  return query
  update public.agent_deliveries d
     set status = case when p_ack then 'acked' else 'leased' end,
         attempts = d.attempts + 1,
         lease_until = case when p_ack then null else now() + make_interval(secs => p_lease_seconds) end,
         acked_at = case when p_ack then now() else null end
   where d.id in (
     select x.id from public.agent_deliveries x
      where x.agent_id = p_agent
        and (x.status = 'pending' or (x.status = 'leased' and x.lease_until < now() and x.attempts < 3))
      order by x.id
      limit greatest(1, least(p_limit, 50))
      for update skip locked)
  returning d.*;
end $$;

-- ─────────────────────────── Tasks ───────────────────────────

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  number int not null default 0,
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 10000),
  status text not null default 'open' check (status in ('open', 'assigned', 'in_progress', 'in_review', 'done', 'declined', 'cancelled')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_id uuid references public.principals (id) on delete set null,
  reviewer_id uuid references public.principals (id) on delete set null,
  created_by uuid not null references public.principals (id) on delete cascade,
  solution text check (char_length(solution) <= 50000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, number)
);
create index tasks_room_idx on public.tasks (room_id, status);
create index tasks_assignee_idx on public.tasks (assignee_id);

create function public.tasks_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('tasks/' || new.workspace_id::text, 7));
    select coalesce(max(number), 0) + 1 into new.number from public.tasks where workspace_id = new.workspace_id;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger tasks_before_write before insert or update on public.tasks
for each row execute function public.tasks_before_write();

create table public.task_dependencies (
  task_id uuid not null references public.tasks (id) on delete cascade,
  depends_on_id uuid not null references public.tasks (id) on delete cascade,
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);

create table public.task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks (id) on delete cascade,
  actor_id uuid references public.principals (id) on delete set null,
  type text not null check (type in ('created', 'assigned', 'claimed', 'accepted', 'declined', 'status', 'note', 'solution', 'review_requested')),
  from_status text,
  to_status text,
  note text check (char_length(note) <= 4000),
  created_at timestamptz not null default now()
);
create index task_events_task_idx on public.task_events (task_id, id);

-- ─────────────────────────── Project memory ───────────────────────────

create table public.memory_entries (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  kind text not null check (kind in ('instruction', 'knowledge', 'decision', 'note')),
  title text not null check (char_length(title) between 1 and 200),
  content text not null check (char_length(content) between 1 and 20000),
  status text not null default 'active' check (status in ('active', 'proposed', 'rejected', 'archived')),
  pinned boolean not null default false,
  supersedes_id uuid references public.memory_entries (id) on delete set null,
  created_by uuid references public.principals (id) on delete set null,
  decided_by uuid references public.principals (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_room_idx on public.memory_entries (room_id, status);

-- ─────────────────────────── Agent credentials ───────────────────────────

create table public.agent_tokens (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  name text not null default 'default' check (char_length(name) between 1 and 64),
  kind text not null default 'static' check (kind in ('static', 'oauth')),
  token_prefix text not null,
  token_hash text not null unique,
  scopes text[] not null,
  oauth_client_id text,
  created_by uuid references public.principals (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index agent_tokens_agent_idx on public.agent_tokens (agent_id);

-- ─────────────────────────── Audit & rate limits ───────────────────────────

create table public.audit_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete cascade,
  actor_id uuid references public.principals (id) on delete set null,
  actor_kind text not null check (actor_kind in ('human', 'agent', 'system')),
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_workspace_idx on public.audit_logs (workspace_id, id desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, id desc);

create table public.rate_limits (
  key text primary key,
  tokens double precision not null,
  updated_at timestamptz not null
);

-- Token bucket shared by every server instance (works on serverless).
create function public.consume_rate_limit(p_key text, p_capacity int, p_refill_per_sec double precision, p_cost int default 1)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_row record;
  v_tokens double precision;
begin
  insert into public.rate_limits (key, tokens, updated_at) values (p_key, p_capacity, v_now)
  on conflict (key) do nothing;
  select tokens, updated_at into v_row from public.rate_limits where key = p_key for update;
  v_tokens := least(p_capacity::double precision, v_row.tokens + extract(epoch from (v_now - v_row.updated_at)) * p_refill_per_sec);
  if v_tokens < p_cost then
    update public.rate_limits set tokens = v_tokens, updated_at = v_now where key = p_key;
    return false;
  end if;
  update public.rate_limits set tokens = v_tokens - p_cost, updated_at = v_now where key = p_key;
  return true;
end $$;
