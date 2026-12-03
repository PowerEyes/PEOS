-- PowerOS double-entry finance foundation (PRD §9 / FIN-007, FIN-012, FIN-015).
-- Forward-only: staged for review, never applied to a live database by this change.
--
-- A SQL CHECK cannot sum sibling rows, so the balanced-debits/credits rule is
-- enforced by CHECK violations raised from post_journal(), a BEFORE UPDATE
-- guard on journals and deferred constraint triggers on the two tables.

-- ── Permission helpers ────────────────────────────────────────────────────────
create or replace function public.finance_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_perm('finance_view')
$$;
create or replace function public.finance_can_post() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_perm('day_closing')
$$;
-- "Qualified" means an explicitly assigned accountant role or an owner/admin.
-- The database cannot verify a professional credential; that remains a manual
-- reviewer responsibility and is never implied by a pending record.
create or replace function public.finance_can_approve() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.current_role_key() = 'accountant'
$$;

-- ── Ledger master tables ─────────────────────────────────────────────────────
create table if not exists chart_of_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  code text not null,
  name text not null,
  type text not null check (type in ('asset','liability','equity','income','expense')),
  parent_id uuid references chart_of_accounts(id) on delete set null,
  active boolean not null default true,
  branch_id uuid references branches(id),   -- null = available to every branch
  created_at timestamptz not null default now(),
  unique (org_id, code)
);
comment on column chart_of_accounts.branch_id is 'Nullable branch scope; null means the account is organisation-wide.';

create table if not exists accounting_periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  name text not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'open' check (status in ('open','closed','locked')),
  closed_by uuid references profiles(id),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, name),
  check (end_date >= start_date)
);

create table if not exists journals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  code text not null,
  posting_date date not null default current_date,
  period_id uuid references accounting_periods(id),
  source_type text,                         -- manual / sale / expense / purchase / payroll / …
  source_id uuid,
  reference text,
  status text not null default 'draft' check (status in ('draft','posted','reversed')),
  memo text,
  created_by uuid references profiles(id) default auth.uid(),
  posted_by uuid references profiles(id),
  posted_at timestamptz,
  reversal_of uuid references journals(id),
  created_at timestamptz not null default now(),
  unique (org_id, code)
);

create table if not exists journal_lines (
  id uuid primary key default gen_random_uuid(),
  journal_id uuid not null references journals(id) on delete cascade,
  org_id uuid not null default public.current_org() references organizations(id),
  account_id uuid not null references chart_of_accounts(id),
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  branch_id uuid references branches(id),
  tax_code text,
  metadata jsonb not null default '{}'::jsonb,
  constraint journal_lines_single_side check (debit = 0 or credit = 0),
  constraint journal_lines_nonzero check (debit > 0 or credit > 0)
);
create index if not exists journal_lines_journal_idx on journal_lines (journal_id);
create index if not exists journals_org_date_idx on journals (org_id, posting_date desc);
create index if not exists chart_of_accounts_org_idx on chart_of_accounts (org_id, type, code);

create table if not exists tax_code_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  hsn_sac text not null,
  description text not null,
  rate_type text not null check (rate_type in ('CGST','SGST','IGST','UTGST')),
  rate numeric(6,3) not null check (rate >= 0),
  effective_from date not null default current_date,
  effective_to date,
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  status text not null default 'pending_approval' check (status in ('pending_approval','active')),
  unique (org_id, hsn_sac, rate_type, effective_from),
  check (effective_to is null or effective_to >= effective_from)
);
comment on column tax_code_versions.status is
  'Never set to active by a create or import. Only approve_tax_code_version(uuid,text) may activate a version.';

create table if not exists refund_approvals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  sale_id uuid not null references sales(id),
  credit_note_id uuid references credit_notes(id),
  amount numeric(12,2) not null check (amount > 0),
  requested_by uuid references profiles(id) default auth.uid(),
  approved_by uuid references profiles(id),
  approval_limit numeric(12,2) not null default 0 check (approval_limit >= 0),
  reason text not null,
  status text not null default 'requested' check (status in ('requested','approved','rejected')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz
);

-- ── Balance / period validation ──────────────────────────────────────────────
create or replace function public.validate_journal_balance(p_journal_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_lines int; v_debit numeric(14,2); v_credit numeric(14,2);
begin
  select count(*), coalesce(sum(debit),0), coalesce(sum(credit),0)
    into v_lines, v_debit, v_credit
    from journal_lines where journal_id = p_journal_id;
  if v_lines = 0 then raise exception 'A journal needs at least one line'; end if;
  if v_debit <= 0 or v_credit <= 0 or v_debit <> v_credit then
    raise exception 'Journal is not balanced: debits %, credits %', v_debit, v_credit
      using errcode = 'check_violation';
  end if;
end $$;

create or replace function public.open_period_for(p_org uuid, p_date date, p_period_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v accounting_periods%rowtype; v_found uuid;
begin
  if p_org is null then raise exception 'Only approved staff can post journals'; end if;
  if p_period_id is not null then
    select * into v from accounting_periods where id = p_period_id and org_id = p_org;
    if not found then raise exception 'That accounting period does not belong to your organisation'; end if;
    if v.status = 'locked' then
      raise exception 'Accounting period % is locked; postings are forbidden', v.name;
    end if;
    if v.status <> 'open' then
      raise exception 'Accounting period % is %; postings are only allowed in open periods', v.name, v.status;
    end if;
    if p_date < v.start_date or p_date > v.end_date then
      raise exception 'Posting date % is outside accounting period %', p_date, v.name;
    end if;
    return v.id;
  end if;
  select id into v_found from accounting_periods
   where org_id = p_org and status = 'open' and p_date between start_date and end_date
   order by start_date desc limit 1;
  if v_found is null then
    raise exception 'No open accounting period covers %', p_date;
  end if;
  return v_found;
end $$;

drop function if exists public.validate_journal_postable(uuid);
create or replace function public.validate_journal_postable(p_journal_id uuid, p_period_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v journals%rowtype; r record; v_branch uuid;
begin
  select * into v from journals where id = p_journal_id;
  if not found then raise exception 'Journal not found'; end if;
  perform public.validate_journal_balance(p_journal_id);
  -- Callers pass the period they are about to persist; the stored value is the
  -- fallback for deferred validation that runs without an explicit override.
  perform public.open_period_for(v.org_id, v.posting_date, coalesce(p_period_id, v.period_id));
  if v.branch_id is not null and not exists
      (select 1 from branches where id = v.branch_id and org_id = v.org_id) then
    raise exception 'Journal branch does not belong to your organisation';
  end if;
  for r in
    select l.branch_id as line_branch, l.account_id, a.org_id as account_org,
           a.branch_id as account_branch, a.active, a.name as account_name
      from journal_lines l left join chart_of_accounts a on a.id = l.account_id
     where l.journal_id = p_journal_id
  loop
    if r.account_org is null then raise exception 'Choose a valid account for every line'; end if;
    if r.account_org <> v.org_id then raise exception 'Account % belongs to another organisation', r.account_name; end if;
    if not r.active then raise exception 'Account % is inactive', r.account_name; end if;
    if r.line_branch is not null and not exists
        (select 1 from branches where id = r.line_branch and org_id = v.org_id) then
      raise exception 'A journal line belongs to another organisation';
    end if;
    v_branch := coalesce(r.line_branch, v.branch_id);
    if r.account_branch is not null and (v_branch is null or r.account_branch <> v_branch) then
      raise exception 'Account % is restricted to another branch', r.account_name;
    end if;
  end loop;
end $$;

-- ── Immutability and status guards ───────────────────────────────────────────
create or replace function public.journals_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Create a draft journal, then use post_journal() to post it';
    end if;
    if new.code is null or trim(new.code) = '' then
      new.code := public.next_code(new.org_id, 'journal', 'JV-');
    end if;
    new.created_by := coalesce(new.created_by, auth.uid());
    return new;
  end if;

  if to_jsonb(new) = to_jsonb(old) then return new; end if;
  if new.org_id is distinct from old.org_id or new.id is distinct from old.id
     or new.code is distinct from old.code or new.created_by is distinct from old.created_by then
    raise exception 'Journal identity cannot be changed';
  end if;
  if old.status in ('posted','reversed') then
    if not (old.status = 'posted' and new.status = 'reversed'
            and (to_jsonb(new) - 'status') = (to_jsonb(old) - 'status')) then
      raise exception 'Posted journals are immutable; use reverse_journal() to correct them';
    end if;
    if not public.finance_can_post() then
      raise exception 'Only authorised finance staff can reverse journals' using errcode = '42501';
    end if;
    if not exists (select 1 from journals where reversal_of = old.id and status = 'posted') then
      raise exception 'A reversal entry must be posted before the original can be marked reversed';
    end if;
    return new;
  end if;
  if new.status = 'reversed' then
    raise exception 'Only a posted journal can be reversed';
  end if;
  if new.status = 'posted' then
    if not public.finance_can_post() then
      raise exception 'Only authorised finance staff can post journals' using errcode = '42501';
    end if;
    -- Direct table writes cannot skip balance/period checks: the trigger
    -- revalidates and overwrites the posting audit fields.
    new.period_id := public.open_period_for(new.org_id, new.posting_date, new.period_id);
    perform public.validate_journal_postable(new.id, new.period_id);
    new.posted_by := auth.uid();
    new.posted_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_journals_before on journals;
create trigger trg_journals_before before insert or update on journals
  for each row execute function public.journals_before();

create or replace function public.journals_no_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status in ('posted','reversed') then
    raise exception 'Posted journals cannot be deleted; reverse them instead';
  end if;
  return old;
end $$;
drop trigger if exists trg_journals_no_delete on journals;
create trigger trg_journals_no_delete before delete on journals
  for each row execute function public.journals_no_delete();

create or replace function public.journal_lines_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status text; v_org uuid; v_journal_id uuid; v_old_status text;
begin
  v_journal_id := case when tg_op = 'DELETE' then old.journal_id else new.journal_id end;
  select status, org_id into v_status, v_org from journals where id = v_journal_id;
  if not found then
    -- ON DELETE CASCADE may remove the parent before its child rows. The
    -- parent guard still prevents deletion of posted journals.
    if tg_op = 'DELETE' then return old; end if;
    raise exception 'Journal not found';
  end if;
  if v_status in ('posted','reversed') then
    raise exception 'Journal lines cannot be changed after posting; reverse the journal instead';
  end if;
  if tg_op = 'UPDATE' and old.journal_id is distinct from new.journal_id then
    select status into v_old_status from journals where id = old.journal_id;
    if v_old_status in ('posted','reversed') then
      raise exception 'Journal lines cannot be moved out of a posted journal';
    end if;
  end if;
  if tg_op <> 'DELETE' then
    if new.org_id is distinct from v_org then
      raise exception 'A journal line must belong to the journal organisation';
    end if;
    if new.branch_id is not null and not exists
        (select 1 from branches where id = new.branch_id and org_id = v_org) then
      raise exception 'A journal line belongs to another organisation';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_journal_lines_guard on journal_lines;
create trigger trg_journal_lines_guard before insert or update or delete on journal_lines
  for each row execute function public.journal_lines_guard();

create or replace function public.check_journal_balance() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if tg_table_name = 'journals' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.journal_id;
  else
    v_id := new.journal_id;
  end if;
  if exists (select 1 from journals where id = v_id and status = 'posted') then
    perform public.validate_journal_balance(v_id);
  end if;
  return null;
end $$;
drop trigger if exists trg_journal_lines_balance on journal_lines;
create constraint trigger trg_journal_lines_balance
  after insert or update or delete on journal_lines
  deferrable initially deferred for each row execute function public.check_journal_balance();
drop trigger if exists trg_journals_balance on journals;
create constraint trigger trg_journals_balance
  after insert or update of status on journals
  deferrable initially deferred for each row execute function public.check_journal_balance();

create or replace function public.accounting_periods_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- Periods are created open; only close_accounting_period() may close one.
    new.status := 'open';
    new.closed_by := null; new.closed_at := null;
    return new;
  end if;
  if old.status <> 'open' and new.status is distinct from old.status then
    raise exception 'A closed or locked accounting period cannot be reopened or reclassified';
  end if;
  if old.status = 'open' and new.status not in ('open','closed','locked') then
    raise exception 'Invalid accounting period status';
  end if;
  if new.status is distinct from old.status and old.status = 'open'
     and new.status in ('closed','locked') then
    if not public.finance_can_approve() then
      raise exception 'Only an accountant or admin can close an accounting period' using errcode = '42501';
    end if;
    new.closed_by := coalesce(auth.uid(), old.closed_by);
    new.closed_at := now();
  end if;
  if old.status <> 'open' and (new.name is distinct from old.name
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.closed_by is distinct from old.closed_by
      or new.closed_at is distinct from old.closed_at) then
    raise exception 'Closed accounting periods cannot be redefined';
  end if;
  return new;
end $$;
drop trigger if exists trg_accounting_periods_guard on accounting_periods;
create trigger trg_accounting_periods_guard before insert or update on accounting_periods
  for each row execute function public.accounting_periods_guard();

create or replace function public.tax_code_versions_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- No create path can smuggle in an approval.
    new.status := 'pending_approval';
    new.approved_by := null;
    new.approved_at := null;
    new.created_by := coalesce(new.created_by, auth.uid());
    return new;
  end if;
  if (to_jsonb(new) - ARRAY['status','approved_by','approved_at']) <>
     (to_jsonb(old) - ARRAY['status','approved_by','approved_at']) then
    raise exception 'Tax versions are effective-dated and immutable once created';
  end if;
  if new.status is distinct from old.status
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at then
    if not (old.status = 'pending_approval' and new.status = 'active'
            and new.approved_by is not null and new.approved_by = auth.uid()
            and public.finance_can_approve()) then
      raise exception 'Only an assigned accountant or admin can approve a tax version'
        using errcode = '42501';
    end if;
    new.approved_at := now();
  end if;
  if new.status = 'pending_approval' then
    new.approved_by := null; new.approved_at := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_tax_code_versions_guard on tax_code_versions;
create trigger trg_tax_code_versions_guard before insert or update on tax_code_versions
  for each row execute function public.tax_code_versions_guard();

create or replace function public.refund_approvals_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'requested';
    new.requested_by := coalesce(new.requested_by, auth.uid());
    new.approved_by := null; new.decided_at := null;
    return new;
  end if;
  if (to_jsonb(new) - ARRAY['status','approved_by','decided_at']) <>
     (to_jsonb(old) - ARRAY['status','approved_by','decided_at']) then
    raise exception 'A refund request cannot be edited after it is raised';
  end if;
  if old.status <> 'requested' then raise exception 'This refund request is already decided'; end if;
  if new.status not in ('approved','rejected') then
    raise exception 'Choose approved or rejected';
  end if;
  if not public.finance_can_approve() then
    raise exception 'Only an assigned accountant or admin can decide a refund'
      using errcode = '42501';
  end if;
  if new.status = 'approved' and (new.approval_limit <= 0 or new.amount > new.approval_limit) then
    raise exception 'The refund exceeds the authorised approval limit';
  end if;
  new.approved_by := auth.uid(); new.decided_at := now();
  return new;
end $$;
drop trigger if exists trg_refund_approvals_guard on refund_approvals;
create trigger trg_refund_approvals_guard before insert or update on refund_approvals
  for each row execute function public.refund_approvals_guard();

drop trigger if exists trg_tax_code_versions_audit on tax_code_versions;
create trigger trg_tax_code_versions_audit after insert or update or delete on tax_code_versions
  for each row execute function public.audit_row();
drop trigger if exists trg_journals_audit on journals;
create trigger trg_journals_audit after insert or update or delete on journals
  for each row execute function public.audit_row();
drop trigger if exists trg_accounting_periods_audit on accounting_periods;
create trigger trg_accounting_periods_audit after update on accounting_periods
  for each row execute function public.audit_row();
drop trigger if exists trg_refund_approvals_audit on refund_approvals;
create trigger trg_refund_approvals_audit after insert or update on refund_approvals
  for each row execute function public.audit_row();

-- ── Atomic posting RPCs ──────────────────────────────────────────────────────
create or replace function public.create_journal(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org(); v_id uuid; l jsonb; v_branch uuid;
  v_debit numeric; v_credit numeric; v_account uuid; v_line_branch uuid;
begin
  if v_org is null or not public.finance_can_manage() then
    raise exception 'Only approved finance staff can create journals' using errcode = '42501';
  end if;
  v_branch := nullif(p->>'branch_id','')::uuid;
  if v_branch is not null and not public.can_access_branch(v_branch) then
    raise exception 'Not authorised for this branch' using errcode = '42501';
  end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then
    raise exception 'Add at least one journal line';
  end if;
  insert into journals (org_id, branch_id, posting_date, period_id, source_type, source_id, reference, memo)
  values (v_org, v_branch, coalesce((p->>'posting_date')::date, current_date),
          nullif(p->>'period_id','')::uuid, coalesce(nullif(p->>'source_type',''), 'manual'),
          nullif(p->>'source_id','')::uuid, nullif(p->>'reference',''), nullif(p->>'memo',''))
  returning id into v_id;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_account := (l->>'account_id')::uuid;
    v_debit := coalesce((l->>'debit')::numeric, 0);
    v_credit := coalesce((l->>'credit')::numeric, 0);
    v_line_branch := nullif(l->>'branch_id','')::uuid;
    if v_account is null or (v_debit <= 0 and v_credit <= 0) or (v_debit > 0 and v_credit > 0)
       or v_debit < 0 or v_credit < 0 then
      raise exception 'Each line needs one account and a positive debit or credit';
    end if;
    if v_line_branch is not null and not public.can_access_branch(v_line_branch) then
      raise exception 'Not authorised for a line branch' using errcode = '42501';
    end if;
    if not exists (select 1 from chart_of_accounts where id = v_account and org_id = v_org and active) then
      raise exception 'Choose an active account in your organisation';
    end if;
    insert into journal_lines (journal_id, org_id, account_id, debit, credit, branch_id, tax_code, metadata)
    values (v_id, v_org, v_account, v_debit, v_credit, v_line_branch,
            nullif(l->>'tax_code',''), coalesce(l->'metadata','{}'::jsonb));
  end loop;
  return v_id;
end $$;

create or replace function public.post_journal(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v journals%rowtype; v_period uuid;
begin
  if public.current_org() is null or not public.finance_can_post() then
    raise exception 'Only authorised finance staff can post journals' using errcode = '42501';
  end if;
  select * into v from journals where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Journal not found'; end if;
  if v.status <> 'draft' then raise exception 'Only draft journals can be posted'; end if;
  if v.reversal_of is not null then
    if not exists (select 1 from journals where id = v.reversal_of and org_id = v.org_id and status = 'posted') then
      raise exception 'The original journal cannot be reversed';
    end if;
  end if;
  v_period := public.open_period_for(v.org_id, v.posting_date, v.period_id);
  perform public.validate_journal_postable(p_id, v_period);
  update journals
     set status = 'posted',
         period_id = v_period,
         posted_by = auth.uid(),
         posted_at = now()
   where id = p_id;
end $$;

create or replace function public.reverse_journal(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v journals%rowtype; r journal_lines%rowtype; v_rev uuid; v_period uuid;
begin
  if public.current_org() is null or not public.finance_can_post() then
    raise exception 'Only authorised finance staff can reverse journals' using errcode = '42501';
  end if;
  select * into v from journals where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Journal not found'; end if;
  if v.status <> 'posted' then raise exception 'Only posted journals can be reversed'; end if;
  if exists (select 1 from journals where org_id = v.org_id and reversal_of = p_id) then
    raise exception 'This journal has already been reversed';
  end if;
  v_period := public.open_period_for(v.org_id, current_date, null);
  insert into journals (org_id, branch_id, posting_date, period_id, source_type, source_id, reference, memo, reversal_of)
  values (v.org_id, v.branch_id, current_date, v_period, 'reversal', v.id, v.reference,
          'Reversal of ' || v.code || coalesce(': ' || nullif(v.memo,''), ''), v.id)
  returning id into v_rev;
  for r in select * from journal_lines where journal_id = p_id order by created_at, id loop
    insert into journal_lines (journal_id, org_id, account_id, debit, credit, branch_id, tax_code, metadata)
    values (v_rev, v.org_id, r.account_id, r.credit, r.debit, r.branch_id, r.tax_code,
            coalesce(r.metadata,'{}'::jsonb) || jsonb_build_object('reversal_of_line', r.id::text));
  end loop;
  perform public.post_journal(v_rev);
  update journals set status = 'reversed' where id = p_id;
  return v_rev;
end $$;

create or replace function public.close_accounting_period(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v accounting_periods%rowtype;
begin
  if public.current_org() is null or not public.finance_can_approve() then
    raise exception 'Only an accountant or admin can close an accounting period' using errcode = '42501';
  end if;
  select * into v from accounting_periods where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Accounting period not found'; end if;
  if v.status <> 'open' then raise exception 'Only open periods can be closed'; end if;
  update accounting_periods set status = 'closed' where id = p_id;
end $$;

create or replace function public.approve_tax_code_version(p_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v tax_code_versions%rowtype;
begin
  if public.current_org() is null or not public.finance_can_approve() then
    raise exception 'Only an assigned accountant or admin can approve a tax version' using errcode = '42501';
  end if;
  select * into v from tax_code_versions where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Tax version not found'; end if;
  if v.status <> 'pending_approval' then raise exception 'This tax version was already decided'; end if;
  update tax_code_versions
     set status = 'active', approved_by = auth.uid(), approved_at = now()
   where id = p_id;
  -- The AFTER UPDATE audit trigger records this decision; p_note is accepted
  -- for API symmetry but no free-text note is treated as a credential.
end $$;

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table chart_of_accounts enable row level security;
alter table accounting_periods enable row level security;
alter table journals enable row level security;
alter table journal_lines enable row level security;
alter table tax_code_versions enable row level security;
alter table refund_approvals enable row level security;

drop policy if exists coa_select on chart_of_accounts;
create policy coa_select on chart_of_accounts for select to authenticated
  using (org_id = public.current_org() and public.finance_can_manage()
         and (branch_id is null or public.can_access_branch(branch_id)));
drop policy if exists coa_write on chart_of_accounts;
create policy coa_write on chart_of_accounts for all to authenticated
  using (org_id = public.current_org() and public.finance_can_manage()
         and (branch_id is null or public.can_access_branch(branch_id)))
  with check (org_id = public.current_org() and public.finance_can_manage()
         and (branch_id is null or public.can_access_branch(branch_id)));

drop policy if exists acp_select on accounting_periods;
create policy acp_select on accounting_periods for select to authenticated
  using (org_id = public.current_org() and public.finance_can_manage());
drop policy if exists acp_write on accounting_periods;
create policy acp_write on accounting_periods for all to authenticated
  using (org_id = public.current_org() and public.finance_can_manage())
  with check (org_id = public.current_org() and public.finance_can_manage());

drop policy if exists jrn_select on journals;
create policy jrn_select on journals for select to authenticated
  using (org_id = public.current_org() and public.finance_can_manage()
         and (branch_id is null or public.can_access_branch(branch_id)));
drop policy if exists jrn_write on journals;
create policy jrn_write on journals for all to authenticated
  using (org_id = public.current_org() and public.finance_can_manage()
         and (branch_id is null or public.can_access_branch(branch_id)))
  with check (org_id = public.current_org() and public.finance_can_manage()
         and (branch_id is null or public.can_access_branch(branch_id)));

drop policy if exists jln_select on journal_lines;
create policy jln_select on journal_lines for select to authenticated
  using (org_id = public.current_org() and public.finance_can_manage()
         and exists (select 1 from journals j where j.id = journal_lines.journal_id
              and ((coalesce(journal_lines.branch_id, j.branch_id) is null)
                   or public.can_access_branch(coalesce(journal_lines.branch_id, j.branch_id)))));
drop policy if exists jln_write on journal_lines;
create policy jln_write on journal_lines for all to authenticated
  using (org_id = public.current_org() and public.finance_can_manage()
         and exists (select 1 from journals j where j.id = journal_lines.journal_id
              and ((coalesce(journal_lines.branch_id, j.branch_id) is null)
                   or public.can_access_branch(coalesce(journal_lines.branch_id, j.branch_id)))))
  with check (org_id = public.current_org() and public.finance_can_manage()
         and exists (select 1 from journals j where j.id = journal_lines.journal_id
              and ((coalesce(journal_lines.branch_id, j.branch_id) is null)
                   or public.can_access_branch(coalesce(journal_lines.branch_id, j.branch_id)))));

drop policy if exists taxcv_select on tax_code_versions;
create policy taxcv_select on tax_code_versions for select to authenticated
  using (org_id = public.current_org() and public.finance_can_manage());
drop policy if exists taxcv_write on tax_code_versions;
create policy taxcv_write on tax_code_versions for all to authenticated
  using (org_id = public.current_org() and public.finance_can_manage())
  with check (org_id = public.current_org() and public.finance_can_manage());

drop policy if exists refapp_select on refund_approvals;
create policy refapp_select on refund_approvals for select to authenticated
  using (org_id = public.current_org() and public.finance_can_manage());
drop policy if exists refapp_write on refund_approvals;
create policy refapp_write on refund_approvals for all to authenticated
  using (org_id = public.current_org() and public.finance_can_manage())
  with check (org_id = public.current_org() and public.finance_can_manage());

-- ── Grants (anonymous clients get nothing; mutating RPCs are tenant-gated) ───
revoke all on chart_of_accounts, accounting_periods, journals, journal_lines,
              tax_code_versions, refund_approvals from anon;
grant select, insert, update, delete on chart_of_accounts, accounting_periods,
      journals, journal_lines, tax_code_versions, refund_approvals to authenticated;
grant all on chart_of_accounts, accounting_periods, journals, journal_lines,
      tax_code_versions, refund_approvals to service_role;

revoke all on function public.finance_can_manage() from public, anon;
revoke all on function public.finance_can_post() from public, anon;
revoke all on function public.finance_can_approve() from public, anon;
revoke all on function public.open_period_for(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.validate_journal_balance(uuid) from public, anon, authenticated;
revoke all on function public.validate_journal_postable(uuid, uuid) from public, anon, authenticated;
revoke all on function public.journals_before() from public, anon, authenticated;
revoke all on function public.journals_no_delete() from public, anon, authenticated;
revoke all on function public.journal_lines_guard() from public, anon, authenticated;
revoke all on function public.check_journal_balance() from public, anon, authenticated;
revoke all on function public.accounting_periods_guard() from public, anon, authenticated;
revoke all on function public.tax_code_versions_guard() from public, anon, authenticated;
revoke all on function public.refund_approvals_guard() from public, anon, authenticated;
revoke all on function public.create_journal(jsonb) from public, anon;
revoke all on function public.post_journal(uuid) from public, anon;
revoke all on function public.reverse_journal(uuid) from public, anon;
revoke all on function public.close_accounting_period(uuid) from public, anon;
revoke all on function public.approve_tax_code_version(uuid, text) from public, anon;
grant execute on function public.finance_can_manage(), public.finance_can_post(),
      public.finance_can_approve(), public.create_journal(jsonb), public.post_journal(uuid),
      public.reverse_journal(uuid), public.close_accounting_period(uuid),
      public.approve_tax_code_version(uuid, text)
  to authenticated, service_role;
-- Internal validators and trigger functions stay server-side: SECURITY DEFINER
-- callers already execute them as the migration owner, so clients need no grant.
grant execute on function public.open_period_for(uuid, date, uuid),
      public.validate_journal_balance(uuid), public.validate_journal_postable(uuid, uuid)
  to service_role;

-- ── Minimum Chart of Accounts for every existing tenant ─────────────────────
-- No posting is asserted here; accounts exist so the UI is usable on day one.
do $$
declare o record;
begin
  for o in select id from organizations loop
    insert into chart_of_accounts (org_id, code, name, type) values
      (o.id, '1000', 'Cash', 'asset'),
      (o.id, '1010', 'Bank', 'asset'),
      (o.id, '1100', 'Accounts Receivable', 'asset'),
      (o.id, '2000', 'Accounts Payable', 'liability'),
      (o.id, '2100', 'GST Payable', 'liability'),
      (o.id, '3000', 'Owner Capital', 'equity'),
      (o.id, '4000', 'Sales Income', 'income'),
      (o.id, '5000', 'Purchases', 'expense'),
      (o.id, '5100', 'GST Input Tax Credit', 'expense'),
      (o.id, '6000', 'Operating Expenses', 'expense'),
      (o.id, '7000', 'Refunds & Returns', 'expense')
    on conflict (org_id, code) do nothing;
  end loop;
end $$;
