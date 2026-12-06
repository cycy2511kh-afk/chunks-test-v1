-- Allow active admins to read all teachers' students, scoring_sessions, and scoring_attempts
-- while keeping INSERT/UPDATE/DELETE strictly scoped to teacher_id = (select auth.uid()).

drop policy if exists students_select_policy on public.students;
create policy students_select_policy
  on public.students
  for select
  to authenticated
  using (
    public.is_active_profile()
    and (
      teacher_id = (select auth.uid())
      or public.is_active_admin()
    )
  );

drop policy if exists scoring_sessions_select_policy on public.scoring_sessions;
create policy scoring_sessions_select_policy
  on public.scoring_sessions
  for select
  to authenticated
  using (
    public.is_active_profile()
    and (
      teacher_id = (select auth.uid())
      or public.is_active_admin()
    )
  );

drop policy if exists scoring_attempts_select_policy on public.scoring_attempts;
create policy scoring_attempts_select_policy
  on public.scoring_attempts
  for select
  to authenticated
  using (
    public.is_active_profile()
    and (
      teacher_id = (select auth.uid())
      or public.is_active_admin()
    )
  );
