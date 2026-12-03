-- P0 money safety: (1) provider webhook replay ledger, (2) double-entry journals with period lock.

-- ── 1. Webhook replay ledger ────────────────────────────────────────────────────
create table if not exists public.payment_webhook_events (
  id          uuid primary key default gen_random_uuid(),
  provider    text not null,
  event_id    text not null,
  event_type  text,
  org_id      uuid references organizations(id),
  payload_sha text,
  status      text not null default 'received' check (status in ('received','processed','ignored','failed')),
  error       text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)
);
alter table public.payment_webhook_events enable row level security;  -- no policies: service role only
revoke all on public.payment_webhook_events from anon, authenticated;

-- true = first time we see this event (caller should process); false = replay (caller must no-op)
create or replace function public.record_webhook_event(p_provider text, p_event_id text, p_type text default null, p_sha text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if coalesce(p_provider,'') = '' or coalesce(p_event_id,'') = '' then raise exception 'provider and event id are required'; end if;
  insert into payment_webhook_events (provider, event_id, event_type, payload_sha) values (p_provider, p_event_id, p_type, p_sha)
    on conflict (provider, event_id) do update set status = 'received', error = null, received_at = now()
    where payment_webhook_events.status = 'failed';  -- a failed attempt may be retried; a processed one never
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.finish_webhook_event(p_provider text, p_event_id text, p_status text, p_error text default null)
returns void language sql security definer set search_path = public as $$
  update payment_webhook_events set status = p_status, error = p_error, processed_at = now()
   where provider = p_provider and event_id = p_event_id;
$$;
revoke execute on function public.record_webhook_event(text,text,text,text) from public, anon, authenticated;
revoke execute on function public.finish_webhook_event(text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_webhook_event(text,text,text,text) to service_role;
grant execute on function public.finish_webhook_event(text,text,text,text) to service_role;

-- ── 2. Chart of accounts, journals, periods ─────────────────────────────────────
create table if not exists public.gl_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  code text not null, name text not null,
  type text not null check (type in ('asset','liability','equity','income','expense')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, code)
);
create table if not exists public.accounting_periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  period_start date not null, period_end date not null,
  status text not null default 'open' check (status in ('open','closed')),
  closed_by uuid, closed_at timestamptz,
  check (period_end >= period_start),
  unique (org_id, period_start)
);
create table if not exists public.gl_journals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  journal_no bigint generated always as identity,
  journal_date date not null,
  reference text, memo text,
  source_type text, source_id uuid,
  reverses_id uuid references gl_journals(id),
  posted_by uuid default auth.uid(),
  posted_at timestamptz not null default now()
);
create unique index if not exists gl_journals_source_uq on public.gl_journals (org_id, source_type, source_id) where source_type is not null and source_id is not null and reverses_id is null;
create unique index if not exists gl_journals_one_reversal on public.gl_journals (reverses_id) where reverses_id is not null;
create table if not exists public.gl_journal_lines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  journal_id uuid not null references gl_journals(id),
  account_id uuid not null references gl_accounts(id),
  debit  numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  line_memo text,
  check ((debit = 0) <> (credit = 0))
);
create index if not exists gl_lines_journal_idx on public.gl_journal_lines (journal_id);

-- Append-only: posted journals and lines are never updated or deleted (corrections are reversals).
create or replace function public.gl_immutable() returns trigger language plpgsql as $$
begin raise exception 'Posted journals are immutable — post a reversal instead' using errcode = '42501'; end $$;
drop trigger if exists trg_gl_journals_immutable on public.gl_journals;
create trigger trg_gl_journals_immutable before update or delete on public.gl_journals for each row execute function public.gl_immutable();
drop trigger if exists trg_gl_lines_immutable on public.gl_journal_lines;
create trigger trg_gl_lines_immutable before update or delete on public.gl_journal_lines for each row execute function public.gl_immutable();

do $$ declare t text; begin
  foreach t in array array['gl_accounts','accounting_periods','gl_journals','gl_journal_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_sel', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = public.current_org() and public.has_perm(''finance_view''))', t||'_sel', t);
  end loop;
end $$;
-- writes only through the functions below
revoke insert, update, delete on public.gl_accounts, public.accounting_periods, public.gl_journals, public.gl_journal_lines from anon, authenticated;

create or replace function public.gl_period_open(p_org uuid, p_date date) returns boolean language sql stable as $$
  select not exists (select 1 from accounting_periods where org_id = p_org and status = 'closed' and p_date between period_start and period_end);
$$;

-- p_lines: [{"account":"<code>","debit":100},{"account":"<code>","credit":100}]
create or replace function public.post_journal(p_date date, p_reference text, p_lines jsonb, p_memo text default null,
                                                p_branch uuid default null, p_source_type text default null, p_source_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org(); v_id uuid; l jsonb; v_acc uuid; v_d numeric := 0; v_c numeric := 0; n int := 0;
begin
  if v_org is null then raise exception 'No organisation context'; end if;
  if auth.uid() is not null and not public.is_admin() then raise exception 'Not allowed to post journals' using errcode = '42501'; end if;
  if p_branch is not null and not public.can_access_branch(p_branch) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  if not public.gl_period_open(v_org, p_date) then raise exception 'Accounting period for % is closed', p_date; end if;
  if jsonb_typeof(p_lines) <> 'array' then raise exception 'lines must be an array'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    v_d := v_d + coalesce((l->>'debit')::numeric, 0); v_c := v_c + coalesce((l->>'credit')::numeric, 0); n := n + 1;
  end loop;
  if n < 2 then raise exception 'A journal needs at least two lines'; end if;
  if round(v_d,2) <> round(v_c,2) then raise exception 'Journal does not balance: debit % vs credit %', v_d, v_c; end if;
  insert into gl_journals (org_id, branch_id, journal_date, reference, memo, source_type, source_id)
    values (v_org, p_branch, p_date, p_reference, p_memo, p_source_type, p_source_id) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    select id into v_acc from gl_accounts where org_id = v_org and code = l->>'account' and active;
    if v_acc is null then raise exception 'Unknown or inactive account %', l->>'account'; end if;
    insert into gl_journal_lines (org_id, journal_id, account_id, debit, credit, line_memo)
      values (v_org, v_id, v_acc, coalesce((l->>'debit')::numeric,0), coalesce((l->>'credit')::numeric,0), l->>'memo');
  end loop;
  return v_id;
end $$;

create or replace function public.reverse_journal(p_id uuid, p_reason text, p_date date default current_date)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org(); j gl_journals%rowtype; v_new uuid;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Not allowed to reverse journals' using errcode = '42501'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'A reason is required'; end if;
  select * into j from gl_journals where id = p_id and org_id = v_org;
  if not found then raise exception 'Journal not found'; end if;
  if j.reverses_id is not null then raise exception 'A reversal cannot itself be reversed'; end if;
  if not public.gl_period_open(v_org, p_date) then raise exception 'Accounting period for % is closed', p_date; end if;
  insert into gl_journals (org_id, branch_id, journal_date, reference, memo, reverses_id)
    values (v_org, j.branch_id, p_date, 'REV-' || j.journal_no, p_reason, j.id) returning id into v_new;
  insert into gl_journal_lines (org_id, journal_id, account_id, debit, credit, line_memo)
    select v_org, v_new, account_id, credit, debit, line_memo from gl_journal_lines where journal_id = j.id;
  return v_new;
end $$;

create or replace function public.close_accounting_period(p_start date, p_end date)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org(); v_id uuid;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Not allowed to close periods' using errcode = '42501'; end if;
  insert into accounting_periods (org_id, period_start, period_end, status, closed_by, closed_at)
    values (v_org, p_start, p_end, 'closed', auth.uid(), now())
    on conflict (org_id, period_start) do update set status = 'closed', period_end = excluded.period_end, closed_by = auth.uid(), closed_at = now()
    returning id into v_id;
  return v_id;
end $$;

-- default chart of accounts for a new organisation (idempotent)
create or replace function public.seed_gl_accounts() returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org();
begin
  insert into gl_accounts (org_id, code, name, type) values
    (v_org,'1000','Cash','asset'),(v_org,'1010','Bank / UPI / Card clearing','asset'),(v_org,'1100','Accounts receivable','asset'),
    (v_org,'1200','Inventory','asset'),(v_org,'2000','Accounts payable','liability'),(v_org,'2100','GST output payable','liability'),
    (v_org,'2200','Customer advances','liability'),(v_org,'3000','Owner equity','equity'),(v_org,'4000','Sales income','income'),
    (v_org,'4100','Service income','income'),(v_org,'5000','Cost of goods sold','expense'),(v_org,'5100','Operating expenses','expense')
  on conflict (org_id, code) do nothing;
end $$;

revoke execute on function public.post_journal(date,text,jsonb,text,uuid,text,uuid) from public, anon;
revoke execute on function public.reverse_journal(uuid,text,date) from public, anon;
revoke execute on function public.close_accounting_period(date,date) from public, anon;
revoke execute on function public.seed_gl_accounts() from public, anon;
grant execute on function public.post_journal(date,text,jsonb,text,uuid,text,uuid), public.reverse_journal(uuid,text,date),
  public.close_accounting_period(date,date), public.seed_gl_accounts() to authenticated, service_role;
