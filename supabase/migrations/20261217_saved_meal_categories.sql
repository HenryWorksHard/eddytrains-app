-- My meals categories (Louis, 17 Dec 2026): every saved meal sits under
-- Breakfast, Lunch, Dinner or Snacks, shown as tabs in Nutrition.
--
-- APPLIED (checked against the live database 25 Dec 2026).
--
-- Had to run BEFORE the code that reads saved_meals.category is deployed: the
-- Nutrition screen selects the column, and fails to load without it.
-- Safe to run more than once.
--
-- The column stays nullable, so an old build saving a meal in the minutes
-- between this and the deploy still works; the app shows a meal with no
-- category under Snacks until it's moved.

alter table public.saved_meals
  add column if not exists category text
  check (category in ('breakfast', 'lunch', 'dinner', 'snack'));

-- Sort the meals people saved before categories existed, once: the band each
-- one is most often logged in, on the person's own clock (profiles.timezone,
-- Adelaide when it's missing or not a real zone). Ties go to the band of the
-- latest log. Same bands as categoryAt() in src/app/lib/meal-items.ts:
-- breakfast 04:00 to 10:30, lunch to 14:30, dinner 17:00 to 21:00, the rest snacks.
with zones as (
  select p.id as client_id, coalesce(tz.name, 'Australia/Adelaide') as zone
  from public.profiles p
  left join pg_timezone_names tz on tz.name = p.timezone
),
banded as (
  select
    l.saved_meal_id as id,
    l.created_at,
    case
      when (l.created_at at time zone z.zone)::time >= '04:00' and (l.created_at at time zone z.zone)::time < '10:30' then 'breakfast'
      when (l.created_at at time zone z.zone)::time >= '10:30' and (l.created_at at time zone z.zone)::time < '14:30' then 'lunch'
      when (l.created_at at time zone z.zone)::time >= '17:00' and (l.created_at at time zone z.zone)::time < '21:00' then 'dinner'
      else 'snack'
    end as band
  from public.meal_logs l
  join zones z on z.client_id = l.client_id
  where l.saved_meal_id is not null
),
ranked as (
  select id, band, row_number() over (partition by id order by count(*) desc, max(created_at) desc) as rn
  from banded
  group by id, band
)
update public.saved_meals s
set category = r.band
from ranked r
where r.id = s.id and r.rn = 1 and s.category is null;

-- Saved meals with no log left to go by: the time they were saved.
with zones as (
  select p.id as client_id, coalesce(tz.name, 'Australia/Adelaide') as zone
  from public.profiles p
  left join pg_timezone_names tz on tz.name = p.timezone
)
update public.saved_meals s
set category = case
    when (s.created_at at time zone z.zone)::time >= '04:00' and (s.created_at at time zone z.zone)::time < '10:30' then 'breakfast'
    when (s.created_at at time zone z.zone)::time >= '10:30' and (s.created_at at time zone z.zone)::time < '14:30' then 'lunch'
    when (s.created_at at time zone z.zone)::time >= '17:00' and (s.created_at at time zone z.zone)::time < '21:00' then 'dinner'
    else 'snack'
  end
from zones z
where z.client_id = s.client_id and s.category is null;

-- Check: how the meals were sorted.
-- select category, count(*) from public.saved_meals group by 1 order by 1;
