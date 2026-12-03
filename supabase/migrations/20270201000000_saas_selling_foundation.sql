-- 20270201000000_saas_selling_foundation.sql
-- Makes the SaaS website sellable on the canonical billing engine.
--   * activates the public plan catalogue and adds annual variants
--   * links Razorpay orders to GST invoices with short-lived checkout signatures
--   * adds trial / dunning / cancellation lifecycle state
--   * adds privileged settlement helpers for cancellation, resume and failed payments
--
-- No seed data is inserted. Plans are catalogue rows required by the product, not tenant data.

-- 1. Plan grouping so monthly and annual rows render as one plan card on /pricing.
alter table public.billing_plans
  add column if not exists plan_group text;

update public.billing_plans
   set plan_group = regexp_replace(code, '_yearly$', '')
 where plan_group is null;

-- 2. Annual catalogue. Prices are GST-inclusive minor units (paise).
insert into public.billing_plans
  (code, name, active, price_minor, currency, "interval", trial_days, grace_days,
   max_branches, max_employees, max_customers, storage_mb, features,
   display_order, is_public, plan_group)
values
  ('starter_yearly', 'Starter Annual', true, 999000, 'INR', 'year', 14, 7,
   1, 5, 1000, 500,
   '{"pos":true,"prescriptions":true,"lab":"basic","lpims":"basic","finance":"basic","multi_branch_reports":false,"api_integrations":false,"priority_support":false}'::jsonb,
   1, true, 'starter'),
  ('growth_yearly', 'Growth Annual', true, 2499000, 'INR', 'year', 14, 7,
   5, 25, 10000, 2000,
   '{"pos":true,"prescriptions":true,"lab":"advanced","lpims":"advanced","finance":"advanced","multi_branch_reports":true,"api_integrations":"limited","priority_support":false}'::jsonb,
   2, true, 'growth'),
  ('enterprise_yearly', 'Enterprise Annual', true, null, 'INR', 'year', 14, 7,
   null, null, null, null,
   '{"pos":true,"prescriptions":true,"lab":"advanced","lpims":"advanced","finance":"advanced","multi_branch_reports":true,"api_integrations":"advanced","priority_support":true}'::jsonb,
   3, true, 'enterprise')
on conflict (code) do update set
  active = excluded.active,
  price_minor = excluded.price_minor,
  currency = excluded.currency,
  "interval" = excluded."interval",
  trial_days = excluded.trial_days,
  grace_days = excluded.grace_days,
  max_branches = excluded.max_branches,
  max_employees = excluded.max_employees,
  max_customers = excluded.max_customers,
  storage_mb = excluded.storage_mb,
  features = excluded.features,
  display_order = excluded.display_order,
  is_public = excluded.is_public,
  plan_group = excluded.plan_group;

-- The existing monthly catalogue shipped inactive ("until platform admin activates").
-- Self-serve selling cannot work while they are inactive.
update public.billing_plans
   set active = true, is_public = true
 where code in ('starter', 'growth', 'enterprise');

-- 3. Checkout / invoice fields.
alter table public.subscription_invoices
  add column if not exists checkout_signature text,
  add column if not exists checkout_expires_at timestamptz,
  add column if not exists billing_name text,
  add column if not exists billing_gstin text;

create unique index if not exists subscription_invoices_checkout_signature_key
  on public.subscription_invoices (checkout_signature)
  where checkout_signature is not null;

-- 4. Lifecycle state for trials, dunning and cancellation.
alter table public.org_subscriptions
  add column if not exists failed_payment_count integer not null default 0,
  add column if not exists last_payment_failed_at timestamptz,
  add column if not exists dunning_stage text not null default 'none'
    check (dunning_stage in ('none','reminder','grace','suspended','cancelled'));

-- 5. Public price list now exposes plan_group for monthly/annual grouping.
--    The return shape changed, so DROP is required before CREATE.
drop function if exists public.public_plans();
create function public.public_plans()
returns table (
  code text, name text, price_minor bigint, currency text, "interval" text,
  trial_days integer, max_branches integer, max_employees integer,
  max_customers integer, storage_mb integer, features jsonb, plan_group text
)
language sql stable security definer set search_path = public as $$
  select code, name, price_minor, currency, "interval", trial_days,
         max_branches, max_employees, max_customers, storage_mb, features,
         coalesce(plan_group, regexp_replace(code, '_yearly$', ''))
    from public.billing_plans
   where active and is_public
   order by display_order, "interval"
$$;
revoke execute on function public.public_plans() from public;
grant execute on function public.public_plans() to anon, authenticated, service_role;

-- 6. Privileged lifecycle helpers. EXECUTE is service-role only: a tenant must
-- never be able to mark its own payment failed or bypass a grace window.
create or replace function public.mark_subscription_payment_failed(
  p_org_id uuid,
  p_provider_order_id text,
  p_provider_payment_id text
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_invoice public.subscription_invoices%rowtype;
  v_sub     public.org_subscriptions%rowtype;
  v_grace   integer;
begin
  select * into v_invoice
    from public.subscription_invoices
   where provider_order_id = p_provider_order_id
   limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'invoice_not_found');
  end if;
  if p_org_id is not null and v_invoice.org_id <> p_org_id then
    return jsonb_build_object('ok', false, 'reason', 'wrong_org');
  end if;
  if v_invoice.status = 'paid' then
    return jsonb_build_object('ok', true, 'already_paid', true);
  end if;

  update public.subscription_invoices
     set status = 'overdue'
   where id = v_invoice.id and status <> 'paid';

  select * into v_sub from public.org_subscriptions
   where org_id = v_invoice.org_id order by created_at desc limit 1;

  if found then
    select coalesce(grace_days, 7) into v_grace
      from public.billing_plans where id = v_sub.plan_id;

    update public.org_subscriptions
       set status = 'past_due',
           grace_ends_at = now() + (v_grace || ' days')::interval,
           failed_payment_count = failed_payment_count + 1,
           last_payment_failed_at = now(),
           dunning_stage = case when failed_payment_count + 1 >= 3 then 'suspended' else 'grace' end,
           updated_at = now()
     where id = v_sub.id;
  end if;

  insert into public.subscription_events (org_id, event_type, payload)
  values (v_invoice.org_id, 'subscription.payment_failed', jsonb_build_object(
    'invoice_id', v_invoice.id,
    'invoice_no', v_invoice.invoice_no,
    'provider_order_id', p_provider_order_id,
    'provider_payment_id', p_provider_payment_id
  ));

  return jsonb_build_object('ok', true, 'invoice_id', v_invoice.id);
end $$;

revoke execute on function public.mark_subscription_payment_failed(uuid, text, text) from public, anon, authenticated;
grant execute on function public.mark_subscription_payment_failed(uuid, text, text) to service_role;

create or replace function public.set_subscription_renewal(
  p_org_id uuid,
  p_cancel boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sub public.org_subscriptions%rowtype;
begin
  select * into v_sub from public.org_subscriptions
   where org_id = p_org_id order by created_at desc limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'subscription_not_found');
  end if;

  if p_cancel then
    update public.org_subscriptions
       set auto_renew = false,
           cancelled_at = coalesce(cancelled_at, now()),
           dunning_stage = 'cancelled',
           updated_at = now()
     where id = v_sub.id;
  else
    update public.org_subscriptions
       set auto_renew = true,
           cancelled_at = null,
           reactivated_at = now(),
           status = case when status in ('cancelled','expired','suspended') then 'active' else status end,
           grace_ends_at = null,
           dunning_stage = 'none',
           updated_at = now()
     where id = v_sub.id;
  end if;

  insert into public.subscription_events (org_id, event_type, payload)
  values (p_org_id, case when p_cancel then 'subscription.cancel_scheduled' else 'subscription.resumed' end,
          jsonb_build_object('subscription_id', v_sub.id));

  return jsonb_build_object('ok', true, 'subscription_id', v_sub.id);
end $$;

revoke execute on function public.set_subscription_renewal(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_subscription_renewal(uuid, boolean) to service_role;
