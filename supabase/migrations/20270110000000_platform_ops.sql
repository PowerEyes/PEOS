-- Platform operations: status history + real MRR/churn metrics, per-tenant limit overrides,
-- tenant offboarding + purge, email log, webhook refs, tenant-visible support-access log.

-- ══ 1. Subscription status history (the only reliable basis for churn) ══
create table if not exists public.subscription_status_history (
  id bigserial primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid not null,
  old_status text, new_status text not null,
  plan_id uuid,
  monthly_minor bigint not null default 0,
  backfill boolean not null default false,
  changed_at timestamptz not null default now()
);
create index if not exists ssh_changed_idx on public.subscription_status_history (changed_at);
create index if not exists ssh_org_idx on public.subscription_status_history (org_id, changed_at);
alter table public.subscription_status_history enable row level security;
revoke all on public.subscription_status_history from anon, authenticated;

create or replace function public.sub_monthly_minor(p_plan uuid) returns bigint
language sql stable set search_path = public as $$
  select coalesce((select case when interval = 'year' then price_minor / 12 else price_minor end from billing_plans where id = p_plan), 0)::bigint
$$;

create or replace function public.trg_sub_status_history() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.plan_id is distinct from old.plan_id then
    insert into subscription_status_history(org_id, subscription_id, old_status, new_status, plan_id, monthly_minor)
      values (new.org_id, new.id, case when tg_op = 'UPDATE' then old.status end, new.status, new.plan_id, public.sub_monthly_minor(new.plan_id));
  end if;
  return null;
end $$;
drop trigger if exists trg_sub_status_history on public.org_subscriptions;
create trigger trg_sub_status_history after insert or update of status, plan_id on public.org_subscriptions for each row execute function public.trg_sub_status_history();

insert into public.subscription_status_history(org_id, subscription_id, old_status, new_status, plan_id, monthly_minor, backfill, changed_at)
  select s.org_id, s.id, null, s.status, s.plan_id, public.sub_monthly_minor(s.plan_id), true, s.created_at from public.org_subscriptions s
  where not exists (select 1 from public.subscription_status_history h where h.subscription_id = s.id);

-- Service role only. Paying = active or past_due on a priced plan. Churn counts a paying subscription ending in the window.
create or replace function public.platform_metrics(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(p_days,1));
  v_mrr bigint; v_paying int; v_trialing int;
  v_new int; v_new_mrr bigint; v_ch int; v_ch_mrr bigint; v_start_n numeric; v_start_mrr numeric;
  v_cohort int; v_conv int; v_rev jsonb;
begin
  with latest as (select distinct on (org_id) * from org_subscriptions order by org_id, created_at desc)
  select coalesce(sum(public.sub_monthly_minor(plan_id)) filter (where status in ('active','past_due') and public.sub_monthly_minor(plan_id) > 0), 0),
         count(*) filter (where status in ('active','past_due') and public.sub_monthly_minor(plan_id) > 0),
         count(*) filter (where status = 'trialing')
    into v_mrr, v_paying, v_trialing from latest;

  select count(*), coalesce(sum(monthly_minor),0) into v_new, v_new_mrr from subscription_status_history
    where not backfill and changed_at >= v_since and new_status = 'active' and monthly_minor > 0 and coalesce(old_status,'') not in ('active','past_due');
  select count(*), coalesce(sum(monthly_minor),0) into v_ch, v_ch_mrr from subscription_status_history
    where not backfill and changed_at >= v_since and old_status in ('active','past_due') and new_status in ('cancelled','expired','suspended') and monthly_minor > 0;

  v_start_n := v_paying + v_ch - v_new; v_start_mrr := v_mrr + v_ch_mrr - v_new_mrr;

  select count(distinct org_id) into v_cohort from subscription_status_history where not backfill and new_status = 'trialing' and changed_at >= now() - interval '90 days';
  select count(distinct t.org_id) into v_conv from subscription_status_history t
    where not t.backfill and t.new_status = 'trialing' and t.changed_at >= now() - interval '90 days'
      and exists (select 1 from subscription_status_history a where a.org_id = t.org_id and a.new_status = 'active' and a.monthly_minor > 0 and a.changed_at > t.changed_at);

  select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
      'collected_minor', coalesce((select sum(amount_minor) from subscription_invoices i where i.status in ('paid','credited') and date_trunc('month', i.paid_at) = m), 0),
      'refunded_minor', coalesce((select sum(amount_minor) from subscription_credit_notes c where c.status = 'processed' and date_trunc('month', c.created_at) = m), 0)) order by m), '[]')
    into v_rev from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m;

  return jsonb_build_object('window_days', p_days, 'mrr_minor', v_mrr, 'arr_minor', v_mrr * 12, 'paying_orgs', v_paying, 'trialing_orgs', v_trialing,
    'arpu_minor', case when v_paying > 0 then v_mrr / v_paying end,
    'new_orgs', v_new, 'new_mrr_minor', v_new_mrr, 'churned_orgs', v_ch, 'churned_mrr_minor', v_ch_mrr, 'net_new_mrr_minor', v_new_mrr - v_ch_mrr,
    'logo_churn_pct', case when v_start_n > 0 then round(v_ch / v_start_n * 100, 1) end,
    'revenue_churn_pct', case when v_start_mrr > 0 then round(v_ch_mrr / v_start_mrr * 100, 1) end,
    'trial_cohort', v_cohort, 'trial_converted', v_conv,
    'trial_conversion_pct', case when v_cohort > 0 then round(v_conv::numeric / v_cohort * 100, 1) end,
    'revenue', v_rev);
end $$;
revoke execute on function public.platform_metrics(int) from public, anon, authenticated;
grant execute on function public.platform_metrics(int) to service_role;

-- ══ 2. Per-tenant limit / feature overrides ══
create table if not exists public.org_entitlement_overrides (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  limits jsonb not null default '{}',
  features jsonb not null default '{}',
  note text not null check (length(trim(note)) > 0),
  expires_at timestamptz,
  updated_by uuid, updated_at timestamptz not null default now()
);
alter table public.org_entitlement_overrides enable row level security;
revoke all on public.org_entitlement_overrides from anon, authenticated;

create or replace function public.trg_override_validate() returns trigger language plpgsql set search_path = public as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(new.limits) <> 'object' or jsonb_typeof(new.features) <> 'object' then raise exception 'limits and features must be objects'; end if;
  for k, v in select * from jsonb_each(new.limits) loop
    if k not in ('branches','employees','customers','storage_mb') then raise exception 'Unknown limit: %', k; end if;
    if jsonb_typeof(v) not in ('number','null') or (jsonb_typeof(v) = 'number' and (v::text)::numeric < 0) then raise exception 'Limit % must be a non-negative number or null (unlimited)', k; end if;
  end loop;
  for k, v in select * from jsonb_each(new.features) loop
    if k like '\_%' then raise exception 'Feature key % is reserved', k; end if;
    if jsonb_typeof(v) <> 'boolean' then raise exception 'Feature % must be true or false', k; end if;
  end loop;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_override_validate on public.org_entitlement_overrides;
create trigger trg_override_validate before insert or update on public.org_entitlement_overrides for each row execute function public.trg_override_validate();

create or replace function public.resolve_entitlements(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare
  v_sub record; v_plan record; v_ovr record;
  v_status text;
  v_features jsonb := '{}'::jsonb;
  v_limits jsonb := '{}'::jsonb;
begin
  select * into v_sub from public.org_subscriptions where org_id = p_org order by created_at desc limit 1;
  if v_sub is null then
    return jsonb_build_object('status','none','features',jsonb_build_object(),'limits',jsonb_build_object('branches',1,'employees',3,'customers',100,'storage_mb',100));
  end if;
  v_status := v_sub.status;
  if v_status = 'past_due' and v_sub.grace_ends_at is not null and v_sub.grace_ends_at > now() then v_status := 'grace'; end if;
  select * into v_plan from public.billing_plans where id = v_sub.plan_id;
  if v_plan is null then return jsonb_build_object('status', v_status, 'features', jsonb_build_object(), 'limits', jsonb_build_object()); end if;

  v_features := coalesce(v_plan.features, '{}'::jsonb);
  v_limits := jsonb_build_object('branches', v_plan.max_branches, 'employees', v_plan.max_employees, 'customers', v_plan.max_customers, 'storage_mb', v_plan.storage_mb);

  -- Per-tenant override (sales deals, goodwill, pilots). Never touches the writes-blocked flag.
  select * into v_ovr from public.org_entitlement_overrides where org_id = p_org and (expires_at is null or expires_at > now());
  if found then v_limits := v_limits || v_ovr.limits; v_features := v_features || v_ovr.features; end if;

  if v_status in ('expired','suspended') or (v_status = 'cancelled' and (v_sub.current_period_end is null or v_sub.current_period_end <= now())) then
    v_features := v_features || jsonb_build_object('_writes_blocked', true);
  end if;
  return jsonb_build_object('status', v_status, 'plan_code', v_plan.code, 'plan_name', v_plan.name, 'trial_ends_at', v_sub.trial_ends_at,
    'grace_ends_at', v_sub.grace_ends_at, 'current_period_end', v_sub.current_period_end, 'features', v_features, 'limits', v_limits, 'overridden', found);
end $$;

-- ══ 3. Offboarding + purge ══
create table if not exists public.org_offboarding (
  org_id uuid primary key references public.organizations(id),
  status text not null default 'requested' check (status in ('requested','cancelled')),
  reason text not null, requested_by uuid, requested_at timestamptz not null default now(),
  delete_after timestamptz not null,
  export_confirmed_at timestamptz, cancelled_at timestamptz
);
create table if not exists public.org_purge_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null, org_name text not null, reason text, requested_by uuid, purged_by uuid,
  purged_at timestamptz not null default now(), rows_deleted jsonb not null default '{}'
);
alter table public.org_offboarding enable row level security; alter table public.org_purge_log enable row level security;
revoke all on public.org_offboarding, public.org_purge_log from anon, authenticated;

create or replace function public.request_org_offboarding(p_org uuid, p_reason text, p_by uuid, p_grace_days int default 30) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v_after timestamptz := now() + make_interval(days => greatest(p_grace_days, 0));
begin
  if coalesce(trim(p_reason),'') = '' then raise exception 'A reason is required'; end if;
  if not exists (select 1 from organizations where id = p_org) then raise exception 'Company not found'; end if;
  insert into org_offboarding(org_id, status, reason, requested_by, delete_after) values (p_org, 'requested', p_reason, p_by, v_after)
    on conflict (org_id) do update set status = 'requested', reason = excluded.reason, requested_by = excluded.requested_by, requested_at = now(), delete_after = excluded.delete_after, export_confirmed_at = null, cancelled_at = null;
  update org_subscriptions set status = 'suspended' where id = (select id from org_subscriptions where org_id = p_org order by created_at desc limit 1) and status <> 'suspended';
  insert into subscription_events(org_id, event_type, payload, actor_id) values (p_org, 'subscription.offboarding_requested', jsonb_build_object('delete_after', v_after, 'reason', p_reason), p_by);
  return v_after;
end $$;
create or replace function public.cancel_org_offboarding(p_org uuid, p_by uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update org_offboarding set status = 'cancelled', cancelled_at = now() where org_id = p_org and status = 'requested';
  if not found then raise exception 'No pending offboarding for this company'; end if;
  insert into subscription_events(org_id, event_type, payload, actor_id) values (p_org, 'subscription.offboarding_cancelled', '{}', p_by);
end $$;
create or replace function public.confirm_org_export(p_org uuid) returns void language sql security definer set search_path = public as $$
  update org_offboarding set export_confirmed_at = now() where org_id = p_org and status = 'requested'
$$;

-- Irreversible. Deletes every row belonging to the company, in dependency-safe passes, inside one transaction (all or nothing).
create or replace function public.purge_org(p_org uuid, p_by uuid, p_confirm_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o record; ob record; t text; v_tables text[]; v_counts jsonb := '{}'; v_n bigint; v_pass int; v_left int; v_progress boolean;
begin
  select * into o from organizations where id = p_org;
  if not found then raise exception 'Company not found'; end if;
  select * into ob from org_offboarding where org_id = p_org;
  if not found or ob.status <> 'requested' then raise exception 'Offboarding has not been requested for this company'; end if;
  if ob.delete_after > now() then raise exception 'The grace period runs until %', ob.delete_after; end if;
  if ob.export_confirmed_at is null then raise exception 'A data export must be generated before deletion'; end if;
  if trim(coalesce(p_confirm_name,'')) <> o.name then raise exception 'Type the company name exactly to confirm'; end if;

  select array_agg(c.table_name order by c.table_name) into v_tables
    from information_schema.columns c join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
   where c.table_schema = 'public' and c.column_name = 'org_id' and c.table_name not in ('org_offboarding','org_purge_log');

  foreach t in array v_tables loop execute format('alter table public.%I disable trigger user', t); end loop;   -- append-only guards must not block a lawful purge
  for v_pass in 1..12 loop
    v_left := 0; v_progress := false;
    foreach t in array v_tables loop
      begin
        execute format('delete from public.%I where org_id = $1', t) using p_org;
        get diagnostics v_n = row_count;
        if v_n > 0 then v_progress := true; v_counts := v_counts || jsonb_build_object(t, coalesce((v_counts->>t)::bigint,0) + v_n); end if;
      exception when foreign_key_violation then v_left := v_left + 1;
      end;
    end loop;
    exit when v_left = 0;
    if not v_progress then raise exception 'Could not delete all data (blocked by references outside the company)'; end if;
  end loop;
  if v_left > 0 then raise exception 'Could not delete all data after repeated passes'; end if;
  foreach t in array v_tables loop execute format('alter table public.%I enable trigger user', t); end loop;

  delete from org_offboarding where org_id = p_org;
  delete from organizations where id = p_org;
  insert into org_purge_log(org_id, org_name, reason, requested_by, purged_by, rows_deleted) values (p_org, o.name, ob.reason, ob.requested_by, p_by, v_counts);
  return v_counts;
end $$;
do $$ declare f text; begin foreach f in array array['request_org_offboarding(uuid,text,uuid,int)','cancel_org_offboarding(uuid,uuid)','confirm_org_export(uuid)','purge_org(uuid,uuid,text)'] loop
  execute format('revoke execute on function public.%s from public, anon, authenticated', f); execute format('grant execute on function public.%s to service_role', f); end loop; end $$;

-- ══ 4. Email log + webhook refs ══
create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  to_email text not null, subject text not null, kind text,
  status text not null check (status in ('sent','failed')), error text,
  org_id uuid, created_at timestamptz not null default now()
);
create index if not exists email_log_created_idx on public.email_log (created_at desc);
alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
create or replace function public.prune_email_log(p_days int default 90) returns int language sql security definer set search_path = public as $$
  with d as (delete from email_log where created_at < now() - make_interval(days => p_days) returning 1) select count(*)::int from d
$$;
revoke execute on function public.prune_email_log(int) from public, anon, authenticated;
grant execute on function public.prune_email_log(int) to service_role;

alter table public.payment_webhook_events add column if not exists ref jsonb;
create or replace function public.set_webhook_event_ref(p_provider text, p_event_id text, p_ref jsonb) returns void language sql security definer set search_path = public as $$
  update payment_webhook_events set ref = p_ref where provider = p_provider and event_id = p_event_id
$$;
revoke execute on function public.set_webhook_event_ref(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.set_webhook_event_ref(text,text,jsonb) to service_role;

-- (Tenant-visible support-access log is read by the ERP server with the service role after an is_admin() check:
--  rls_audit forbids any tenant-callable SECURITY DEFINER function from reading break_glass_grants.)
