-- PENDING - NOT APPLIED. Needs Louis's go. Move up one folder once it is in.
--
-- Closes tables that any signed-in account could read, change or empty.
--
-- Eight tables carried a rule from the app's first weeks that said yes to every
-- signed-in account: client_programs, client_nutrition, nutrition_plans,
-- program_workouts, workout_exercises, exercise_sets, client_exercise_sets and
-- admin_notifications. On top of that, a client could read every other profile
-- in the same company and change its programs.
--
-- After this:
--   a client      reads themselves, their coaches, the programs they were given
--                 or have trained on, and their own nutrition. Writes only their
--                 own nutrition here.
--   a coach       reads and changes their own company's clients and programs.
--   super admin   everything, as before.
--   anyone else   nothing (a login with no profile, or another company).
--
-- The app's server uses the service role and is not affected.
--
-- Checks itself: every coach and super admin must see exactly the rows they saw
-- before (less rows left by deleted accounts), every client exactly their own,
-- and an unknown login none. Anything else raises, and the whole file rolls back.

begin;
set local lock_timeout = '5s';

create temp table _before (uid uuid, tbl text, n bigint) on commit drop;
create temp table _after  (uid uuid, tbl text, n bigint) on commit drop;

create function pg_temp.count_rows(who uuid) returns table (tbl text, n bigint)
language plpgsql as $fn$
begin
  foreach tbl in array array['profiles','programs','program_workouts','workout_exercises','exercise_sets',
    'client_programs','client_exercise_sets','client_nutrition','nutrition_plans','admin_notifications'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
    set local role authenticated;
    execute format('select count(*) from public.%I', tbl) into n;
    reset role;
    return next;
  end loop;
end $fn$;

insert into _before
select p.id, c.tbl, c.n from public.profiles p cross join lateral pg_temp.count_rows(p.id) c
where p.role <> 'client';

-- 1. Who may see what ---------------------------------------------------------
--
-- In their own schema so they are not callable through the public API. Each one
-- runs once per query (a hashed subplan), never once per row.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Everyone in the caller's company, if the caller is a coach there.
create function private.org_member_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p
  where (select public.is_org_staff()) and p.organization_id = (select public.get_user_org_id())
$$;

create function private.staff_program_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.programs p
  where (select public.is_org_staff()) and p.organization_id = (select public.get_user_org_id())
$$;

-- Given to the caller, or trained on before it was taken away: their history
-- still has to be able to name what they did.
create function private.my_program_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cp.program_id from public.client_programs cp where cp.client_id = (select auth.uid())
  union
  select w.program_id from public.workout_logs l
  join public.program_workouts w on w.id = l.workout_id
  where l.client_id = (select auth.uid())
$$;

create function private.staff_workout_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select w.id from public.program_workouts w where w.program_id in (select private.staff_program_ids())
$$;

create function private.visible_workout_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select w.id from public.program_workouts w
  where w.program_id in (select private.staff_program_ids() union select private.my_program_ids())
$$;

create function private.staff_exercise_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.id from public.workout_exercises e where e.workout_id in (select private.staff_workout_ids())
$$;

create function private.visible_exercise_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.id from public.workout_exercises e where e.workout_id in (select private.visible_workout_ids())
$$;

create function private.staff_client_program_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cp.id from public.client_programs cp where cp.client_id in (select private.org_member_ids())
$$;

create function private.my_client_program_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cp.id from public.client_programs cp where cp.client_id = (select auth.uid())
$$;

create function private.my_nutrition_plan_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select n.plan_id from public.client_nutrition n where n.client_id = (select auth.uid()) and n.plan_id is not null
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

-- 2. Profiles -----------------------------------------------------------------
--
-- A client still sees their company's coaches, because the calendar names who
-- coached a session.

drop policy "Users see own org profiles" on public.profiles;
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select public.is_super_admin())
  or (organization_id = (select public.get_user_org_id())
      and ((select public.is_org_staff()) or role in ('trainer', 'admin', 'company_admin')))
);

-- 3. Programs and what is in them ---------------------------------------------

drop policy "Trainers manage own org programs" on public.programs;
drop policy "Trainers see own org programs" on public.programs;
create policy programs_select on public.programs for select to authenticated using (
  (select public.is_super_admin())
  or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
  or id in (select private.my_program_ids())
);
create policy programs_insert on public.programs for insert to authenticated with check (
  (select public.is_super_admin()) or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
);
create policy programs_update on public.programs for update to authenticated using (
  (select public.is_super_admin()) or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
);
create policy programs_delete on public.programs for delete to authenticated using (
  (select public.is_super_admin()) or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
);

do $do$
declare r record;
begin
  for r in select * from (values
    ('program_workouts',     'program_id',        'staff_program_ids',        'select private.staff_program_ids() union select private.my_program_ids()'),
    ('workout_exercises',    'workout_id',        'staff_workout_ids',        'select private.visible_workout_ids()'),
    ('exercise_sets',        'exercise_id',       'staff_exercise_ids',       'select private.visible_exercise_ids()'),
    ('client_exercise_sets', 'client_program_id', 'staff_client_program_ids', 'select private.staff_client_program_ids() union select private.my_client_program_ids()')
  ) v(tbl, col, editors, readers) loop
    execute format('drop policy "Allow all for authenticated" on public.%I', r.tbl);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_super_admin()) or %I in (%s))',
      r.tbl||'_select', r.tbl, r.col, r.readers);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_super_admin()) or %I in (select private.%I()))',
      r.tbl||'_insert', r.tbl, r.col, r.editors);
    execute format('create policy %I on public.%I for update to authenticated using ((select public.is_super_admin()) or %I in (select private.%I()))',
      r.tbl||'_update', r.tbl, r.col, r.editors);
    execute format('create policy %I on public.%I for delete to authenticated using ((select public.is_super_admin()) or %I in (select private.%I()))',
      r.tbl||'_delete', r.tbl, r.col, r.editors);
  end loop;
end $do$;

-- 4. Who has which program ----------------------------------------------------
--
-- A coach can only hand out their own company's programs. Without that, another
-- company could give itself one of these and read it.

drop policy "Allow all for authenticated" on public.client_programs;
drop policy "Users can view own programs" on public.client_programs;
create policy client_programs_select on public.client_programs for select to authenticated using (
  client_id = (select auth.uid())
  or (select public.is_super_admin())
  or client_id in (select private.org_member_ids())
);
create policy client_programs_insert on public.client_programs for insert to authenticated with check (
  (select public.is_super_admin())
  or (client_id in (select private.org_member_ids()) and program_id in (select private.staff_program_ids()))
);
create policy client_programs_update on public.client_programs for update to authenticated using (
  (select public.is_super_admin()) or client_id in (select private.org_member_ids())
) with check (
  (select public.is_super_admin())
  or (client_id in (select private.org_member_ids()) and program_id in (select private.staff_program_ids()))
);
create policy client_programs_delete on public.client_programs for delete to authenticated using (
  (select public.is_super_admin()) or client_id in (select private.org_member_ids())
);

-- 5. Nutrition ----------------------------------------------------------------

drop policy "Allow all for authenticated" on public.client_nutrition;
drop policy "Clients can manage own nutrition" on public.client_nutrition;
create policy client_nutrition_own_or_staff on public.client_nutrition for all to authenticated using (
  client_id = (select auth.uid())
  or (select public.is_super_admin())
  or client_id in (select private.org_member_ids())
);

drop policy "Allow all for authenticated" on public.nutrition_plans;
drop policy "Admins can view nutrition plans" on public.nutrition_plans;
create policy nutrition_plans_select on public.nutrition_plans for select to authenticated using (
  (select public.is_super_admin())
  or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
  or id in (select private.my_nutrition_plan_ids())
);
create policy nutrition_plans_insert on public.nutrition_plans for insert to authenticated with check (
  (select public.is_super_admin()) or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
);
create policy nutrition_plans_update on public.nutrition_plans for update to authenticated using (
  (select public.is_super_admin()) or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
);
create policy nutrition_plans_delete on public.nutrition_plans for delete to authenticated using (
  (select public.is_super_admin()) or (organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
);

-- 6. Smaller ones -------------------------------------------------------------

drop policy notif_auth on public.admin_notifications;
create policy admin_notifications_staff on public.admin_notifications for all to authenticated using (
  (select public.is_super_admin()) or client_id in (select private.org_member_ids())
);

-- Anyone, signed in or not, could write to the activity log. Nothing does.
drop policy "Anyone can insert activity" on public.platform_activity;

-- Injury enquiries were open to a coach at any company. The app reads them
-- through its server, which checks for CMPD's own coaches first.
drop policy "Staff read intake submissions" on public.intake_submissions;
drop policy "Staff update intake submissions" on public.intake_submissions;

-- Any account could replace or delete any company's logo.
drop policy "Authenticated users can upload logos" on storage.objects;
drop policy "Authenticated users can update logos" on storage.objects;
drop policy "Authenticated users can delete logos" on storage.objects;
create policy "Staff upload own company logo" on storage.objects for insert to authenticated with check (
  bucket_id = 'logos' and ((select public.is_super_admin())
    or ((select public.is_org_staff()) and (storage.foldername(name))[1] = (select public.get_user_org_id())::text))
);
create policy "Staff update own company logo" on storage.objects for update to authenticated using (
  bucket_id = 'logos' and ((select public.is_super_admin())
    or ((select public.is_org_staff()) and (storage.foldername(name))[1] = (select public.get_user_org_id())::text))
);
create policy "Staff delete own company logo" on storage.objects for delete to authenticated using (
  bucket_id = 'logos' and ((select public.is_super_admin())
    or ((select public.is_org_staff()) and (storage.foldername(name))[1] = (select public.get_user_org_id())::text))
);

-- Starter passwords from the early days, kept in plain text. Nothing reads them.
update public.profiles set temp_password = null where temp_password is not null;

-- 7. Check it, or undo all of it ----------------------------------------------

insert into _after
select p.id, c.tbl, c.n from public.profiles p cross join lateral pg_temp.count_rows(p.id) c;

do $do$
declare bad text;
begin
  -- Coaches and super admins: nothing gained, nothing lost. The one allowance is
  -- rows left behind by an account outside the coach's company or since deleted,
  -- which a coach should not have been seeing.
  select string_agg(format('%s %s: %s -> %s', b.uid, b.tbl, b.n, a.n), '; ') into bad
  from _before b join _after a using (uid, tbl) join public.profiles me on me.id = b.uid
  where a.n <> b.n - case when me.role = 'super_admin' then 0 else case b.tbl
    when 'client_programs' then (select count(*) from public.client_programs c where not exists (
      select 1 from public.profiles o where o.id = c.client_id and o.organization_id = me.organization_id))
    when 'client_nutrition' then (select count(*) from public.client_nutrition c where not exists (
      select 1 from public.profiles o where o.id = c.client_id and o.organization_id = me.organization_id))
    when 'client_exercise_sets' then (select count(*) from public.client_exercise_sets s
      join public.client_programs c on c.id = s.client_program_id where not exists (
      select 1 from public.profiles o where o.id = c.client_id and o.organization_id = me.organization_id))
    else 0 end end;
  if bad is not null then raise exception 'staff view changed: %', bad; end if;

  -- Clients: exactly their own.
  select string_agg(format('%s %s: sees %s, should be %s', x.uid, x.tbl, a.n, x.want), '; ') into bad
  from (
    select p.id as uid, t.tbl, case t.tbl
      when 'profiles' then (select count(*) from public.profiles o where o.id = p.id
        or (o.organization_id = p.organization_id and o.role in ('trainer','admin','company_admin')))
      when 'client_programs' then (select count(*) from public.client_programs c where c.client_id = p.id)
      when 'client_nutrition' then (select count(*) from public.client_nutrition c where c.client_id = p.id)
      when 'client_exercise_sets' then (select count(*) from public.client_exercise_sets s
        join public.client_programs c on c.id = s.client_program_id where c.client_id = p.id)
      when 'nutrition_plans' then (select count(distinct plan_id) from public.client_nutrition c where c.client_id = p.id)
      when 'admin_notifications' then 0
      when 'programs' then (select count(*) from public.programs g where g.id in (
        select c.program_id from public.client_programs c where c.client_id = p.id
        union select w.program_id from public.workout_logs l join public.program_workouts w on w.id = l.workout_id where l.client_id = p.id))
      when 'program_workouts' then (select count(*) from public.program_workouts g where g.program_id in (
        select c.program_id from public.client_programs c where c.client_id = p.id
        union select w.program_id from public.workout_logs l join public.program_workouts w on w.id = l.workout_id where l.client_id = p.id))
      end as want
    from public.profiles p
    cross join (values ('profiles'),('client_programs'),('client_nutrition'),('client_exercise_sets'),
      ('nutrition_plans'),('admin_notifications'),('programs'),('program_workouts')) t(tbl)
    where p.role = 'client'
  ) x join _after a on a.uid = x.uid and a.tbl = x.tbl
  where a.n is distinct from x.want;
  if bad is not null then raise exception 'a client sees the wrong rows: %', bad; end if;

  -- A login nobody knows: nothing.
  select string_agg(c.tbl || ' ' || c.n, '; ') into bad from pg_temp.count_rows(gen_random_uuid()) c where c.n > 0;
  if bad is not null then raise exception 'an unknown login sees: %', bad; end if;
end $do$;

notify pgrst, 'reload schema';
commit;
