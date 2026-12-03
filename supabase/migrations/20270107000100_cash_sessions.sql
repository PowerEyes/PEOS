-- P0: per-cashier cash sessions (open float → count → variance → manager approval; closed sessions are immutable).
create table if not exists public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  cashier_id uuid not null,
  opened_at timestamptz not null default now(),
  opening_float numeric(12,2) not null check (opening_float >= 0),
  status text not null default 'open' check (status in ('open','pending_approval','closed')),
  closed_at timestamptz,
  expected_cash numeric(12,2), counted_cash numeric(12,2), variance numeric(12,2),
  variance_reason text, approved_by uuid, approved_at timestamptz
);
create unique index if not exists cash_sessions_one_open on public.cash_sessions (org_id, branch_id, cashier_id) where status <> 'closed';
create index if not exists cash_sessions_branch_idx on public.cash_sessions (org_id, branch_id, opened_at desc);
alter table public.cash_sessions enable row level security;
drop policy if exists cash_sessions_sel on public.cash_sessions;
create policy cash_sessions_sel on public.cash_sessions for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id) and (cashier_id = auth.uid() or public.is_manager()));
revoke insert, update, delete on public.cash_sessions from anon, authenticated;

create or replace function public.cash_sessions_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Cash sessions cannot be deleted' using errcode = '42501'; end if;
  if old.status = 'closed' then raise exception 'A closed cash session is immutable' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists trg_cash_sessions_immutable on public.cash_sessions;
create trigger trg_cash_sessions_immutable before update or delete on public.cash_sessions for each row execute function public.cash_sessions_immutable();

create or replace function public.open_cash_session(p_branch uuid, p_float numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not public.can_access_branch(p_branch) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  insert into cash_sessions (org_id, branch_id, cashier_id, opening_float) values (public.current_org(), p_branch, auth.uid(), p_float) returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'You already have an open cash session at this branch';
end $$;

-- Variance beyond p_tolerance needs a reason and a manager's approval before the session closes.
create or replace function public.close_cash_session(p_id uuid, p_counted numeric, p_reason text default null, p_tolerance numeric default 50)
returns text language plpgsql security definer set search_path = public as $$
declare s cash_sessions%rowtype; v_exp numeric; v_var numeric;
begin
  select * into s from cash_sessions where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Session not found'; end if;
  if s.cashier_id <> auth.uid() and not public.is_manager() then raise exception 'Only the cashier or a manager can close this session' using errcode = '42501'; end if;
  if s.status <> 'open' then raise exception 'Session is already %', s.status; end if;
  if p_counted < 0 then raise exception 'Counted cash cannot be negative'; end if;
  select s.opening_float + coalesce(sum(case when direction = 'in' then amount else -amount end), 0) into v_exp
    from cashbook where org_id = s.org_id and branch_id = s.branch_id and method = 'cash' and created_by = s.cashier_id and occurred_at >= s.opened_at;
  v_var := round(p_counted - v_exp, 2);
  if abs(v_var) > p_tolerance and coalesce(trim(p_reason),'') = '' then raise exception 'Variance of % needs a reason', v_var; end if;
  update cash_sessions set expected_cash = v_exp, counted_cash = p_counted, variance = v_var, variance_reason = p_reason,
    status = case when abs(v_var) > p_tolerance then 'pending_approval' else 'closed' end,
    closed_at = case when abs(v_var) > p_tolerance then null else now() end where id = s.id;
  return case when abs(v_var) > p_tolerance then 'pending_approval' else 'closed' end;
end $$;

create or replace function public.approve_cash_session(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s cash_sessions%rowtype;
begin
  select * into s from cash_sessions where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Session not found'; end if;
  if s.status <> 'pending_approval' then raise exception 'Nothing to approve'; end if;
  if not public.is_manager() or not public.can_access_branch(s.branch_id) then raise exception 'Manager approval required' using errcode = '42501'; end if;
  if s.cashier_id = auth.uid() and not public.is_admin() then raise exception 'You cannot approve your own session' using errcode = '42501'; end if;
  update cash_sessions set status = 'closed', closed_at = now(), approved_by = auth.uid(), approved_at = now() where id = s.id;
end $$;
revoke execute on function public.open_cash_session(uuid,numeric), public.close_cash_session(uuid,numeric,text,numeric), public.approve_cash_session(uuid) from public, anon;
grant execute on function public.open_cash_session(uuid,numeric), public.close_cash_session(uuid,numeric,text,numeric), public.approve_cash_session(uuid) to authenticated;
