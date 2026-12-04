-- Migração: marco inicial compartilhado da cozinha Bella Salgadinhos
-- Execute uma única vez no SQL Editor do Supabase.

create table if not exists public.kitchen_control_settings (
  id text primary key check (id = 'main'),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.kitchen_control_settings enable row level security;
grant all on public.kitchen_control_settings to service_role;

create or replace function public.get_or_init_kitchen_control_start(p_candidate_start timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_started_at timestamptz;
begin
  insert into public.kitchen_control_settings (id, started_at, updated_at)
  values ('main', coalesce(p_candidate_start, now()), now())
  on conflict (id) do update
    set started_at = least(kitchen_control_settings.started_at, excluded.started_at),
        updated_at = now()
  returning started_at into v_started_at;
  return v_started_at;
end;
$$;

revoke all on function public.get_or_init_kitchen_control_start(timestamptz) from public, anon, authenticated;
grant execute on function public.get_or_init_kitchen_control_start(timestamptz) to service_role;
