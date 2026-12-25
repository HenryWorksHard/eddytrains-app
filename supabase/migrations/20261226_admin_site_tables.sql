-- The admin website (admin.cmpdcollective.com) used to have its own Supabase
-- project. Its tables and images live here now, so there is one database and
-- one login. Nothing in the app reads these tables.
--
-- Every app user has a login in this database, so "signed in" is not enough:
-- only the super admin can see or change anything below.

create table public.content_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  caption text,
  post_type text not null check (post_type in ('reel', 'carousel', 'single', 'story')),
  scheduled_date date not null,
  scheduled_time time not null,
  status text default 'planned' check (status in ('planned', 'created', 'posted')),
  media_urls text[],
  hashtags text[],
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  hook text,
  script_beats jsonb,
  edit_notes text,
  category text check (category in ('growth', 'authentic', 'viral-adapted', 'lifestyle', 'value')),
  analytics_screenshot_url text,
  views integer,
  likes integer,
  comments integer,
  saves integer,
  reach integer,
  reel_subtype text check (reel_subtype in ('talking-head', 'text-over-footage', 'workout-demo', 'day-in-life', 'storytime')),
  awareness_level integer check (awareness_level between 1 and 5),
  mass_desire text check (mass_desire in ('instinct', 'problem', 'force-of-change')),
  breakthrough_technique text[],
  hook_levers text[],
  analytics_screenshot_urls text[] default '{}'
);
create index content_posts_scheduled_idx on public.content_posts (scheduled_date, scheduled_time);

create table public.content_ideas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  category text check (category in ('growth', 'authentic', 'viral-adapted', 'lifestyle', 'value')),
  hook text,
  notes text,
  screenshot_url text,
  source_url text,
  status text default 'pending' check (status in ('pending', 'used', 'archived')),
  used_in_post_id uuid references public.content_posts(id) on delete set null,
  post_type text check (post_type in ('reel', 'carousel', 'single', 'story')),
  awareness_level integer check (awareness_level between 1 and 5),
  breakthrough_technique text[],
  screenshot_urls text[] default '{}',
  extracted_summary text,
  intent text default 'both' check (intent in ('mechanism', 'topic', 'both')),
  source text default 'external' check (source in ('external', 'self'))
);
create index content_ideas_status_created_idx on public.content_ideas (status, created_at desc);
create index content_ideas_used_in_post_idx on public.content_ideas (used_in_post_id);

create table public.ig_analytics (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,
  followers integer not null,
  following integer default 0,
  reach integer,
  impressions integer,
  profile_views integer,
  website_clicks integer,
  engagement_rate numeric(5,2),
  extended_data jsonb,
  created_at timestamptz default now()
);

create table public.ig_posts (
  id uuid primary key default gen_random_uuid(),
  ig_post_id text unique,
  post_type text,
  caption text,
  posted_at timestamptz,
  likes integer default 0,
  comments integer default 0,
  shares integer default 0,
  saves integer default 0,
  reach integer default 0,
  impressions integer default 0,
  created_at timestamptz default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  source text check (source in ('instagram', 'website', 'referral', 'other')),
  status text default 'new' check (status in ('new', 'contacted', 'qualified', 'converted', 'lost')),
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table public.niche_accounts (
  id uuid primary key default gen_random_uuid(),
  handle text not null unique,
  name text,
  profile_url text,
  niche_tag text,
  why_we_follow text,
  follower_count integer,
  status text default 'active' check (status in ('active', 'dropped')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index niche_accounts_status_idx on public.niche_accounts (status, created_at desc);

create table public.app_updates (
  id uuid primary key default gen_random_uuid(),
  target text not null check (target in ('user', 'trainer')),
  note text not null,
  priority text default 'medium' check (priority in ('low', 'medium', 'high')),
  status text default 'open' check (status in ('open', 'done', 'archived')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index app_updates_status_idx on public.app_updates (status, created_at desc);
create index app_updates_target_idx on public.app_updates (target);

-- Same lock on all seven: signed out gets nothing, signed in gets through only
-- as the super admin.
do $$
declare t text;
begin
  foreach t in array array['content_posts','content_ideas','ig_analytics','ig_posts','leads','niche_accounts','app_updates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "Super admin only" on public.%I for all to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()))', t);
    execute format('comment on table public.%I is %L', t, 'Admin website only (admin.cmpdcollective.com). Super admin access.');
  end loop;
end $$;

-- Screenshots. Private: the site shows them through short-lived links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-media', 'content-media', false, 20971520,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'image/heif']);

create policy "Super admin manages content media" on storage.objects
  for all to authenticated
  using (bucket_id = 'content-media' and (select public.is_super_admin()))
  with check (bucket_id = 'content-media' and (select public.is_super_admin()));

notify pgrst, 'reload schema';
