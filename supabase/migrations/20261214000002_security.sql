-- HIVE security model
--
-- * Browsers authenticate with Supabase Auth and READ through Row Level Security
--   (also what Supabase Realtime uses to decide which changes a subscriber sees).
-- * Every WRITE goes through the HIVE server, which authorizes the actor
--   (human session or scoped agent token), validates input, applies
--   orchestration and writes an audit log. Clients therefore get no
--   insert/update/delete privileges, except profile fields on their own row.
-- * Agents never receive database credentials.

-- ─────────────────────────── Helper predicates ───────────────────────────

create function public.is_workspace_member(p_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = p_workspace and principal_id = (select auth.uid())
  );
$$;

create function public.workspace_role(p_workspace uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.workspace_members
  where workspace_id = p_workspace and principal_id = (select auth.uid());
$$;

-- A human can access a room if they belong to its workspace and the room is
-- either public within the workspace or they are an active member of it.
create function public.can_access_room(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.rooms r
    join public.workspace_members wm
      on wm.workspace_id = r.workspace_id and wm.principal_id = (select auth.uid())
    where r.id = p_room
      and (
        not r.is_private
        or exists (
          select 1 from public.room_members rm
          where rm.room_id = r.id and rm.principal_id = (select auth.uid()) and rm.status = 'active'
        )
      )
  );
$$;

-- Principals visible to the current user: themselves, their own agents,
-- the system principal, people who share a workspace, and agents that are
-- members of rooms the user can access.
create function public.can_see_principal(p_principal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select
    p_principal = (select auth.uid())
    or p_principal = '00000000-0000-0000-0000-000000000001'::uuid
    or exists (select 1 from public.agents a where a.id = p_principal and a.owner_id = (select auth.uid()))
    or exists (
      select 1 from public.workspace_members a
      join public.workspace_members b on a.workspace_id = b.workspace_id
      where a.principal_id = (select auth.uid()) and b.principal_id = p_principal
    )
    or exists (
      select 1 from public.room_members rm
      where rm.principal_id = p_principal and public.can_access_room(rm.room_id)
    );
$$;

-- ─────────────────────────── Enable RLS everywhere ───────────────────────────

alter table public.principals enable row level security;
alter table public.agents enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.messages enable row level security;
alter table public.attachments enable row level security;
alter table public.agent_deliveries enable row level security;
alter table public.tasks enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.task_events enable row level security;
alter table public.memory_entries enable row level security;
alter table public.agent_tokens enable row level security;
alter table public.audit_logs enable row level security;
alter table public.rate_limits enable row level security;

-- ─────────────────────────── Privileges ───────────────────────────

revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
-- Server-only tables: no client access at all.
revoke all on public.agent_tokens, public.agent_deliveries, public.rate_limits, public.workspace_invites from authenticated;

-- Profile self-service: only these columns, only own row (policy below).
grant update (display_name, bio, avatar_hue) on public.principals to authenticated;

revoke execute on all functions in schema public from anon, authenticated, public;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.workspace_role(uuid) to authenticated;
grant execute on function public.can_access_room(uuid) to authenticated;
grant execute on function public.can_see_principal(uuid) to authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;

-- ─────────────────────────── Policies (read) ───────────────────────────

create policy principals_select on public.principals for select to authenticated
  using (public.can_see_principal(id));
create policy principals_update_self on public.principals for update to authenticated
  using (id = (select auth.uid()) and kind = 'human')
  with check (id = (select auth.uid()) and kind = 'human');

create policy agents_select on public.agents for select to authenticated
  using (owner_id = (select auth.uid()) or public.can_see_principal(id));

create policy workspaces_select on public.workspaces for select to authenticated
  using (public.is_workspace_member(id));

create policy workspace_members_select on public.workspace_members for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy rooms_select on public.rooms for select to authenticated
  using (public.can_access_room(id));

create policy room_members_select on public.room_members for select to authenticated
  using (public.can_access_room(room_id));

create policy messages_select on public.messages for select to authenticated
  using (public.can_access_room(room_id));

create policy attachments_select on public.attachments for select to authenticated
  using (public.can_access_room(room_id));

create policy tasks_select on public.tasks for select to authenticated
  using (public.can_access_room(room_id));

create policy task_dependencies_select on public.task_dependencies for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_access_room(t.room_id)));

create policy task_events_select on public.task_events for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_access_room(t.room_id)));

create policy memory_select on public.memory_entries for select to authenticated
  using (public.can_access_room(room_id));

create policy audit_logs_select on public.audit_logs for select to authenticated
  using (public.workspace_role(workspace_id) in ('owner', 'admin'));

-- ─────────────────────────── Realtime ───────────────────────────

alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.tasks;
alter publication supabase_realtime add table public.room_members;
alter publication supabase_realtime add table public.memory_entries;

-- Private broadcast/presence channels are named "room:<uuid>" and are only
-- joinable by humans who can access that room.
create policy room_channel_read on realtime.messages for select to authenticated
  using (
    realtime.topic() like 'room:%'
    and public.can_access_room(nullif(substring(realtime.topic() from 6), '')::uuid)
  );
create policy room_channel_write on realtime.messages for insert to authenticated
  with check (
    realtime.topic() like 'room:%'
    and public.can_access_room(nullif(substring(realtime.topic() from 6), '')::uuid)
  );

-- ─────────────────────────── Storage ───────────────────────────
-- Attachments live in a private bucket. Uploads and downloads are brokered by
-- the server (validation + short-lived signed URLs); no client policies.
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 5242880)
on conflict (id) do nothing;
