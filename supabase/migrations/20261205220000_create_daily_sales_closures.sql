create table if not exists public.daily_sales_closures (
  business_date date primary key,
  orders_count integer not null default 0 check (orders_count >= 0),
  packages_count integer not null default 0 check (packages_count >= 0),
  total_units integer not null default 0 check (total_units >= 0),
  total_centos numeric(12,2) not null default 0 check (total_centos >= 0),
  unidentified_packages integer not null default 0 check (unidentified_packages >= 0),
  flavor_breakdown jsonb not null default '{}'::jsonb,
  closed_at timestamptz not null default now()
);

alter table public.daily_sales_closures enable row level security;
revoke all on table public.daily_sales_closures from anon, authenticated;
grant select, insert on table public.daily_sales_closures to service_role;
