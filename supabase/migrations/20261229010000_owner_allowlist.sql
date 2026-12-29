-- Restrict sync API access to the single owner account, in addition to disabling signups.
-- Defense in depth: even if another auth user were created out-of-band, RPCs reject it.

create table private.allowed_emails (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

insert into private.allowed_emails (email)
values ('gpmerales@gmail.com')
on conflict (email) do nothing;

alter table private.allowed_emails enable row level security;
alter table private.allowed_emails force row level security;
revoke all on table private.allowed_emails from public, anon, authenticated;

create or replace function private.is_user_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from auth.users u
      join private.allowed_emails a on a.email = lower(u.email)
      where u.id = auth.uid()
    );
$$;

revoke all on function private.is_user_allowed() from public, anon;
grant execute on function private.is_user_allowed() to authenticated;

create or replace function private.check_preconditions(p_client_schema integer, p_kind text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_server_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_cfg private.sync_config%rowtype;
begin
  if auth.uid() is null or not private.is_session_active() then
    return jsonb_build_object('status', 'unauthenticated', 'serverTime', v_server_ms);
  end if;
  if not private.is_user_allowed() then
    return jsonb_build_object('status', 'not_allowed', 'serverTime', v_server_ms);
  end if;
  if not private.consume_rate_limit(p_kind) then
    return jsonb_build_object('status', 'rate_limited', 'serverTime', v_server_ms);
  end if;
  select * into v_cfg from private.sync_config where id = 1;
  if not found then
    return jsonb_build_object('status', 'config_missing', 'serverTime', v_server_ms);
  end if;
  if v_cfg.maintenance then
    return jsonb_build_object(
      'status', 'maintenance',
      'message', v_cfg.maintenance_message,
      'serverTime', v_server_ms
    );
  end if;
  if p_client_schema is null or p_client_schema <> 1 or v_cfg.min_schema > p_client_schema then
    return jsonb_build_object(
      'status', 'update_required',
      'minSchema', v_cfg.min_schema,
      'serverTime', v_server_ms
    );
  end if;
  return null;
end;
$$;

revoke all on function private.check_preconditions(integer, text) from public, anon;
grant execute on function private.check_preconditions(integer, text) to authenticated;
