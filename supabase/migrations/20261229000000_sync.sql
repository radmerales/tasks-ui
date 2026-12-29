-- Secure Supabase sync schema for Tasks UI (local/dev email auth; no third-party provider).
-- Business RPCs are SECURITY INVOKER and run as `authenticated`; RLS is the tenant boundary.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table private.sync_config (
  id smallint primary key check (id = 1),
  min_schema integer not null default 1 check (min_schema >= 1),
  maintenance boolean not null default false,
  maintenance_message text not null default 'Sync is temporarily unavailable.'
);

insert into private.sync_config (id) values (1) on conflict (id) do nothing;

create table private.sync_states (
  user_id uuid primary key references auth.users(id) on delete cascade,
  generation integer not null default 1 check (generation between 1 and 2147483647),
  revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  format text,
  schema_version integer,
  vault_id text,
  kdf_alg text,
  kdf_iterations integer,
  kdf_salt text,
  cipher_alg text,
  iv text,
  ciphertext text,
  content_hash bytea,
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint sync_state_shape check (
    (
      deleted_at is null
      and revision > 0
      and format = 'tasks-ui-e2e-v1'
      and schema_version = 1
      and vault_id ~ '^[A-Za-z0-9_-]{22}$'
      and kdf_alg = 'PBKDF2-HMAC-SHA-256'
      and kdf_iterations = 600000
      and kdf_salt ~ '^[A-Za-z0-9_-]{22}$'
      and cipher_alg = 'AES-256-GCM'
      and iv ~ '^[A-Za-z0-9_-]{16}$'
      and ciphertext ~ '^[A-Za-z0-9_-]+$'
      and octet_length(ciphertext) between 24 and 2800000
      and content_hash is not null
    )
    or (
      deleted_at is not null
      and revision = 0
      and format is null and schema_version is null and vault_id is null
      and kdf_alg is null and kdf_iterations is null and kdf_salt is null
      and cipher_alg is null and iv is null and ciphertext is null and content_hash is null
    )
  )
);

create table private.sync_revisions (
  user_id uuid not null references auth.users(id) on delete cascade,
  generation integer not null,
  revision bigint not null check (revision > 0),
  hash bytea not null,
  parent_hash bytea,
  created_at timestamptz not null default now(),
  primary key (user_id, generation, revision)
);

create table private.sync_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null default now(),
  commit_count integer not null default 0,
  read_count integer not null default 0,
  delete_count integer not null default 0,
  reset_count integer not null default 0
);

alter table private.sync_states enable row level security;
alter table private.sync_states force row level security;
alter table private.sync_revisions enable row level security;
alter table private.sync_revisions force row level security;
alter table private.sync_rate_limits enable row level security;
alter table private.sync_rate_limits force row level security;
alter table private.sync_config enable row level security;
alter table private.sync_config force row level security;

create policy sync_states_select on private.sync_states
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy sync_states_insert on private.sync_states
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy sync_states_update on private.sync_states
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy sync_revisions_select on private.sync_revisions
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy sync_revisions_insert on private.sync_revisions
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy sync_revisions_delete on private.sync_revisions
  for delete to authenticated
  using (user_id = (select auth.uid()));

create policy sync_rate_limits_select on private.sync_rate_limits
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy sync_rate_limits_insert on private.sync_rate_limits
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy sync_rate_limits_update on private.sync_rate_limits
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy sync_config_read on private.sync_config
  for select to authenticated
  using (id = 1);

revoke all on all tables in schema private from public, anon;
grant select, insert, update on private.sync_states to authenticated;
grant select, insert, delete on private.sync_revisions to authenticated;
grant select, insert, update on private.sync_rate_limits to authenticated;
grant select on private.sync_config to authenticated;

-- Guard direct Data API writes; RPCs opt in for their transaction only.
create or replace function private.guard_sync_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and current_setting('app.sync_write', true) is distinct from '1' then
    raise exception 'sync_write_blocked' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger sync_states_guard
  before insert or update or delete on private.sync_states
  for each row execute function private.guard_sync_write();
create trigger sync_revisions_guard
  before insert or update or delete on private.sync_revisions
  for each row execute function private.guard_sync_write();

-- Narrow definer helper: checks the JWT session still exists and is not expired.
create or replace function private.is_session_active()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session_id uuid;
begin
  if v_uid is null then
    return false;
  end if;
  begin
    v_session_id := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  exception when others then
    return false;
  end;
  if v_session_id is null then
    return false;
  end if;
  return exists (
    select 1
    from auth.sessions s
    where s.id = v_session_id
      and s.user_id = v_uid
      and (s.not_after is null or s.not_after > now())
  );
end;
$$;

revoke all on function private.is_session_active() from public, anon;
grant execute on function private.is_session_active() to authenticated;

-- Fixed-window, row-locked per-user quota. Invoker: RLS confines it to the caller's row.
create or replace function private.consume_rate_limit(p_kind text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row private.sync_rate_limits%rowtype;
  v_limit integer;
  v_count integer;
begin
  if v_uid is null then
    return false;
  end if;
  insert into private.sync_rate_limits (user_id) values (v_uid)
  on conflict (user_id) do nothing;

  select * into v_row from private.sync_rate_limits where user_id = v_uid for update;
  if v_row.window_start < now() - interval '5 minutes' then
    update private.sync_rate_limits
    set window_start = now(), commit_count = 0, read_count = 0, delete_count = 0, reset_count = 0
    where user_id = v_uid;
    v_row.window_start := now();
    v_row.commit_count := 0;
    v_row.read_count := 0;
    v_row.delete_count := 0;
    v_row.reset_count := 0;
  end if;

  if p_kind = 'commit' then
    v_limit := 60;
    v_count := v_row.commit_count + 1;
    update private.sync_rate_limits set commit_count = v_count where user_id = v_uid;
  elsif p_kind = 'read' then
    v_limit := 120;
    v_count := v_row.read_count + 1;
    update private.sync_rate_limits set read_count = v_count where user_id = v_uid;
  elsif p_kind = 'delete' then
    v_limit := 3;
    v_count := v_row.delete_count + 1;
    update private.sync_rate_limits set delete_count = v_count where user_id = v_uid;
  elsif p_kind = 'reset' then
    v_limit := 3;
    v_count := v_row.reset_count + 1;
    update private.sync_rate_limits set reset_count = v_count where user_id = v_uid;
  else
    return false;
  end if;

  return v_count <= v_limit;
end;
$$;

revoke all on function private.consume_rate_limit(text) from public, anon;
grant execute on function private.consume_rate_limit(text) to authenticated;

create or replace function private.is_valid_envelope(
  p_format text,
  p_schema integer,
  p_vault_id text,
  p_kdf_alg text,
  p_iterations integer,
  p_salt text,
  p_cipher_alg text,
  p_iv text,
  p_ciphertext text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    p_format = 'tasks-ui-e2e-v1'
    and p_schema = 1
    and p_vault_id ~ '^[A-Za-z0-9_-]{22}$'
    and p_kdf_alg = 'PBKDF2-HMAC-SHA-256'
    and p_iterations = 600000
    and p_salt ~ '^[A-Za-z0-9_-]{22}$'
    and p_cipher_alg = 'AES-256-GCM'
    and p_iv ~ '^[A-Za-z0-9_-]{16}$'
    and p_ciphertext ~ '^[A-Za-z0-9_-]+$'
    and octet_length(p_ciphertext) between 24 and 2800000;
$$;

create or replace function private.envelope_canonical(
  p_format text,
  p_schema integer,
  p_vault_id text,
  p_kdf_alg text,
  p_iterations integer,
  p_salt text,
  p_cipher_alg text,
  p_iv text,
  p_ciphertext text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select concat_ws(
    chr(10),
    p_format,
    p_schema::text,
    p_vault_id,
    p_kdf_alg,
    p_iterations::text,
    p_salt,
    p_cipher_alg,
    p_iv,
    p_ciphertext
  );
$$;

create or replace function private.envelope_hash(
  p_format text,
  p_schema integer,
  p_vault_id text,
  p_kdf_alg text,
  p_iterations integer,
  p_salt text,
  p_cipher_alg text,
  p_iv text,
  p_ciphertext text
)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select sha256(convert_to(
    private.envelope_canonical(p_format, p_schema, p_vault_id, p_kdf_alg, p_iterations, p_salt, p_cipher_alg, p_iv, p_ciphertext),
    'UTF8'
  ));
$$;

create or replace function private.envelope_json(
  p_format text,
  p_schema integer,
  p_vault_id text,
  p_kdf_alg text,
  p_iterations integer,
  p_salt text,
  p_cipher_alg text,
  p_iv text,
  p_ciphertext text
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'format', p_format,
    'schema', p_schema,
    'vaultId', p_vault_id,
    'kdf', jsonb_build_object('alg', p_kdf_alg, 'iterations', p_iterations, 'salt', p_salt),
    'cipher', jsonb_build_object('alg', p_cipher_alg, 'iv', p_iv, 'ciphertext', p_ciphertext)
  );
$$;

create or replace function private.history_json(
  p_user uuid,
  p_generation integer,
  p_from bigint,
  p_to bigint
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'revision', r.revision,
        'hash', encode(r.hash, 'hex'),
        'parentHash', case when r.parent_hash is null then null else encode(r.parent_hash, 'hex') end
      ) order by r.revision
    ),
    '[]'::jsonb
  )
  from private.sync_revisions r
  where r.user_id = p_user
    and r.generation = p_generation
    and r.revision >= p_from
    and r.revision <= p_to;
$$;

create or replace function private.oldest_retained_revision(p_user uuid, p_generation integer)
returns bigint
language sql
stable
set search_path = ''
as $$
  select min(r.revision) from private.sync_revisions r
  where r.user_id = p_user and r.generation = p_generation;
$$;

-- Shared preamble: returns a JSON status object when the call must stop, null otherwise.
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

create or replace function public.get_sync_state(
  p_client_schema integer,
  p_generation integer,
  p_since_revision bigint
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_server_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_stop jsonb;
  v_state private.sync_states%rowtype;
  v_oldest bigint;
  v_history jsonb;
  v_complete boolean;
begin
  v_stop := private.check_preconditions(p_client_schema, 'read');
  if v_stop is not null then return v_stop; end if;
  if p_generation is null or p_generation < 0 or p_since_revision is null or p_since_revision < 0 or p_since_revision > 9007199254740991 then
    return jsonb_build_object('status', 'invalid_input', 'serverTime', v_server_ms);
  end if;

  select * into v_state from private.sync_states where user_id = v_uid;
  if not found then
    if p_generation = 0 then
      return jsonb_build_object('found', false, 'deleted', false, 'generation', 0, 'revision', 0, 'historyComplete', true, 'serverTime', v_server_ms);
    end if;
    return jsonb_build_object('found', false, 'status', 'reset_required', 'generation', 0, 'revision', 0, 'serverTime', v_server_ms);
  end if;

  if v_state.deleted_at is not null then
    return jsonb_build_object(
      'found', true,
      'deleted', true,
      'status', 'deleted',
      'generation', v_state.generation,
      'revision', 0,
      'envelope', null,
      'history', '[]'::jsonb,
      'historyComplete', true,
      'serverTime', v_server_ms
    );
  end if;

  if p_generation > 0 and p_generation <> v_state.generation then
    return jsonb_build_object(
      'status', 'stale_generation',
      'deleted', false,
      'generation', v_state.generation,
      'revision', v_state.revision,
      'serverTime', v_server_ms
    );
  end if;

  if p_since_revision > v_state.revision then
    return jsonb_build_object(
      'status', 'rollback_detected',
      'deleted', false,
      'generation', v_state.generation,
      'revision', v_state.revision,
      'serverTime', v_server_ms
    );
  end if;

  v_oldest := private.oldest_retained_revision(v_uid, v_state.generation);
  if v_oldest is null then
    v_oldest := v_state.revision;
  end if;
  v_complete := v_oldest <= (p_since_revision + 1);
  v_history := private.history_json(v_uid, v_state.generation, greatest(p_since_revision + 1, v_oldest), v_state.revision);

  return jsonb_build_object(
    'found', true,
    'deleted', false,
    'status', 'ok',
    'generation', v_state.generation,
    'revision', v_state.revision,
    'hash', encode(v_state.content_hash, 'hex'),
    'envelope', private.envelope_json(
      v_state.format, v_state.schema_version, v_state.vault_id,
      v_state.kdf_alg, v_state.kdf_iterations, v_state.kdf_salt,
      v_state.cipher_alg, v_state.iv, v_state.ciphertext
    ),
    'history', v_history,
    'historyComplete', v_complete,
    'serverTime', v_server_ms
  );
end;
$$;

create or replace function public.commit_sync_state(
  p_client_schema integer,
  p_generation integer,
  p_base_revision bigint,
  p_format text,
  p_schema integer,
  p_vault_id text,
  p_kdf_alg text,
  p_kdf_iterations integer,
  p_kdf_salt text,
  p_cipher_alg text,
  p_iv text,
  p_ciphertext text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_server_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_stop jsonb;
  v_state private.sync_states%rowtype;
  v_new private.sync_states%rowtype;
  v_hash bytea;
  v_oldest bigint;
  v_history jsonb;
  v_complete boolean;
begin
  perform set_config('app.sync_write', '1', true);
  v_stop := private.check_preconditions(p_client_schema, 'commit');
  if v_stop is not null then return v_stop; end if;
  if p_generation is null or p_generation < 1 or p_base_revision is null or p_base_revision < 0 or p_base_revision > 9007199254740991 then
    return jsonb_build_object('status', 'invalid_input', 'serverTime', v_server_ms);
  end if;
  if not private.is_valid_envelope(
    p_format, p_schema, p_vault_id, p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext
  ) then
    return jsonb_build_object('status', 'invalid_input', 'serverTime', v_server_ms);
  end if;
  v_hash := private.envelope_hash(
    p_format, p_schema, p_vault_id, p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext
  );

  select * into v_state from private.sync_states where user_id = v_uid for update;
  if not found then
    if p_generation <> 1 or p_base_revision <> 0 then
      return jsonb_build_object('status', 'reset_required', 'serverTime', v_server_ms);
    end if;
    insert into private.sync_states (
      user_id, generation, revision, format, schema_version, vault_id,
      kdf_alg, kdf_iterations, kdf_salt, cipher_alg, iv, ciphertext, content_hash, updated_at
    ) values (
      v_uid, 1, 1, p_format, p_schema, p_vault_id,
      p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext, v_hash, now()
    ) returning * into v_new;
    insert into private.sync_revisions (user_id, generation, revision, hash, parent_hash)
    values (v_uid, 1, 1, v_hash, null);
    return jsonb_build_object(
      'status', 'ok', 'generation', 1, 'revision', 1,
      'hash', encode(v_hash, 'hex'),
      'envelope', private.envelope_json(p_format, p_schema, p_vault_id, p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext),
      'serverTime', v_server_ms
    );
  end if;

  if v_state.deleted_at is not null then
    return jsonb_build_object('status', 'deleted', 'generation', v_state.generation, 'revision', 0, 'serverTime', v_server_ms);
  end if;
  if v_state.generation <> p_generation then
    return jsonb_build_object('status', 'stale_generation', 'generation', v_state.generation, 'revision', v_state.revision, 'serverTime', v_server_ms);
  end if;
  if p_base_revision > v_state.revision then
    return jsonb_build_object('status', 'rollback_detected', 'generation', v_state.generation, 'revision', v_state.revision, 'serverTime', v_server_ms);
  end if;
  if v_state.revision <> p_base_revision then
    v_oldest := private.oldest_retained_revision(v_uid, v_state.generation);
    if v_oldest is null then v_oldest := v_state.revision; end if;
    v_complete := v_oldest <= (p_base_revision + 1);
    v_history := private.history_json(v_uid, v_state.generation, greatest(p_base_revision + 1, v_oldest), v_state.revision);
    return jsonb_build_object(
      'status', 'conflict',
      'generation', v_state.generation,
      'revision', v_state.revision,
      'hash', encode(v_state.content_hash, 'hex'),
      'envelope', private.envelope_json(
        v_state.format, v_state.schema_version, v_state.vault_id,
        v_state.kdf_alg, v_state.kdf_iterations, v_state.kdf_salt,
        v_state.cipher_alg, v_state.iv, v_state.ciphertext
      ),
      'history', v_history,
      'historyComplete', v_complete,
      'serverTime', v_server_ms
    );
  end if;
  if v_state.vault_id <> p_vault_id
     or v_state.kdf_alg <> p_kdf_alg
     or v_state.kdf_iterations <> p_kdf_iterations
     or v_state.kdf_salt <> p_kdf_salt then
    return jsonb_build_object('status', 'vault_mismatch', 'serverTime', v_server_ms);
  end if;

  update private.sync_states
  set revision = v_state.revision + 1,
      format = p_format,
      schema_version = p_schema,
      vault_id = p_vault_id,
      kdf_alg = p_kdf_alg,
      kdf_iterations = p_kdf_iterations,
      kdf_salt = p_kdf_salt,
      cipher_alg = p_cipher_alg,
      iv = p_iv,
      ciphertext = p_ciphertext,
      content_hash = v_hash,
      updated_at = now()
  where user_id = v_uid
  returning * into v_new;

  insert into private.sync_revisions (user_id, generation, revision, hash, parent_hash)
  values (v_uid, v_new.generation, v_new.revision, v_hash, v_state.content_hash);
  delete from private.sync_revisions
  where user_id = v_uid and generation = v_new.generation and revision <= v_new.revision - 500;

  return jsonb_build_object(
    'status', 'ok',
    'generation', v_new.generation,
    'revision', v_new.revision,
    'hash', encode(v_hash, 'hex'),
    'envelope', private.envelope_json(
      v_new.format, v_new.schema_version, v_new.vault_id,
      v_new.kdf_alg, v_new.kdf_iterations, v_new.kdf_salt,
      v_new.cipher_alg, v_new.iv, v_new.ciphertext
    ),
    'serverTime', v_server_ms
  );
end;
$$;

create or replace function public.delete_my_sync_data(p_client_schema integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_server_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_stop jsonb;
  v_state private.sync_states%rowtype;
  v_new_generation integer;
begin
  perform set_config('app.sync_write', '1', true);
  v_stop := private.check_preconditions(p_client_schema, 'delete');
  if v_stop is not null then return v_stop; end if;
  select * into v_state from private.sync_states where user_id = v_uid for update;
  if not found then
    return jsonb_build_object('deleted', false, 'serverTime', v_server_ms);
  end if;
  if v_state.deleted_at is not null then
    return jsonb_build_object('deleted', true, 'generation', v_state.generation, 'serverTime', v_server_ms);
  end if;
  v_new_generation := v_state.generation + 1;
  update private.sync_states
  set deleted_at = now(),
      generation = v_new_generation,
      revision = 0,
      format = null, schema_version = null, vault_id = null,
      kdf_alg = null, kdf_iterations = null, kdf_salt = null,
      cipher_alg = null, iv = null, ciphertext = null, content_hash = null,
      updated_at = now()
  where user_id = v_uid;
  delete from private.sync_revisions where user_id = v_uid;
  return jsonb_build_object('deleted', true, 'generation', v_new_generation, 'serverTime', v_server_ms);
end;
$$;

create or replace function public.reset_sync_state(
  p_client_schema integer,
  p_generation integer,
  p_format text,
  p_schema integer,
  p_vault_id text,
  p_kdf_alg text,
  p_kdf_iterations integer,
  p_kdf_salt text,
  p_cipher_alg text,
  p_iv text,
  p_ciphertext text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_server_ms bigint := floor(extract(epoch from now()) * 1000)::bigint;
  v_stop jsonb;
  v_state private.sync_states%rowtype;
  v_new private.sync_states%rowtype;
  v_hash bytea;
begin
  perform set_config('app.sync_write', '1', true);
  v_stop := private.check_preconditions(p_client_schema, 'reset');
  if v_stop is not null then return v_stop; end if;
  if p_generation is null or p_generation < 1 then
    return jsonb_build_object('status', 'invalid_input', 'serverTime', v_server_ms);
  end if;
  if not private.is_valid_envelope(
    p_format, p_schema, p_vault_id, p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext
  ) then
    return jsonb_build_object('status', 'invalid_input', 'serverTime', v_server_ms);
  end if;
  v_hash := private.envelope_hash(
    p_format, p_schema, p_vault_id, p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext
  );
  select * into v_state from private.sync_states where user_id = v_uid for update;
  if not found then
    return jsonb_build_object('status', 'reset_required', 'serverTime', v_server_ms);
  end if;
  if v_state.deleted_at is null then
    return jsonb_build_object('status', 'conflict', 'generation', v_state.generation, 'revision', v_state.revision, 'serverTime', v_server_ms);
  end if;
  if v_state.generation <> p_generation then
    return jsonb_build_object('status', 'stale_generation', 'generation', v_state.generation, 'revision', 0, 'serverTime', v_server_ms);
  end if;
  update private.sync_states
  set deleted_at = null,
      revision = 1,
      format = p_format,
      schema_version = p_schema,
      vault_id = p_vault_id,
      kdf_alg = p_kdf_alg,
      kdf_iterations = p_kdf_iterations,
      kdf_salt = p_kdf_salt,
      cipher_alg = p_cipher_alg,
      iv = p_iv,
      ciphertext = p_ciphertext,
      content_hash = v_hash,
      updated_at = now()
  where user_id = v_uid
  returning * into v_new;
  insert into private.sync_revisions (user_id, generation, revision, hash, parent_hash)
  values (v_uid, v_new.generation, 1, v_hash, null);
  return jsonb_build_object(
    'status', 'ok',
    'generation', v_new.generation,
    'revision', 1,
    'hash', encode(v_hash, 'hex'),
    'envelope', private.envelope_json(p_format, p_schema, p_vault_id, p_kdf_alg, p_kdf_iterations, p_kdf_salt, p_cipher_alg, p_iv, p_ciphertext),
    'serverTime', v_server_ms
  );
end;
$$;

revoke all on function public.get_sync_state(integer, integer, bigint) from public, anon;
revoke all on function public.commit_sync_state(integer, integer, bigint, text, integer, text, text, integer, text, text, text, text) from public, anon;
revoke all on function public.delete_my_sync_data(integer) from public, anon;
revoke all on function public.reset_sync_state(integer, integer, text, integer, text, text, integer, text, text, text, text) from public, anon;

grant execute on function public.get_sync_state(integer, integer, bigint) to authenticated;
grant execute on function public.commit_sync_state(integer, integer, bigint, text, integer, text, text, integer, text, text, text, text) to authenticated;
grant execute on function public.delete_my_sync_data(integer) to authenticated;
grant execute on function public.reset_sync_state(integer, integer, text, integer, text, text, integer, text, text, text, text) to authenticated;

-- Private helper functions are not reachable over PostgREST (schema not exposed).
revoke all on function private.is_valid_envelope(text, integer, text, text, integer, text, text, text, text) from public, anon;
revoke all on function private.envelope_canonical(text, integer, text, text, integer, text, text, text, text) from public, anon;
revoke all on function private.envelope_hash(text, integer, text, text, integer, text, text, text, text) from public, anon;
revoke all on function private.envelope_json(text, integer, text, text, integer, text, text, text, text) from public, anon;
revoke all on function private.history_json(uuid, integer, bigint, bigint) from public, anon;
revoke all on function private.oldest_retained_revision(uuid, integer) from public, anon;
grant execute on function private.is_valid_envelope(text, integer, text, text, integer, text, text, text, text) to authenticated;
grant execute on function private.envelope_canonical(text, integer, text, text, integer, text, text, text, text) to authenticated;
grant execute on function private.envelope_hash(text, integer, text, text, integer, text, text, text, text) to authenticated;
grant execute on function private.envelope_json(text, integer, text, text, integer, text, text, text, text) to authenticated;
grant execute on function private.history_json(uuid, integer, bigint, bigint) to authenticated;
grant execute on function private.oldest_retained_revision(uuid, integer) to authenticated;
