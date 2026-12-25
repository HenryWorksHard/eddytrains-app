-- PENDING - NOT APPLIED. Goes in before the code that reads it.
--
-- Contacts: marks our own addresses as the test list, so an email can be tried
-- on ourselves through the real sending route. Who is on it is data, set in the
-- database and never written here: this repo is public.

alter table public.email_preferences
  add column if not exists test_list boolean not null default false;

notify pgrst, 'reload schema';
