-- 20270301000600: offline/PWA/push foundation (PRD §13.2).
-- No migration is applied by this change; this file is the reviewed SQL for
-- deployment. No push credentials, device certification results, or seeded
-- transaction rows are created here.

-- ── Push subscriptions (OFF-002) ───────────────────────────────────────────
create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null default public.current_org() references public.organizations(id),
  user_id      uuid references auth.users(id) on delete cascade,
  customer_id  uuid references public.customers(id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth         text not null,
  device_label text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  invalidated_at timestamptz,
  constraint push_subscriptions_owner_present check (user_id is not null or customer_id is not null),
  constraint push_subscriptions_key_lengths check (char_length(p256dh) between 1 and 512 and char_length(auth) between 1 and 512)
);

create index if not exists push_subscriptions_org_active_idx
  on public.push_subscriptions (org_id, last_seen_at desc)
  where invalidated_at is null;

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_org_select on public.push_subscriptions;
create policy push_subscriptions_org_select on public.push_subscriptions
  for select to authenticated
  using (
    org_id = public.current_org()
    and (user_id is null or user_id = auth.uid())
  );

drop policy if exists push_subscriptions_org_insert on public.push_subscriptions;
create policy push_subscriptions_org_insert on public.push_subscriptions
  for insert to authenticated
  with check (
    org_id = public.current_org()
    and (user_id is null or user_id = auth.uid())
    and (
      customer_id is null
      or exists (
        select 1 from public.customers c
         where c.id = customer_id and c.org_id = public.current_org()
      )
    )
  );

drop policy if exists push_subscriptions_org_update on public.push_subscriptions;
create policy push_subscriptions_org_update on public.push_subscriptions
  for update to authenticated
  using (
    org_id = public.current_org()
    and (user_id is null or user_id = auth.uid())
  )
  with check (
    org_id = public.current_org()
    and (user_id is null or user_id = auth.uid())
  );

drop policy if exists push_subscriptions_org_delete on public.push_subscriptions;
create policy push_subscriptions_org_delete on public.push_subscriptions
  for delete to authenticated
  using (
    org_id = public.current_org()
    and (user_id is null or user_id = auth.uid())
  );

revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Called by a delivery worker (service role) or by the owning browser session
-- when a push endpoint reports Gone/410. Never reveals the subscription keys.
create or replace function public.invalidate_push_subscription(p_endpoint text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare v_rows integer;
begin
  update public.push_subscriptions
     set invalidated_at = now()
   where endpoint = p_endpoint
     and org_id = public.current_org()
     and (user_id is null or user_id = auth.uid())
     and invalidated_at is null;
  get diagnostics v_rows := row_count;
  return v_rows > 0;
end $$;
revoke all on function public.invalidate_push_subscription(text) from public, anon;
grant execute on function public.invalidate_push_subscription(text) to authenticated, service_role;

comment on table public.push_subscriptions is
  'Web Push endpoints per tenant. Keys are transport material, not secrets to display; anon clients cannot write here.';

-- ── Offline transaction queue (OFF-004/OFF-005) ────────────────────────────
alter table public.offline_transactions
  add column if not exists offline_id uuid,
  add column if not exists conflict_reason text,
  add column if not exists server_id uuid,
  add column if not exists resolved_at timestamptz,
  add column if not exists resolved_by uuid references auth.users(id) on delete set null,
  add column if not exists resolution_note text;

-- Existing rows predate client-generated IDs. Give each one a distinct ID so
-- the uniqueness constraint can be installed without inventing a business key.
update public.offline_transactions
   set offline_id = gen_random_uuid()
 where offline_id is null;
alter table public.offline_transactions alter column offline_id set not null;

drop index if exists offline_transactions_org_offline_id_key;
create unique index offline_transactions_org_offline_id_key
  on public.offline_transactions (org_id, offline_id);

-- The original inline constraint allowed 'syncing' and 'failed'. Fold those
-- unfinished states into the four reviewed states; old failures become an
-- explicit conflict so they surface in the reconciliation queue.
do $$
declare c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.offline_transactions'::regclass
       and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.offline_transactions drop constraint %I', c.conname);
  end loop;
end $$;

update public.offline_transactions
   set status = case when status = 'syncing' then 'pending' else 'conflict' end,
       conflict_reason = coalesce(
         conflict_reason,
         'Legacy sync failure; revalidate stock, price and tenant before replay.'
       )
 where status in ('syncing', 'failed');

alter table public.offline_transactions alter column status set default 'pending';
alter table public.offline_transactions
  add constraint offline_transactions_status_check
  check (status in ('pending', 'synced', 'conflict', 'rejected'));

create index if not exists offline_transactions_conflict_idx
  on public.offline_transactions (org_id, status, resolved_at, created_at desc)
  where status in ('conflict', 'rejected');

-- Keep the tenant policy, but split it so column grants can withhold the
-- resolution audit columns: only resolve_offline_sync_conflict() writes them.
drop policy if exists offline_transactions_org_rw on public.offline_transactions;
drop policy if exists offline_transactions_org_select on public.offline_transactions;
drop policy if exists offline_transactions_org_insert on public.offline_transactions;
drop policy if exists offline_transactions_org_update on public.offline_transactions;

create policy offline_transactions_org_select on public.offline_transactions
  for select to authenticated using (org_id = public.current_org());
create policy offline_transactions_org_insert on public.offline_transactions
  for insert to authenticated with check (org_id = public.current_org());
create policy offline_transactions_org_update on public.offline_transactions
  for update to authenticated
  using (org_id = public.current_org())
  with check (org_id = public.current_org());

revoke all on public.offline_transactions from anon, authenticated;
grant select, insert on public.offline_transactions to authenticated;
grant update (status, attempts, last_error, synced_at, conflict_reason, server_id)
  on public.offline_transactions to authenticated;

-- User-facing reconciliation queue. security_invoker keeps the view under the
-- same tenant RLS as the base table instead of reading as the view owner.
create or replace view public.offline_sync_conflicts with (security_invoker = true) as
select
  t.id,
  t.org_id,
  t.offline_id,
  t.entity,
  t.entity_id,
  t.status,
  t.conflict_reason,
  t.server_id,
  t.attempts,
  t.created_at,
  t.synced_at,
  t.resolved_at,
  t.resolved_by,
  t.resolution_note
from public.offline_transactions t
where t.status in ('conflict', 'rejected')
  and t.resolved_at is null;

revoke all on public.offline_sync_conflicts from anon, public;
grant select on public.offline_sync_conflicts to authenticated;

-- "Resolve" records a human decision; it does not mark the row synced, replay
-- a sale, capture a payment, or change stock. Replay/revalidation is a
-- separate, server-side step.
create or replace function public.resolve_offline_sync_conflict(
  p_offline_id uuid,
  p_note text default null
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_rows integer;
begin
  if v_org is null then
    raise exception 'No approved organization for this session.';
  end if;

  update public.offline_transactions t
     set resolved_at = now(),
         resolved_by = auth.uid(),
         resolution_note = nullif(left(p_note, 500), '')
   where t.org_id = v_org
     and t.offline_id = p_offline_id
     and t.status in ('conflict', 'rejected')
     and t.resolved_at is null;
  get diagnostics v_rows := row_count;
  return v_rows = 1;
end $$;
revoke all on function public.resolve_offline_sync_conflict(uuid, text) from public, anon;
grant execute on function public.resolve_offline_sync_conflict(uuid, text) to authenticated;

comment on column public.offline_transactions.offline_id is
  'Client-generated UUID; unique per tenant so replay from several devices cannot duplicate a transaction.';
comment on view public.offline_sync_conflicts is
  'Open conflict/rejected rows awaiting human reconciliation. Resolved rows leave this view.';
comment on function public.resolve_offline_sync_conflict(uuid, text) is
  'Records who reviewed a conflict. It does not replay, sync, or confirm an offline sale.';

-- ── Device certification records (DOC-16) ──────────────────────────────────
-- Evidence ledger only. No row here is a certification decision, and no
-- hardware/printer/browser result is seeded or inferred.
create table if not exists public.device_certification_records (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null default public.current_org() references public.organizations(id),
  device_model   text not null,
  os             text not null,
  browser        text not null,
  printer_model  text,
  scanner_model  text,
  paper_size     text,
  status         text not null default 'pending'
                 check (status in ('pending', 'in_progress', 'tested', 'failed')),
  tested_by      uuid references auth.users(id) on delete set null,
  evidence_url   text,
  tested_at      timestamptz,
  created_at     timestamptz not null default now(),
  constraint device_certification_evidence_length check (char_length(coalesce(evidence_url, '')) <= 2048)
);

create index if not exists device_certification_records_org_idx
  on public.device_certification_records (org_id, tested_at desc nulls last, created_at desc);

alter table public.device_certification_records enable row level security;

drop policy if exists device_certification_records_read on public.device_certification_records;
create policy device_certification_records_read on public.device_certification_records
  for select to authenticated using (org_id = public.current_org());

drop policy if exists device_certification_records_write on public.device_certification_records;
create policy device_certification_records_write on public.device_certification_records
  for all to authenticated
  using (org_id = public.current_org() and public.is_admin())
  with check (org_id = public.current_org() and public.is_admin());

revoke all on public.device_certification_records from anon, authenticated;
grant select, insert, update, delete on public.device_certification_records to authenticated;

comment on table public.device_certification_records is
  'Test evidence for browser/printer/scanner combinations. Status is a test result, never a certification grant; certification requires separate human acceptance.';
comment on column public.device_certification_records.evidence_url is
  'Private, time-limited evidence link. Do not store public permanent URLs for documents or test captures.';
