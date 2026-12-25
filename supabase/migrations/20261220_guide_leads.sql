-- Free guide sign-ups, 2026-12-20.
--
-- Someone asks for a free starter guide on cmpdcollective.com/guides (usually
-- from an Instagram DM link). The landing site posts the sign-up to
-- /api/guides/lead, which stores a row here and emails the guide. A daily cron
-- (/api/cron/guide-emails) then sends four follow-up emails over ten days and
-- stops early when they buy, unsubscribe, or ask for a different guide.
--
-- RLS on with NO policies: the anon and authenticated roles cannot see a
-- single row. Only the route handlers above touch it, with the service role.

create table public.guide_leads (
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
create index guide_leads_due on public.guide_leads (next_email_at) where stopped_at is null and emails_sent < 5;
create index guide_leads_email on public.guide_leads (email);

alter table public.guide_leads enable row level security;

-- The off switch for the follow-ups, on /platform/emails. The guide email
-- itself always sends: the person asked for it.
insert into public.email_template_settings (name, enabled, description)
values ('guide_followups', true, 'Free guide follow-up emails (days 2 to 10 after someone asks for a guide). The guide email itself always sends.')
on conflict (name) do nothing;
