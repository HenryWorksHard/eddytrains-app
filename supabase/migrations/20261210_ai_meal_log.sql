-- AI meal log, 2026-12-10.
--
-- A client photographs a meal, Claude estimates it, the client corrects the
-- numbers and logs it against today's nutrition plan. Only numbers and names
-- are kept: the photo and the free-text note are sent to the model for that
-- one request and never stored.
--
-- Every table here is RLS-on with NO policies, so the anon and authenticated
-- roles cannot see a single row. All access goes through the
-- /api/nutrition/* route handlers, which resolve the caller and filter on
-- client_id with the service role. Account deletion cascades through
-- profiles, so nothing is left behind.

create table public.saved_meals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  calories integer not null check (calories between 0 and 10000),
  protein numeric(6,1) not null default 0 check (protein between 0 and 2000),
  carbs numeric(6,1) not null default 0 check (carbs between 0 and 2000),
  fats numeric(6,1) not null default 0 check (fats between 0 and 2000),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  times_logged integer not null default 0,
  last_logged_at timestamptz,
  created_at timestamptz not null default now()
);
create index saved_meals_client_recent on public.saved_meals (client_id, last_logged_at desc nulls last);

create table public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  -- The client's own calendar day, sent by the device, so "today" follows
  -- the phone's timezone rather than the server's.
  logged_on date not null,
  name text not null check (char_length(name) between 1 and 120),
  calories integer not null check (calories between 0 and 10000),
  protein numeric(6,1) not null default 0 check (protein between 0 and 2000),
  carbs numeric(6,1) not null default 0 check (carbs between 0 and 2000),
  fats numeric(6,1) not null default 0 check (fats between 0 and 2000),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  source text not null default 'ai' check (source in ('ai', 'saved', 'manual')),
  saved_meal_id uuid references public.saved_meals(id) on delete set null,
  created_at timestamptz not null default now()
);
create index meal_logs_client_day on public.meal_logs (client_id, logged_on);

-- One row per photo sent to the model, for the per-day limit and for cost
-- tracking. No image, no note, no result.
create table public.meal_ai_requests (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  ok boolean not null default false,
  input_tokens integer,
  output_tokens integer
);
create index meal_ai_requests_client_recent on public.meal_ai_requests (client_id, created_at desc);

alter table public.saved_meals enable row level security;
alter table public.meal_logs enable row level security;
alter table public.meal_ai_requests enable row level security;

-- When the client agreed to meal photos being sent to Anthropic for analysis
-- (App Store Guideline 5.1.2(i): explicit permission before personal data
-- goes to a third-party AI). Null means not asked yet, or declined.
alter table public.profiles add column if not exists ai_meal_consent_at timestamptz;
