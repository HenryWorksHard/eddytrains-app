-- Past days keep their own target (Louis, 16 Dec 2026): every meal logged
-- stores the daily target it was logged against, so the nutrition calendar
-- judges a past day by the plan it had then, not by today's plan.
--
-- APPLIED (checked against the live database 25 Dec 2026).
--
-- Had to run BEFORE the code that writes meal_logs.target_* is deployed: logging
-- a meal fails without these columns. Safe to run more than once, and safe for
-- the code that's live now (the columns are nullable and it never names them).
--
-- Meals logged before this have no stored target; the calendar judges those
-- days against the current target, as it did before.

alter table public.meal_logs
  add column if not exists target_calories integer check (target_calories >= 0),
  add column if not exists target_protein numeric(6,1) check (target_protein >= 0),
  add column if not exists target_carbs numeric(6,1) check (target_carbs >= 0),
  add column if not exists target_fats numeric(6,1) check (target_fats >= 0);

-- Check:
-- select column_name, data_type from information_schema.columns
-- where table_schema = 'public' and table_name = 'meal_logs' and column_name like 'target_%';
