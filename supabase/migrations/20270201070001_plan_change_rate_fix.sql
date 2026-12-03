-- Corrects proration to use the plan billing interval, not the trial period.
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

comment on function public.calculate_plan_change(uuid, uuid, timestamptz) is 'Service-role proration quote using plan billing intervals and unused subscription time.';
