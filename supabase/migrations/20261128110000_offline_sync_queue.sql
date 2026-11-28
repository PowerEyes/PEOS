-- The Offline Sync screen used to claim "All data is synced" from a hardcoded
-- paragraph. Give it a real, org-scoped queue to read so its state always
-- comes from the database. Offline clients record a row here when they accept
-- a transaction while disconnected; the screen shows anything not yet synced.

create table if not exists public.offline_transactions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  entity      text not null,
  entity_id   uuid,
  payload     jsonb not null default '{}'::jsonb,
  status      text not null default 'pending' check (status in ('pending', 'syncing', 'synced', 'failed')),
  attempts    integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  synced_at   timestamptz
);

create index if not exists offline_transactions_pending_idx
  on public.offline_transactions (org_id, status, created_at);

alter table public.offline_transactions enable row level security;

drop policy if exists offline_transactions_org_rw on public.offline_transactions;
create policy offline_transactions_org_rw on public.offline_transactions
  for all to authenticated
  using (org_id = public.current_org())
  with check (org_id = public.current_org());

grant select, insert, update on public.offline_transactions to authenticated;
