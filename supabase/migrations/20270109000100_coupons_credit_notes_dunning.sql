-- Coupons, credit notes/refunds and a longer dunning cadence for SaaS subscriptions.

-- ══ Coupons ══
create table if not exists public.billing_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z0-9_-]{3,32}$'),
  description text,
  kind text not null check (kind in ('percent','amount')),
  value bigint not null check (value > 0),             -- percent: 1..100 ; amount: minor units
  plan_codes text[],                                   -- null = any plan
  max_redemptions int check (max_redemptions is null or max_redemptions > 0),
  once_per_org boolean not null default true,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  active boolean not null default true,
  created_by uuid, created_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100)
);
create unique index if not exists billing_coupons_code_uq on public.billing_coupons (upper(code));
create table if not exists public.billing_coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.billing_coupons(id),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.subscription_invoices(id) on delete cascade,
  discount_minor bigint not null check (discount_minor > 0),
  created_at timestamptz not null default now(),
  unique (invoice_id)
);
alter table public.subscription_invoices add column if not exists discount_minor bigint not null default 0;
alter table public.billing_coupons enable row level security;
alter table public.billing_coupon_redemptions enable row level security;
revoke all on public.billing_coupons, public.billing_coupon_redemptions from anon, authenticated;
drop policy if exists coupon_red_tenant on public.billing_coupon_redemptions;
create policy coupon_red_tenant on public.billing_coupon_redemptions for select to authenticated using (org_id = public.current_org());
grant select on public.billing_coupon_redemptions to authenticated;

-- Service-role only. Returns the discount for a pre-tax plan price, or an error message.
create or replace function public.validate_coupon(p_org uuid, p_code text, p_plan_code text, p_price bigint)
returns table (coupon_id uuid, discount_minor bigint, error text)
language plpgsql stable security definer set search_path = public as $$
declare c billing_coupons%rowtype; v_used int; v_org_used int; v_disc bigint;
begin
  select * into c from billing_coupons where upper(code) = upper(trim(p_code));
  if not found or not c.active or c.valid_from > now() or (c.valid_until is not null and c.valid_until < now()) then
    return query select null::uuid, 0::bigint, 'This coupon is not valid.'::text; return; end if;
  if c.plan_codes is not null and not (p_plan_code = any (c.plan_codes)) then
    return query select null::uuid, 0::bigint, 'This coupon does not apply to the selected plan.'::text; return; end if;
  select count(*) into v_used from billing_coupon_redemptions r join subscription_invoices i on i.id = r.invoice_id where r.coupon_id = c.id and i.status <> 'void';
  if c.max_redemptions is not null and v_used >= c.max_redemptions then
    return query select null::uuid, 0::bigint, 'This coupon has been fully redeemed.'::text; return; end if;
  if c.once_per_org then
    select count(*) into v_org_used from billing_coupon_redemptions r join subscription_invoices i on i.id = r.invoice_id where r.coupon_id = c.id and r.org_id = p_org and i.status <> 'void';
    if v_org_used > 0 then return query select null::uuid, 0::bigint, 'You have already used this coupon.'::text; return; end if;
  end if;
  v_disc := case c.kind when 'percent' then (p_price * c.value) / 100 else least(c.value, p_price) end;
  if v_disc >= p_price then return query select null::uuid, 0::bigint, 'This coupon cannot cover the full price.'::text; return; end if;
  return query select c.id, v_disc, null::text;
end $$;
revoke execute on function public.validate_coupon(uuid,text,text,bigint) from public, anon, authenticated;
grant execute on function public.validate_coupon(uuid,text,text,bigint) to service_role;

-- ══ Credit notes / refunds ══
create table if not exists public.subscription_credit_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.subscription_invoices(id),
  kind text not null check (kind in ('refund','credit')),
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'requested' check (status in ('requested','processed','failed')),
  provider_refund_id text, error text,
  created_by uuid, created_at timestamptz not null default now()
);
alter table public.subscription_credit_notes enable row level security;
revoke all on public.subscription_credit_notes from anon, authenticated;
drop policy if exists credit_notes_tenant on public.subscription_credit_notes;
create policy credit_notes_tenant on public.subscription_credit_notes for select to authenticated using (org_id = public.current_org());
grant select on public.subscription_credit_notes to authenticated;

-- Never credit/refund more than the invoice total (failed attempts don't count).
create or replace function public.credit_note_cap() returns trigger language plpgsql security definer set search_path = public as $$
declare v_total bigint; v_status text; v_sum bigint;
begin
  select amount_minor, status into v_total, v_status from subscription_invoices where id = new.invoice_id for update;
  if v_status not in ('paid','credited') then raise exception 'Only a paid invoice can be credited or refunded'; end if;
  select coalesce(sum(amount_minor),0) into v_sum from subscription_credit_notes where invoice_id = new.invoice_id and status <> 'failed' and id is distinct from new.id;
  if new.status <> 'failed' and v_sum + new.amount_minor > v_total then raise exception 'Credits and refunds would exceed the invoice total (%.2f already issued)', v_sum/100.0; end if;
  return new;
end $$;
drop trigger if exists trg_credit_note_cap on public.subscription_credit_notes;
create trigger trg_credit_note_cap before insert or update of amount_minor, status on public.subscription_credit_notes for each row execute function public.credit_note_cap();

-- ══ Dunning cadence: nudges 3 and 7 days after the missed renewal, on top of the existing reminders ══
alter table public.billing_reminder_log drop constraint if exists billing_reminder_log_kind_check;
alter table public.billing_reminder_log add constraint billing_reminder_log_kind_check
  check (kind in ('trial_3d','trial_1d','trial_expired','past_due','grace_ending','past_due_d3','past_due_d7'));

create or replace function public.due_billing_reminders()
returns table (org_id uuid, org_name text, kind text, ref text, emails text[], ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with cand as (
    select s.org_id, 'trial_3d'::text kind, s.id::text ref, s.trial_ends_at ends_at from org_subscriptions s
      where s.status = 'trialing' and s.trial_ends_at > now() and s.trial_ends_at <= now() + interval '3 days'
    union all
    select s.org_id, 'trial_1d', s.id::text, s.trial_ends_at from org_subscriptions s
      where s.status = 'trialing' and s.trial_ends_at > now() and s.trial_ends_at <= now() + interval '1 day'
    union all
    select s.org_id, 'trial_expired', s.id::text, s.trial_ends_at from org_subscriptions s
      where s.status = 'expired' and s.trial_ends_at is not null and s.trial_ends_at > now() - interval '14 days'
    union all
    select s.org_id, 'past_due', s.id::text || ':' || coalesce(s.current_period_end::text,''), s.grace_ends_at from org_subscriptions s
      where s.status = 'past_due'
    union all
    select s.org_id, 'past_due_d3', s.id::text || ':' || coalesce(s.current_period_end::text,''), s.grace_ends_at from org_subscriptions s
      where s.status = 'past_due' and s.current_period_end <= now() - interval '3 days'
    union all
    select s.org_id, 'past_due_d7', s.id::text || ':' || coalesce(s.current_period_end::text,''), s.grace_ends_at from org_subscriptions s
      where s.status = 'past_due' and s.current_period_end <= now() - interval '7 days'
    union all
    select s.org_id, 'grace_ending', s.id::text || ':' || coalesce(s.grace_ends_at::text,''), s.grace_ends_at from org_subscriptions s
      where s.status = 'past_due' and s.grace_ends_at > now() and s.grace_ends_at <= now() + interval '2 days'
  )
  select c.org_id, o.name, c.kind, c.ref,
         array(select u.email from organization_members m join auth.users u on u.id = m.user_id
                where m.org_id = c.org_id and m.role = 'owner' and u.email is not null),
         c.ends_at
  from cand c join organizations o on o.id = c.org_id
  where not exists (select 1 from billing_reminder_log l where l.org_id = c.org_id and l.kind = c.kind and l.ref = c.ref)
$$;
revoke execute on function public.due_billing_reminders() from public, anon, authenticated;
grant execute on function public.due_billing_reminders() to service_role;
