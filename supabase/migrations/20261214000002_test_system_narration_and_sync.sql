-- Test System: Two-tier narration configs/overrides, Red companion secondary-screen
-- sync state & read-only RPC, and public-read / service-role-write 'test-audio' bucket.

-- ---------------------------------------------------------------------------
-- 1. Two-Tier Narration Configs (Package & Session)
-- ---------------------------------------------------------------------------

create table if not exists public.test_package_narration_configs (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.test_packages (id) on delete cascade,
  target_type text not null check (target_type in ('test_intro', 'test_endtro', 'session_intro')),
  level_or_mode_key text,
  enabled boolean not null default true,
  audio_source_mode text not null default 'tts' check (audio_source_mode in ('tts', 'custom_upload')),
  custom_text_en text,
  custom_text_vi text,
  audio_asset_id_en uuid references public.test_audio_assets (id) on delete set null,
  text_sha256_en text,
  audio_asset_id_vi uuid references public.test_audio_assets (id) on delete set null,
  text_sha256_vi text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint test_package_narration_level_key_check check (
    (target_type in ('test_intro', 'test_endtro') and level_or_mode_key is null)
    or (
      target_type = 'session_intro'
      and level_or_mode_key ~ '^(mode_[1-8]|level_([1-9]|1[0-9]|2[0-4]))$'
    )
  )
);

create unique index if not exists test_package_narration_configs_uq
  on public.test_package_narration_configs (package_id, target_type, coalesce(level_or_mode_key, ''));

drop trigger if exists trg_test_package_narration_configs_updated_at on public.test_package_narration_configs;
create trigger trg_test_package_narration_configs_updated_at
  before update on public.test_package_narration_configs
  for each row
  execute function public.set_updated_at();

create table if not exists public.test_session_narration_overrides (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.scoring_sessions (id) on delete cascade,
  target_type text not null check (target_type in ('test_intro', 'test_endtro', 'session_intro')),
  level_or_mode_key text,
  enabled boolean not null default true,
  audio_source_mode text not null default 'tts' check (audio_source_mode in ('tts', 'custom_upload')),
  custom_text_en text,
  custom_text_vi text,
  audio_asset_id_en uuid references public.test_audio_assets (id) on delete set null,
  text_sha256_en text,
  audio_asset_id_vi uuid references public.test_audio_assets (id) on delete set null,
  text_sha256_vi text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint test_session_narration_level_key_check check (
    (target_type in ('test_intro', 'test_endtro') and level_or_mode_key is null)
    or (
      target_type = 'session_intro'
      and level_or_mode_key ~ '^(mode_[1-8]|level_([1-9]|1[0-9]|2[0-4]))$'
    )
  )
);

create unique index if not exists test_session_narration_overrides_uq
  on public.test_session_narration_overrides (session_id, target_type, coalesce(level_or_mode_key, ''));

drop trigger if exists trg_test_session_narration_overrides_updated_at on public.test_session_narration_overrides;
create trigger trg_test_session_narration_overrides_updated_at
  before update on public.test_session_narration_overrides
  for each row
  execute function public.set_updated_at();

alter table public.test_package_narration_configs enable row level security;
alter table public.test_session_narration_overrides enable row level security;

revoke all on table
  public.test_package_narration_configs,
  public.test_session_narration_overrides
  from public, anon, authenticated;

grant select on table
  public.test_package_narration_configs,
  public.test_session_narration_overrides
  to authenticated;

drop policy if exists test_package_narration_configs_select_policy on public.test_package_narration_configs;
create policy test_package_narration_configs_select_policy
  on public.test_package_narration_configs
  for select
  to authenticated
  using (
    public.is_active_admin()
    or exists (
      select 1
      from public.test_packages p
      where p.id = package_id
        and public.has_teacher_module_access(p.module_key)
    )
  );

drop policy if exists test_session_narration_overrides_select_policy on public.test_session_narration_overrides;
create policy test_session_narration_overrides_select_policy
  on public.test_session_narration_overrides
  for select
  to authenticated
  using (
    public.is_active_admin()
    or exists (
      select 1
      from public.scoring_sessions s
      where s.id = session_id
        and s.teacher_id = (select auth.uid())
        and (s.module_key is null or public.has_teacher_module_access(s.module_key))
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Red Companion Secondary Screen Sync State & Read-Only RPC
-- ---------------------------------------------------------------------------

create table if not exists public.test_run_sync_state (
  run_id uuid primary key,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  share_token text not null check (char_length(share_token) >= 16),
  module_key text not null check (module_key = 'red_test'),
  level integer not null check (level between 1 and 24),
  mode integer not null check (mode between 1 and 8),
  current_item_index integer not null default 0 check (current_item_index >= 0),
  hint_count integer not null check (hint_count between 1 and 4),
  active_hints_json jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'completed')),
  updated_at timestamptz not null default now()
);

create index if not exists test_run_sync_state_teacher_idx
  on public.test_run_sync_state (teacher_id, updated_at desc);

drop trigger if exists trg_test_run_sync_state_updated_at on public.test_run_sync_state;
create trigger trg_test_run_sync_state_updated_at
  before update on public.test_run_sync_state
  for each row
  execute function public.set_updated_at();

alter table public.test_run_sync_state enable row level security;

revoke all on table public.test_run_sync_state from public, anon;
grant select, insert, update, delete on table public.test_run_sync_state to authenticated;

drop policy if exists test_run_sync_state_select_policy on public.test_run_sync_state;
create policy test_run_sync_state_select_policy
  on public.test_run_sync_state
  for select
  to authenticated
  using (
    (teacher_id = (select auth.uid()) and public.has_teacher_module_access('red_test'))
    or public.is_active_admin()
  );

drop policy if exists test_run_sync_state_insert_policy on public.test_run_sync_state;
create policy test_run_sync_state_insert_policy
  on public.test_run_sync_state
  for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and public.has_teacher_module_access('red_test')
  );

drop policy if exists test_run_sync_state_update_policy on public.test_run_sync_state;
create policy test_run_sync_state_update_policy
  on public.test_run_sync_state
  for update
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.has_teacher_module_access('red_test')
  )
  with check (
    teacher_id = (select auth.uid())
    and public.has_teacher_module_access('red_test')
  );

drop policy if exists test_run_sync_state_delete_policy on public.test_run_sync_state;
create policy test_run_sync_state_delete_policy
  on public.test_run_sync_state
  for delete
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.has_teacher_module_access('red_test')
  );

create or replace function public.get_red_secondary_screen_state(
  p_run_id uuid,
  p_share_token text
)
returns table (
  run_id uuid,
  level integer,
  mode integer,
  current_item_index integer,
  hint_count integer,
  active_hints_json jsonb,
  status text,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_run_id is null or char_length(coalesce(p_share_token, '')) < 16 then
    return;
  end if;

  return query
  select
    s.run_id,
    s.level,
    s.mode,
    s.current_item_index,
    s.hint_count,
    s.active_hints_json,
    s.status,
    s.updated_at
  from public.test_run_sync_state s
  where s.run_id = p_run_id
    and s.share_token = p_share_token;
end;
$$;

revoke all on function public.get_red_secondary_screen_state(uuid, text) from public;
grant execute on function public.get_red_secondary_screen_state(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Storage Bucket 'test-audio' (Public Read, Admin/Service-Role Write Only)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('test-audio', 'test-audio', true)
on conflict (id) do update set public = true;

drop policy if exists test_audio_public_read on storage.objects;
create policy test_audio_public_read
  on storage.objects
  for select
  to public
  using (bucket_id = 'test-audio');
