-- Initial schema, indexes, triggers, RLS helpers, strict teacher-scoped RLS, and admin RPC
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  display_name text not null,
  role text not null check (role in ('admin', 'teacher')),
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format_check check (
    username = lower(btrim(username))
    and char_length(username) between 3 and 32
    and username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'
  ),
  constraint profiles_display_name_nonempty_check check (
    char_length(btrim(display_name)) > 0
  )
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint students_name_nonempty_check check (
    char_length(btrim(name)) > 0
  )
);

create table public.scoring_sessions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  student_ids uuid[] not null default '{}',
  started_at timestamptz not null,
  finished_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint scoring_sessions_title_nonempty_check check (
    char_length(btrim(title)) > 0
  )
);

create table public.scoring_attempts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.scoring_sessions (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  question_number integer not null check (question_number > 0),
  status text not null check (status in ('probe_open', 'finalized')),
  entered_probe_flow boolean not null default false,
  probe_event_count integer not null default 0 check (probe_event_count >= 0),
  effective_color text not null check (
    effective_color in ('red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'purple')
  ),
  timestamp timestamptz not null default now(),
  unique (session_id, student_id, question_number)
);

-- ---------------------------------------------------------------------------
-- 2. Indexes
-- ---------------------------------------------------------------------------

create index students_teacher_id_idx
  on public.students (teacher_id);

create index scoring_sessions_teacher_id_idx
  on public.scoring_sessions (teacher_id, started_at desc);

create index scoring_attempts_session_id_idx
  on public.scoring_attempts (session_id);

create index scoring_attempts_teacher_id_idx
  on public.scoring_attempts (teacher_id);

create index scoring_attempts_student_id_idx
  on public.scoring_attempts (student_id);

-- ---------------------------------------------------------------------------
-- 3. updated_at Trigger on profiles
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. RLS Helper Functions (SECURITY DEFINER, STABLE, safe search_path)
-- ---------------------------------------------------------------------------

create or replace function public.is_active_profile()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
  );
$$;

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
      and p.status = 'active'
  );
$$;

revoke all on function public.is_active_profile() from public;
grant execute on function public.is_active_profile() to authenticated;

revoke all on function public.is_active_admin() from public;
grant execute on function public.is_active_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Enable RLS & Lock Down Privileges
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.scoring_sessions enable row level security;
alter table public.scoring_attempts enable row level security;

-- Block anon completely; block all direct client writes to profiles (prevents role/status escalation)
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;

revoke all on table public.students, public.scoring_sessions, public.scoring_attempts from public, anon;
grant select, insert, update, delete on table public.students, public.scoring_sessions, public.scoring_attempts to authenticated;

-- ---------------------------------------------------------------------------
-- 6. RLS Policies
-- ---------------------------------------------------------------------------

-- profiles: active user reads own profile; active admin reads all profiles
create policy profiles_select_policy
  on public.profiles
  for select
  to authenticated
  using (
    (id = (select auth.uid()) and status = 'active')
    or public.is_active_admin()
  );

-- students: strict teacher-scoped CRUD, gated by is_active_profile()
create policy students_select_policy
  on public.students
  for select
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

create policy students_insert_policy
  on public.students
  for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

create policy students_update_policy
  on public.students
  for update
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  )
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

create policy students_delete_policy
  on public.students
  for delete
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

-- scoring_sessions: strict teacher-scoped CRUD, gated by is_active_profile()
create policy scoring_sessions_select_policy
  on public.scoring_sessions
  for select
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

create policy scoring_sessions_insert_policy
  on public.scoring_sessions
  for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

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
  );

create policy scoring_sessions_delete_policy
  on public.scoring_sessions
  for delete
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

-- scoring_attempts: strict teacher-scoped CRUD + cross-table ownership verification
create policy scoring_attempts_select_policy
  on public.scoring_attempts
  for select
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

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
    )
    and exists (
      select 1
      from public.students st
      where st.id = student_id
        and st.teacher_id = (select auth.uid())
    )
  );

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
    )
    and exists (
      select 1
      from public.students st
      where st.id = student_id
        and st.teacher_id = (select auth.uid())
    )
  );

create policy scoring_attempts_delete_policy
  on public.scoring_attempts
  for delete
  to authenticated
  using (
    teacher_id = (select auth.uid())
    and public.is_active_profile()
  );

-- ---------------------------------------------------------------------------
-- 7. Admin Student Count RPC
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_account_student_counts()
returns table (
  teacher_id uuid,
  student_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.is_active_admin() then
    raise exception 'Active admin privileges required'
      using errcode = '42501';
  end if;

  return query
  select
    p.id as teacher_id,
    count(s.id)::bigint as student_count
  from public.profiles p
  left join public.students s on s.teacher_id = p.id
  group by p.id;
end;
$$;

revoke all on function public.admin_list_account_student_counts() from public, anon;
grant execute on function public.admin_list_account_student_counts() to authenticated;
