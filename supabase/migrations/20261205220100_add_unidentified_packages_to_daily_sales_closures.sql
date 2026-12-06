alter table public.daily_sales_closures add column if not exists unidentified_packages integer not null default 0 check (unidentified_packages >= 0);
