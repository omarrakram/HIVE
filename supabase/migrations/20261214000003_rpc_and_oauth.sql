-- Atomic server-side operations (service role only) and OAuth 2.1 storage
-- for remote MCP clients such as Claude custom connectors and ChatGPT
-- developer-mode connectors.

create function public.hive_create_workspace(p_actor uuid, p_name text, p_slug text, p_description text, p_room_settings jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid;
  v_room uuid;
begin
  if (select kind from public.principals where id = p_actor) is distinct from 'human' then
    raise exception 'only humans can create workspaces';
  end if;
  insert into public.workspaces (name, slug, description, created_by)
  values (p_name, p_slug, coalesce(p_description, ''), p_actor)
  returning id into v_ws;
  insert into public.workspace_members (workspace_id, principal_id, role) values (v_ws, p_actor, 'owner');
  insert into public.rooms (workspace_id, name, topic, mode, created_by, settings)
  values (v_ws, 'general', 'Humans and agents, together.', 'group', p_actor, coalesce(p_room_settings, '{}'))
  returning id into v_room;
  insert into public.room_members (room_id, principal_id, role, added_by) values (v_room, p_actor, 'owner', p_actor);
  return v_ws;
end $$;

create function public.hive_accept_invite(p_actor uuid, p_code_hash text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.workspace_invites;
begin
  select * into v_inv from public.workspace_invites where code_hash = p_code_hash for update;
  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.expires_at < now() or v_inv.use_count >= v_inv.max_uses then
    raise exception 'HIVE_INVITE_INVALID' using errcode = 'P0001';
  end if;
  if (select kind from public.principals where id = p_actor) is distinct from 'human' then
    raise exception 'only humans can accept workspace invites';
  end if;
  insert into public.workspace_members (workspace_id, principal_id, role)
  values (v_inv.workspace_id, p_actor, v_inv.role)
  on conflict (workspace_id, principal_id) do nothing;
  if found then
    update public.workspace_invites set use_count = use_count + 1 where id = v_inv.id;
  end if;
  return v_inv.workspace_id;
end $$;

-- ─────────────────────────── OAuth 2.1 ───────────────────────────

create table public.oauth_clients (
  client_id text primary key,
  client_name text not null default 'MCP client' check (char_length(client_name) <= 200),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  registration_type text not null default 'dynamic' check (registration_type in ('dynamic', 'metadata_document')),
  created_at timestamptz not null default now()
);

create table public.oauth_codes (
  code_hash text primary key,
  client_id text not null references public.oauth_clients (client_id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  user_id uuid not null references public.principals (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  scopes text[] not null,
  resource text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.oauth_refresh_tokens (
  token_hash text primary key,
  client_id text not null references public.oauth_clients (client_id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  scopes text[] not null,
  resource text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index oauth_refresh_agent_idx on public.oauth_refresh_tokens (agent_id);

alter table public.oauth_clients enable row level security;
alter table public.oauth_codes enable row level security;
alter table public.oauth_refresh_tokens enable row level security;
revoke all on public.oauth_clients, public.oauth_codes, public.oauth_refresh_tokens from anon, authenticated;
revoke execute on function public.hive_create_workspace(uuid, text, text, text, jsonb) from anon, authenticated, public;
revoke execute on function public.hive_accept_invite(uuid, text) from anon, authenticated, public;
