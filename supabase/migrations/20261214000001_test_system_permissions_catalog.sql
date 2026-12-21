-- Test System: teacher module permissions, 24-level matrix, test catalog/audio tables,
-- unified scoring_sessions / scoring_attempts extensions, and module-gated RLS policies.

-- ---------------------------------------------------------------------------
-- 1. Teacher Module Permissions & Access Helper
-- ---------------------------------------------------------------------------

create table if not exists public.teacher_module_permissions (
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  module_key text not null check (module_key in ('green_test', 'red_test', 'blue_test')),
  enabled boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (teacher_id, module_key)
);

create index if not exists teacher_module_permissions_module_enabled_idx
  on public.teacher_module_permissions (module_key, enabled);

drop trigger if exists trg_teacher_module_permissions_updated_at on public.teacher_module_permissions;
create trigger trg_teacher_module_permissions_updated_at
  before update on public.teacher_module_permissions
  for each row
  execute function public.set_updated_at();

alter table public.teacher_module_permissions enable row level security;

revoke all on table public.teacher_module_permissions from public, anon, authenticated;
grant select on table public.teacher_module_permissions to authenticated;

drop policy if exists teacher_module_permissions_select_policy on public.teacher_module_permissions;
create policy teacher_module_permissions_select_policy
  on public.teacher_module_permissions
  for select
  to authenticated
  using (
    public.is_active_profile()
    and (
      teacher_id = (select auth.uid())
      or public.is_active_admin()
    )
  );

create or replace function public.has_teacher_module_access(p_module_key text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.is_active_admin()
    or (
      public.is_active_profile()
      and exists (
        select 1
        from public.teacher_module_permissions tmp
        where tmp.teacher_id = (select auth.uid())
          and tmp.module_key = p_module_key
          and tmp.enabled = true
      )
    );
$$;

revoke all on function public.has_teacher_module_access(text) from public, anon;
grant execute on function public.has_teacher_module_access(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Test Modules & 24-Level Canonical Matrix
-- ---------------------------------------------------------------------------

create table if not exists public.test_modules (
  module_key text primary key check (module_key in ('green_test', 'red_test', 'blue_test')),
  display_name text not null,
  short_label text not null,
  description text not null
);

insert into public.test_modules (module_key, display_name, short_label, description)
values
  (
    'green_test',
    'Green Test',
    'Focus',
    'Bilingual EN/VI display with single-language prompt audio matching the level language.'
  ),
  (
    'red_test',
    'Red Test',
    'Improv',
    '1 to 4 progressive hints matched to CVR with 1.0s pauses and read-only companion screen sync.'
  ),
  (
    'blue_test',
    'Blue Test',
    'Observe',
    '1:1 Green Test item & audio reuse with adjustable playback speed (1.5x default, up to 3.0x).'
  )
on conflict (module_key) do update set
  display_name = excluded.display_name,
  short_label = excluded.short_label,
  description = excluded.description;

create table if not exists public.test_levels_24 (
  level integer primary key check (level between 1 and 24),
  mode integer not null check (mode between 1 and 8),
  cvr_ohm integer not null check (cvr_ohm in (1, 3, 5, 7)),
  cci_a integer not null check (cci_a > 0),
  language text not null check (language in ('en', 'vi')),
  dimension text not null,
  hand_flow_name text not null,
  flow_type text not null check (flow_type in ('Blow', 'Flow', 'Chunks')),
  green_target_word_range text not null,
  green_cefr_target text not null,
  red_hint_count integer not null check (red_hint_count between 1 and 4),
  blue_speed_default numeric(3, 2) not null default 1.50,
  blue_speed_max numeric(3, 2) not null default 3.00
);

insert into public.test_levels_24 (
  level, mode, cvr_ohm, cci_a, language, dimension, hand_flow_name,
  flow_type, green_target_word_range, green_cefr_target, red_hint_count,
  blue_speed_default, blue_speed_max
)
values
  (1,  1, 1,  1, 'en', '0D', 'Maneki',          'Blow',   '8 (<10)',            'A2',    1, 1.50, 3.00),
  (2,  1, 1,  1, 'en', '0D', 'Freeze',          'Flow',   '8 (<10)',            'A2',    1, 1.50, 3.00),
  (3,  1, 1,  2, 'en', '0D', 'Peck (n=2)',      'Chunks', '8 (<10)',            'A2',    1, 1.50, 3.00),
  (4,  2, 3,  2, 'en', '1D', 'Chop-chop',       'Blow',   '10 (9-11)',          'A2-B1', 2, 1.50, 3.00),
  (5,  2, 3,  2, 'en', '1D', 'Flow',            'Flow',   '10 (9-11)',          'A2-B1', 2, 1.50, 3.00),
  (6,  2, 3,  4, 'en', '1D', 'Chunks',          'Chunks', '10 (9-11)',          'A2-B1', 2, 1.50, 3.00),
  (7,  3, 5,  3, 'en', '2D', 'Tapping',         'Blow',   '12 (11-13)',         'B1',    3, 1.50, 3.00),
  (8,  3, 5,  3, 'en', '2D', 'Drawing',         'Flow',   '12 (11-13)',         'B1',    3, 1.50, 3.00),
  (9,  3, 5,  6, 'en', '2D', 'Poking',          'Chunks', '12 (11-13)',         'B1',    3, 1.50, 3.00),
  (10, 4, 7,  4, 'en', '3D', 'Robot',           'Blow',   '14-17 (max 16-17)', 'B1-B2', 4, 1.50, 3.00),
  (11, 4, 7,  4, 'en', '3D', 'Tai chi',         'Flow',   '14-17 (max 16-17)', 'B1-B2', 4, 1.50, 3.00),
  (12, 4, 7,  8, 'en', '3D', 'Strike',          'Chunks', '14-17 (max 16-17)', 'B1-B2', 4, 1.50, 3.00),
  (13, 5, 1,  5, 'vi', '4D', 'Moving Robot',    'Blow',   '8 (<10)',            'A2',    1, 1.50, 3.00),
  (14, 5, 1,  5, 'vi', '4D', 'Moving Taichi',   'Flow',   '8 (<10)',            'A2',    1, 1.50, 3.00),
  (15, 5, 1, 10, 'vi', '4D', 'Moving Strike',   'Chunks', '8 (<10)',            'A2',    1, 1.50, 3.00),
  (16, 6, 3,  6, 'vi', '5D', 'Improv Blow',     'Blow',   '10 (9-11)',          'A2-B1', 2, 1.50, 3.00),
  (17, 6, 3,  6, 'vi', '5D', 'Improv Flow',     'Flow',   '10 (9-11)',          'A2-B1', 2, 1.50, 3.00),
  (18, 6, 3, 12, 'vi', '5D', 'Improv Chunks',   'Chunks', '10 (9-11)',          'A2-B1', 2, 1.50, 3.00),
  (19, 7, 5,  7, 'vi', '6D', 'Nuance On Board', 'Blow',   '12 (11-13)',         'B1',    3, 1.50, 3.00),
  (20, 7, 5,  7, 'vi', '6D', 'Nuance Real Time','Flow',   '12 (11-13)',         'B1',    3, 1.50, 3.00),
  (21, 7, 5, 14, 'vi', '6D', 'Nuance Mirror',   'Chunks', '12 (11-13)',         'B1',    3, 1.50, 3.00),
  (22, 8, 7,  8, 'vi', '7D', 'Eye Blow',        'Blow',   '14-17 (max 16-17)', 'B1-B2', 4, 1.50, 3.00),
  (23, 8, 7,  8, 'vi', '7D', 'Eye Flow',        'Flow',   '14-17 (max 16-17)', 'B1-B2', 4, 1.50, 3.00),
  (24, 8, 7, 16, 'vi', '7D', 'Eye Chunks',      'Chunks', '14-17 (max 16-17)', 'B1-B2', 4, 1.50, 3.00)
on conflict (level) do update set
  mode = excluded.mode,
  cvr_ohm = excluded.cvr_ohm,
  cci_a = excluded.cci_a,
  language = excluded.language,
  dimension = excluded.dimension,
  hand_flow_name = excluded.hand_flow_name,
  flow_type = excluded.flow_type,
  green_target_word_range = excluded.green_target_word_range,
  green_cefr_target = excluded.green_cefr_target,
  red_hint_count = excluded.red_hint_count,
  blue_speed_default = excluded.blue_speed_default,
  blue_speed_max = excluded.blue_speed_max;

-- ---------------------------------------------------------------------------
-- 3. Test Packages, Audio Assets & Test Items
-- ---------------------------------------------------------------------------

create table if not exists public.test_packages (
  id uuid primary key default gen_random_uuid(),
  set_id text not null check (set_id in ('Set 1', 'Set 2', 'Set 3')),
  module_key text not null references public.test_modules (module_key),
  package_version text not null default 'v1',
  title text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (set_id, module_key, package_version)
);

drop trigger if exists trg_test_packages_updated_at on public.test_packages;
create trigger trg_test_packages_updated_at
  before update on public.test_packages
  for each row
  execute function public.set_updated_at();

create table if not exists public.test_audio_assets (
  id uuid primary key default gen_random_uuid(),
  asset_key text not null unique,
  storage_bucket text not null default 'test-audio',
  storage_path text not null,
  public_url text not null,
  language text not null check (language in ('en', 'vi', 'bilingual')),
  source_mode text not null check (source_mode in ('tts', 'custom_upload', 'system_static')),
  text_sha256 text,
  duration_ms integer,
  byte_size integer,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.test_items (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.test_packages (id) on delete cascade,
  set_id text not null check (set_id in ('Set 1', 'Set 2', 'Set 3')),
  module_key text not null references public.test_modules (module_key),
  package_version text not null default 'v1',
  item_uid text not null,
  mode integer not null check (mode between 1 and 8),
  level integer not null references public.test_levels_24 (level),
  order_in_level integer not null check (order_in_level > 0),
  cvr_ohm integer not null check (cvr_ohm in (1, 3, 5, 7)),
  cci_a integer not null check (cci_a > 0),
  prompt_language text not null check (prompt_language in ('en', 'vi')),
  prompt_text_for_tts text not null,
  sentence_en text,
  sentence_vi text,
  hint_count integer check (hint_count is null or (hint_count between 1 and 4)),
  hints_json jsonb,
  pause_between_hints_sec numeric(3, 1) not null default 0.0,
  source_green_item_uid text,
  audio_reuse_policy text,
  audio_asset_id uuid references public.test_audio_assets (id) on delete set null,
  approval_status text not null default 'APPROVED',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (set_id, item_uid, package_version),
  unique (package_id, item_uid)
);

create index if not exists test_items_pkg_level_order_idx
  on public.test_items (package_id, level, order_in_level);

create index if not exists test_items_module_set_level_idx
  on public.test_items (module_key, set_id, level, order_in_level);

drop trigger if exists trg_test_items_updated_at on public.test_items;
create trigger trg_test_items_updated_at
  before update on public.test_items
  for each row
  execute function public.set_updated_at();

-- Catalog & audio asset RLS (select-only for authenticated; writes via service_role only)
alter table public.test_modules enable row level security;
alter table public.test_levels_24 enable row level security;
alter table public.test_packages enable row level security;
alter table public.test_audio_assets enable row level security;
alter table public.test_items enable row level security;

revoke all on table
  public.test_modules,
  public.test_levels_24,
  public.test_packages,
  public.test_audio_assets,
  public.test_items
  from public, anon, authenticated;

grant select on table
  public.test_modules,
  public.test_levels_24,
  public.test_packages,
  public.test_audio_assets,
  public.test_items
  to authenticated;

drop policy if exists test_modules_select_policy on public.test_modules;
create policy test_modules_select_policy
  on public.test_modules
  for select
  to authenticated
  using (public.is_active_profile());

drop policy if exists test_levels_24_select_policy on public.test_levels_24;
create policy test_levels_24_select_policy
  on public.test_levels_24
  for select
  to authenticated
  using (public.is_active_profile());

drop policy if exists test_audio_assets_select_policy on public.test_audio_assets;
create policy test_audio_assets_select_policy
  on public.test_audio_assets
  for select
  to authenticated
  using (public.is_active_profile());

drop policy if exists test_packages_select_policy on public.test_packages;
create policy test_packages_select_policy
  on public.test_packages
  for select
  to authenticated
  using (public.has_teacher_module_access(module_key));

drop policy if exists test_items_select_policy on public.test_items;
create policy test_items_select_policy
  on public.test_items
  for select
  to authenticated
  using (public.has_teacher_module_access(module_key));

-- ---------------------------------------------------------------------------
-- 4. Unified Runtime Extensions on students, scoring_sessions, scoring_attempts
-- ---------------------------------------------------------------------------

alter table public.students
  add column if not exists course text,
  add column if not exists level integer check (level is null or (level between 1 and 24));

alter table public.scoring_sessions
  add column if not exists module_key text check (module_key is null or module_key in ('green_test', 'red_test', 'blue_test')),
  add column if not exists set_id text check (set_id is null or set_id in ('Set 1', 'Set 2', 'Set 3')),
  add column if not exists package_id uuid references public.test_packages (id) on delete set null,
  add column if not exists test_level integer check (test_level is null or (test_level between 1 and 24)),
  add column if not exists playback_speed numeric(3, 2) check (playback_speed is null or (playback_speed >= 0.50 and playback_speed <= 3.00));

alter table public.scoring_attempts
  add column if not exists test_item_id uuid references public.test_items (id) on delete set null;

create index if not exists scoring_sessions_module_key_idx
  on public.scoring_sessions (module_key)
  where module_key is not null;

create index if not exists scoring_attempts_test_item_id_idx
  on public.scoring_attempts (test_item_id)
  where test_item_id is not null;

-- Update scoring_sessions & scoring_attempts INSERT/UPDATE RLS to enforce module access
drop policy if exists scoring_sessions_insert_policy on public.scoring_sessions;
create policy scoring_sessions_insert_policy
  on public.scoring_sessions
  for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
    and (module_key is null or public.has_teacher_module_access(module_key))
  );

drop policy if exists scoring_sessions_update_policy on public.scoring_sessions;
create policy scoring_sessions_update_policy
  on public.scoring_sessions
  for update
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  )
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
    and (module_key is null or public.has_teacher_module_access(module_key))
  );

drop policy if exists scoring_attempts_insert_policy on public.scoring_attempts;
create policy scoring_attempts_insert_policy
  on public.scoring_attempts
  for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
    and exists (
      select 1
      from public.scoring_sessions s
      where s.id = session_id
        and s.teacher_id = (select auth.uid())
        and (s.module_key is null or public.has_teacher_module_access(s.module_key))
    )
    and exists (
      select 1
      from public.students st
      where st.id = student_id
        and st.teacher_id = (select auth.uid())
    )
  );

drop policy if exists scoring_attempts_update_policy on public.scoring_attempts;
create policy scoring_attempts_update_policy
  on public.scoring_attempts
  for update
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  )
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
    and exists (
      select 1
      from public.scoring_sessions s
      where s.id = session_id
        and s.teacher_id = (select auth.uid())
        and (s.module_key is null or public.has_teacher_module_access(s.module_key))
    )
    and exists (
      select 1
      from public.students st
      where st.id = student_id
        and st.teacher_id = (select auth.uid())
    )
  );
