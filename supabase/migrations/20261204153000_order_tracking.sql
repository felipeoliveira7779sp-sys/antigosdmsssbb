-- Bella Salgadinhos: acompanhamento público seguro dos pedidos
-- Token aleatório de 256 bits: somente o hash SHA-256 é armazenado no banco.

alter table public.orders
  add column if not exists tracking_token_hash text,
  add column if not exists ready_at timestamptz,
  add column if not exists dispatched_at timestamptz,
  add column if not exists completed_at timestamptz;

create unique index if not exists orders_tracking_token_hash_uidx
  on public.orders (tracking_token_hash)
  where tracking_token_hash is not null;

comment on column public.orders.tracking_token_hash is
  'SHA-256 do token aleatório de acompanhamento; o token original é entregue uma única vez ao cliente.';
comment on column public.orders.ready_at is
  'Data e hora em que a cozinha confirmou que a preparação terminou.';
comment on column public.orders.dispatched_at is
  'Data e hora em que a equipe confirmou a saída para entrega.';
comment on column public.orders.completed_at is
  'Data e hora em que a equipe confirmou a entrega ou retirada.';
