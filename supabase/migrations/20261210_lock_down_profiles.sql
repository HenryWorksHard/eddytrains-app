-- Lock down public.profiles (found in the 1.1 audit, 10 Dec 2026).
--
-- THE HOLE. profiles_update allowed any signed-in user to update their own
-- row with no WITH CHECK, and `authenticated` holds UPDATE on every column,
-- so a client could run, from a browser console with the public anon key:
--     supabase.from('profiles').update({ role: 'super_admin' }).eq('id', myId)
-- and is_super_admin() (which reads profiles.role) then opens every org's
-- clients, photos and logs. The same route sets can_access_*, access_paused,
-- organization_id, trainer_id or is_super_admin. On top of that, any member
-- of an organisation could update or delete ANY profile in it (a client
-- could delete their trainer's profile), and insert a profile into it.
--
-- Known, accepted: a user can still set their own password_changed, because
-- update-password sets it from the browser. That only lets someone skip a
-- forced password change on their own account.
--
-- WHAT THE APP ACTUALLY NEEDS from a user's own session (checked in code):
--   browser:  profile_picture_url (Profile), goals / presenting_condition /
--             medical_history (Profile, and a trainer on users/[id]),
--             password_changed (update-password)
--   server, user session:  timezone (api/me/timezone)
-- Every other profile write (role, org, trainer, access flags, pausing,
-- invites, signup, deletion, consent) goes through the service role, which
-- bypasses RLS and is let through by the trigger below. So nothing the app
-- does is blocked.
--
-- THE FIX
--   1. A trigger: a user session may only change the columns above; any
--      other column must stay as it was. Service role and super admins pass.
--   2. UPDATE: own row, or a CLIENT in your org if you are trainer-side
--      staff (not other staff: a trainer can't touch an admin's row), or
--      super admin. WITH CHECK mirrors USING.
--   3. INSERT and DELETE: super admin only (the app does both with the
--      service role).
--
-- Reversible: the original policies are at the bottom, commented out.

begin;

-- Trainer-side staff of the caller's own organisation.
create or replace function public.is_org_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('trainer', 'admin', 'company_admin')
  )
$$;
revoke all on function public.is_org_staff() from public;
grant execute on function public.is_org_staff() to authenticated, service_role;

-- 1. Column guard. SECURITY INVOKER on purpose: current_user is then the
--    role running the statement ('authenticated' for a user session,
--    'service_role' for the server).
create or replace function public.profiles_protect_columns()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  editable constant text[] := array[
    'profile_picture_url', 'goals', 'presenting_condition', 'medical_history',
    'password_changed', 'timezone', 'updated_at'
  ];
begin
  if current_user <> 'authenticated' or public.is_super_admin() then
    return new;
  end if;
  if (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception 'That profile field can only be changed by the server'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_columns on public.profiles;
create trigger profiles_protect_columns
  before update on public.profiles
  for each row execute function public.profiles_protect_columns();

-- 2. Who may update which rows.
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update
  using (
    (select public.is_super_admin())
    or id = (select auth.uid())
    or (role = 'client' and organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
  )
  with check (
    (select public.is_super_admin())
    or id = (select auth.uid())
    or (role = 'client' and organization_id = (select public.get_user_org_id()) and (select public.is_org_staff()))
  );

-- 3. Inserts and deletes: the server does these with the service role.
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles
  for insert
  with check ((select public.is_super_admin()));

drop policy if exists profiles_delete on public.profiles;
create policy profiles_delete on public.profiles
  for delete
  using ((select public.is_super_admin()));

commit;

-- ---------------------------------------------------------------------------
-- Rollback (the policies as they were on 10 Dec 2026):
--
-- begin;
-- drop trigger if exists profiles_protect_columns on public.profiles;
-- drop function if exists public.profiles_protect_columns();
-- drop policy if exists profiles_update on public.profiles;
-- create policy profiles_update on public.profiles for update
--   using ((select is_super_admin()) or organization_id = (select get_user_org_id()) or id = (select auth.uid()));
-- drop policy if exists profiles_insert on public.profiles;
-- create policy profiles_insert on public.profiles for insert
--   with check ((select is_super_admin()) or organization_id = (select get_user_org_id()));
-- drop policy if exists profiles_delete on public.profiles;
-- create policy profiles_delete on public.profiles for delete
--   using ((select is_super_admin()) or organization_id = (select get_user_org_id()));
-- commit;
