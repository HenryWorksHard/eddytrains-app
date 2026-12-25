-- Free guides, contacts and email lists. The ONE file to run for all of it.
--
-- Safe to run twice: everything is created only if it is not there yet, and it
-- all goes in together or not at all. It adds four new tables and one settings
-- row, and changes nothing that already exists.
--
--   guide_leads                 who asked for a free guide, and their follow-ups
--   email_preferences           who has turned off tips, offers or app news
--   email_campaigns             emails written on Contacts, drafts and sent
--   email_campaign_recipients   who each of those went to, so nobody gets one twice
--
-- RLS on with NO policies on all four: signed-in clients and coaches cannot see
-- a single row. Only the app's own server can, and the pages that show them
-- check for the super admin first.

begin;

-- 1. Free guide sign-ups ----------------------------------------------------
--
-- Someone asks for a free starter guide on cmpdcollective.com/guides (usually
-- from an Instagram DM link). The landing site posts the sign-up to
-- /api/guides/lead, which stores a row here and emails the guide. A daily cron
-- (/api/cron/guide-emails) then sends four follow-up emails over ten days and
-- stops early when they buy, unsubscribe, or ask for a different guide.

create table if not exists public.guide_leads (
  id uuid primary key default gen_random_uuid(),
  -- Stored lower-case so one person is one address, however they typed it.
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  first_name text not null check (char_length(first_name) between 1 and 60),
  -- A program slug from the landing site's programs.ts. A new program needs a
  -- new guide anyway, so it gets added here at the same time.
  guide text not null check (guide in ('shoulder', 'lower-back', 'knee', 'hip', 'neck', 'return')),
  -- Where the link came from, e.g. "ig" from the Instagram DM (?src=ig).
  source text check (char_length(source) <= 40),
  created_at timestamptz not null default now(),

  -- The sequence: 5 emails. emails_sent counts the ones that went out (5 is
  -- done), and next_email_at is when the next one is due.
  emails_sent smallint not null default 0 check (emails_sent between 0 and 5),
  next_email_at timestamptz not null default now(),
  -- Set when the sequence ends early:
  --   bought        bought a program after asking for the guide
  --   client        already training with CMPD, so no sales emails
  --   unsubscribed  clicked unsubscribe (stops every row for that email)
  --   newer_guide   asked for another guide, which starts its own emails
  --   expired       the follow-ups were switched off past the point they made sense
  stopped_at timestamptz,
  stop_reason text check (stop_reason in ('bought', 'client', 'unsubscribed', 'newer_guide', 'expired')),

  -- In every email's unsubscribe link. Random, so a link only ever works for
  -- the person it was sent to.
  unsubscribe_token uuid not null default gen_random_uuid() unique
);

-- The cron's query: rows still in the sequence whose next email is due.
create index if not exists guide_leads_due on public.guide_leads (next_email_at) where stopped_at is null and emails_sent < 5;
create index if not exists guide_leads_email on public.guide_leads (email);

alter table public.guide_leads enable row level security;

-- The off switch for the follow-ups, on /platform/emails. The guide email
-- itself always sends: the person asked for it.
insert into public.email_template_settings (name, enabled, description)
values ('guide_followups', true, 'Free guide follow-up emails (days 2 to 10 after someone asks for a guide). The guide email itself always sends.')
on conflict (name) do nothing;

-- 2. What each person has agreed to get --------------------------------------
--
-- One row per address, made the first time we email them or they change
-- something. No row means everything they are eligible for is on. Password,
-- account and program emails never look at this table: they always send.

create table if not exists public.email_preferences (
  email text primary key check (email = lower(email) and char_length(email) between 3 and 254),
  tips boolean not null default true,
  offers boolean not null default true,
  news boolean not null default true,
  -- In the unsubscribe link of every email, so a link only works for the
  -- person it was sent to.
  token uuid not null default gen_random_uuid() unique,
  -- Who last changed it. What a person turned off themselves, the admin page
  -- cannot turn back on.
  changed_by text check (changed_by in ('person', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.email_preferences enable row level security;

-- 3. Emails written on Contacts ----------------------------------------------

create table if not exists public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (topic in ('tips', 'offers', 'news')),
  -- The group it goes to: everyone, clients, past, buyers, guides, guide:knee ...
  audience text not null check (char_length(audience) between 1 and 40),
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 20000),
  button_label text check (char_length(button_label) <= 60),
  button_url text check (button_url ~ '^https://' and char_length(button_url) <= 500),
  status text not null default 'draft' check (status in ('draft', 'sending', 'sent')),
  -- A fingerprint of the exact words last sent as a test. It can only go to a
  -- group while the words still match.
  tested_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists email_campaigns_recent on public.email_campaigns (created_at desc);

alter table public.email_campaigns enable row level security;

create table if not exists public.email_campaign_recipients (
  campaign_id uuid not null references public.email_campaigns (id) on delete cascade,
  email text not null check (email = lower(email)),
  first_name text,
  --   queued    waiting to go
  --   sending   handed to Resend, no answer yet (never retried by itself)
  --   sent      accepted by Resend
  --   failed    refused, safe to try again
  --   skipped   opted out between pressing Send and their turn
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  resend_id text,
  error text,
  updated_at timestamptz not null default now(),
  -- One row per person per email: nobody can be sent the same one twice.
  primary key (campaign_id, email)
);

create index if not exists email_campaign_recipients_status on public.email_campaign_recipients (campaign_id, status);

alter table public.email_campaign_recipients enable row level security;

-- 4. Only the app's server touches these --------------------------------------

revoke all on public.guide_leads, public.email_preferences, public.email_campaigns, public.email_campaign_recipients from anon, authenticated;
grant select, insert, update, delete on public.guide_leads, public.email_preferences, public.email_campaigns, public.email_campaign_recipients to service_role;

commit;

-- Tell the API about the new tables straight away.
notify pgrst, 'reload schema';
