create table if not exists public.owner_panel_auth (
  id smallint primary key check (id = 1),
  password_hash text not null
);

alter table public.owner_panel_auth enable row level security;
revoke all on table public.owner_panel_auth from anon, authenticated;
insert into public.owner_panel_auth (id, password_hash)
values (1, '594cd78daf32565f1f17d3aaa6455f0a19a110496e8050655b4b23c4931bc23f')
on conflict (id) do update set password_hash = excluded.password_hash;
