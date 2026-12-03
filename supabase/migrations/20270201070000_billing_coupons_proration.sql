-- Coupons and plan-change proration for the canonical billing path.
-- Amounts are inclusive minor units; taxable net values are stored on the
-- invoice. No coupon or redemption rows are seeded.

create table if not exists public.billing_coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text,
  -- percent stores basis points (1000 = 10%); flat stores inclusive minor units.
  discount_type text not null check (discount_type in ('percent', 'flat')),
  discount_value bigint not null,
  plan_group text,
  min_amount_minor bigint not null default 0,
  max_redemptions integer,
  redeemed_count integer not null default 0,
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_coupons_value_chk check (
    (discount_type = 'percent' and discount_value between 1 and 10000)
    or (discount_type = 'flat' and discount_value > 0)
  ),
  constraint billing_coupons_window_chk check (
    starts_at is null or ends_at is null or ends_at >= starts_at
  )
);

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.billing_coupons(id),
  org_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.subscription_invoices(id) on delete cascade,
  plan_id uuid references public.billing_plans(id),
  code text not null,
  discount_minor bigint not null check (discount_minor >= 0),
  created_at timestamptz not null default now()
);

create unique index if not exists coupon_redemptions_once_per_org
  on public.coupon_redemptions (coupon_id, org_id);
create index if not exists coupon_redemptions_invoice_idx
  on public.coupon_redemptions (invoice_id);
alter table public.subscription_invoices
  add column if not exists billing_reason text not null default 'purchase',
  add column if not exists subtotal_minor bigint not null default 0,
  add column if not exists discount_minor bigint not null default 0,
  add column if not exists credit_minor bigint not null default 0,
  add column if not exists coupon_code text,
  add column if not exists from_plan_id uuid references public.billing_plans(id),
  add column if not exists proration_days integer;

alter table public.subscription_invoices
  drop constraint if exists subscription_invoices_billing_reason_chk;
alter table public.subscription_invoices
  add constraint subscription_invoices_billing_reason_chk
  check (billing_reason in ('purchase', 'renewal', 'plan_change'));
alter table public.billing_coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
revoke all on public.billing_coupons from anon, authenticated;
revoke all on public.coupon_redemptions from anon, authenticated;
grant select, insert, update, delete on public.billing_coupons to service_role;
grant select, insert on public.coupon_redemptions to service_role;

create or replace function public.preview_coupon(
  p_code text,
  p_plan_id uuid,
  p_amount_inclusive_minor bigint
)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_coupon public.billing_coupons%rowtype;
  v_plan public.billing_plans%rowtype;
  v_discount bigint;
begin
  if p_amount_inclusive_minor is null or p_amount_inclusive_minor <= 0 then
    return jsonb_build_object('valid', false, 'reason', 'invalid_amount');
  end if;

  select * into v_coupon
    from public.billing_coupons
   where upper(code) = upper(btrim(coalesce(p_code, '')))
     and active;
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'coupon_not_found');
  end if;
  if v_coupon.starts_at is not null and v_coupon.starts_at > now() then
    return jsonb_build_object('valid', false, 'reason', 'coupon_not_started');
  end if;
  if v_coupon.ends_at is not null and v_coupon.ends_at < now() then
    return jsonb_build_object('valid', false, 'reason', 'coupon_expired');
  end if;
  if p_amount_inclusive_minor < v_coupon.min_amount_minor then
    return jsonb_build_object('valid', false, 'reason', 'minimum_not_met',
                              'min_amount_minor', v_coupon.min_amount_minor);
  end if;
  if v_coupon.max_redemptions is not null
     and v_coupon.redeemed_count >= v_coupon.max_redemptions then
    return jsonb_build_object('valid', false, 'reason', 'coupon_exhausted');
  end if;
  if v_coupon.plan_group is not null then
    select * into v_plan from public.billing_plans where id = p_plan_id;
    if not found or v_plan.plan_group is distinct from v_coupon.plan_group then
      return jsonb_build_object('valid', false, 'reason', 'plan_not_eligible');
    end if;
  end if;

  if v_coupon.discount_type = 'percent' then
    v_discount := round(p_amount_inclusive_minor::numeric
                        * v_coupon.discount_value::numeric / 10000.0)::bigint;
  else
    v_discount := least(v_coupon.discount_value, p_amount_inclusive_minor);
  end if;
  v_discount := greatest(0, least(v_discount, p_amount_inclusive_minor));

  return jsonb_build_object(
    'valid', true,
    'coupon_id', v_coupon.id,
    'code', v_coupon.code,
    'description', v_coupon.description,
    'discount_type', v_coupon.discount_type,
    'discount_minor', v_discount
  );
end $$;

create or replace function public.redeem_coupon(
  p_code text,
  p_org_id uuid,
  p_invoice_id uuid,
  p_plan_id uuid,
  p_amount_inclusive_minor bigint
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_preview jsonb;
  v_coupon_id uuid;
  v_discount bigint;
begin
  v_preview := public.preview_coupon(p_code, p_plan_id, p_amount_inclusive_minor);
  if not coalesce((v_preview ->> 'valid')::boolean, false) then
    return v_preview;
  end if;

  v_coupon_id := (v_preview ->> 'coupon_id')::uuid;
  v_discount := (v_preview ->> 'discount_minor')::bigint;

  begin
    insert into public.coupon_redemptions
      (coupon_id, org_id, invoice_id, plan_id, code, discount_minor)
    values
      (v_coupon_id, p_org_id, p_invoice_id, p_plan_id,
       v_preview ->> 'code', v_discount);
  exception when unique_violation then
    return jsonb_build_object('valid', false, 'reason', 'already_redeemed');
  end;

  update public.billing_coupons
     set redeemed_count = redeemed_count + 1, updated_at = now()
   where id = v_coupon_id;

  return v_preview || jsonb_build_object(
    'invoice_id', p_invoice_id,
    'org_id', p_org_id
  );
end $$;

create or replace function public.calculate_plan_change(
  p_org_id uuid,
  p_new_plan_id uuid,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_old record;
  v_new public.billing_plans%rowtype;
  v_old_days numeric;
  v_new_days numeric;
  v_remaining_days numeric;
  v_credit bigint;
  v_charge bigint;
  v_net bigint;
begin
  select s.*, p.price_minor as old_price_minor, p.interval as old_interval
    into v_old
    from public.org_subscriptions s
    join public.billing_plans p on p.id = s.plan_id
   where s.org_id = p_org_id
   order by s.created_at desc
   limit 1;
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'subscription_not_found');
  end if;

  select * into v_new
    from public.billing_plans
   where id = p_new_plan_id and active and coalesce(is_public, true);
  if not found then
    return jsonb_build_object('valid', false, 'reason', 'plan_not_found');
  end if;
  if v_old.plan_id = p_new_plan_id then
    return jsonb_build_object('valid', true, 'reason', 'same_plan',
                              'charge_minor', 0, 'credit_minor', 0, 'net_minor', 0,
                              'remaining_days', 0);
  end if;

  if v_old.current_period_end is null or v_old.current_period_end <= coalesce(p_now, now()) then
    return jsonb_build_object('valid', true, 'reason', 'fresh_period',
                              'charge_minor', coalesce(v_new.price_minor, 0),
                              'credit_minor', 0,
                              'net_minor', coalesce(v_new.price_minor, 0),
                              'remaining_days', 0,
                              'from_plan_id', v_old.plan_id,
                              'to_plan_id', p_new_plan_id);
  end if;
  v_old_days := case when v_old.old_interval = 'year' then 365::numeric else 30::numeric end;
  v_new_days := case when v_new.interval = 'year' then 365::numeric else 30::numeric end;
  v_remaining_days := ceil(
    extract(epoch from (v_old.current_period_end - coalesce(p_now, now()))) / 86400.0
  );
  v_remaining_days := greatest(0::numeric, least(v_remaining_days, v_old_days));

  v_credit := round((coalesce(v_old.old_price_minor, 0)::numeric / v_old_days) * v_remaining_days)::bigint;
  v_charge := round((coalesce(v_new.price_minor, 0)::numeric / v_new_days) * v_remaining_days)::bigint;
  v_net := greatest(0, v_charge - v_credit);

  return jsonb_build_object(
    'valid', true,
    'reason', 'prorated',
    'charge_minor', v_charge,
    'credit_minor', v_credit,
    'net_minor', v_net,
    'remaining_days', v_remaining_days::integer,
    'from_plan_id', v_old.plan_id,
    'to_plan_id', p_new_plan_id
  );
end $$;

create or replace function public.settle_subscription_payment(
  p_org_id uuid,
  p_invoice_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text,
  p_amount_minor bigint,
  p_provider text default 'razorpay'
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.subscription_invoices%rowtype;
  v_sub public.org_subscriptions%rowtype;
  v_plan public.billing_plans%rowtype;
  v_end timestamptz;
begin
  select * into v_invoice
    from public.subscription_invoices
   where (p_invoice_id is not null and id = p_invoice_id)
      or (p_invoice_id is null and p_provider_order_id is not null and provider_order_id = p_provider_order_id)
   limit 1;
  if not found then
    raise exception 'subscription invoice not found';
  end if;
  if p_org_id is not null and v_invoice.org_id <> p_org_id then
    raise exception 'subscription invoice belongs to another organisation';
  end if;

  if v_invoice.status = 'paid' then
    return jsonb_build_object('ok', true, 'already_paid', true,
                              'invoice_id', v_invoice.id, 'invoice_no', v_invoice.invoice_no,
                              'org_id', v_invoice.org_id);
  end if;
  begin
    insert into public.subscription_payments
      (invoice_id, org_id, provider, provider_payment_id, status, amount_minor)
    values
      (v_invoice.id, v_invoice.org_id, p_provider, p_provider_payment_id, 'succeeded', p_amount_minor);
  exception when unique_violation then
    null;
  end;

  update public.subscription_invoices
     set status = 'paid', paid_at = coalesce(paid_at, now())
   where id = v_invoice.id;

  select * into v_plan from public.billing_plans where id = v_invoice.plan_id;
  if found then
    v_end := now() + case when v_plan.interval = 'year' then interval '1 year' else interval '1 month' end;
    select * into v_sub from public.org_subscriptions
     where org_id = v_invoice.org_id
     order by created_at desc limit 1;

    if not found then
      insert into public.org_subscriptions
        (org_id, plan_id, status, provider, provider_subscription_id,
         current_period_start, current_period_end, auto_renew)
      values
        (v_invoice.org_id, v_plan.id, 'active', p_provider, p_provider_payment_id, now(), v_end, true);
    elsif coalesce(v_invoice.billing_reason, 'purchase') = 'plan_change' then
      update public.org_subscriptions
         set plan_id = v_plan.id,
             status = 'active',
             provider = p_provider,
             provider_subscription_id = p_provider_payment_id,
             current_period_start = now(),
             current_period_end = v_end,
             auto_renew = true,
             cancelled_at = null,
             grace_ends_at = null,
             dunning_stage = 'none',
             failed_payment_count = 0,
             last_payment_failed_at = null,
             reactivated_at = case when status in ('cancelled', 'expired', 'suspended')
                                   then now() else reactivated_at end,
             updated_at = now()
       where id = v_sub.id;
    else
      update public.org_subscriptions
         set plan_id = v_plan.id,
             status = 'active',
             provider = p_provider,
             provider_subscription_id = p_provider_payment_id,
             current_period_start = case when current_period_end is null or current_period_end < now()
                                         then now() else current_period_start end,
             current_period_end = greatest(coalesce(current_period_end, now()), now())
                                + case when v_plan.interval = 'year' then interval '1 year' else interval '1 month' end,
             auto_renew = true,
             cancelled_at = null,
             grace_ends_at = null,
             dunning_stage = 'none',
             failed_payment_count = 0,
             last_payment_failed_at = null,
             reactivated_at = case when status in ('cancelled', 'expired', 'suspended')
                                   then now() else reactivated_at end,
             updated_at = now()
       where id = v_sub.id;
    end if;
  end if;

  insert into public.subscription_events (org_id, event_type, payload)
  values (v_invoice.org_id, 'subscription.payment_succeeded', jsonb_build_object(
    'invoice_id', v_invoice.id,
    'invoice_no', v_invoice.invoice_no,
    'provider_order_id', v_invoice.provider_order_id,
    'provider_payment_id', p_provider_payment_id,
    'amount_minor', p_amount_minor,
    'plan_id', v_invoice.plan_id,
    'billing_reason', v_invoice.billing_reason,
    'coupon_code', v_invoice.coupon_code,
    'credit_minor', v_invoice.credit_minor,
    'discount_minor', v_invoice.discount_minor
  ));
  return jsonb_build_object('ok', true, 'already_paid', false,
                            'invoice_id', v_invoice.id, 'invoice_no', v_invoice.invoice_no,
                            'org_id', v_invoice.org_id);
end $$;

revoke all on function public.preview_coupon(text, uuid, bigint) from public, anon, authenticated;
grant execute on function public.preview_coupon(text, uuid, bigint) to service_role;

revoke all on function public.redeem_coupon(text, uuid, uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.redeem_coupon(text, uuid, uuid, uuid, bigint) to service_role;

revoke all on function public.calculate_plan_change(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.calculate_plan_change(uuid, uuid, timestamptz) to service_role;
comment on table public.billing_coupons is 'Optional checkout discounts; no rows are seeded.';
comment on table public.coupon_redemptions is 'One redemption per coupon and organisation, tied to an invoice attempt.';
comment on function public.calculate_plan_change(uuid, uuid, timestamptz) is 'Service-role proration quote from unused time on the current plan.';
