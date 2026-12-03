-- Platform-console company registration: organisation + trial on the billing engine + first branch + owner invitation
-- (the owner claims it on first sign-in via claim_invitation). Service role only.
create or replace function public.provision_org_for_owner(p_name text, p_owner_email text, p_legal_name text default null, p_phone text default null, p_actor uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_br uuid; v_plan uuid; v_days int; v_end timestamptz; v_email text := lower(trim(coalesce(p_owner_email, '')));
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Company name is required'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'A valid owner email is required'; end if;
  insert into organizations (name, legal_name, business_email, business_phone, created_by)
    values (trim(p_name), nullif(trim(p_legal_name), ''), v_email, nullif(trim(p_phone), ''), p_actor) returning id into v_org;
  select id, trial_days into v_plan, v_days from billing_plans where is_public and active order by display_order limit 1;
  if v_plan is null then select id, trial_days into v_plan, v_days from billing_plans order by display_order limit 1; end if;
  if v_plan is not null then
    v_end := now() + make_interval(days => coalesce(nullif(v_days, 0), 14));
    insert into org_subscriptions (org_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, auto_renew)
      values (v_org, v_plan, 'trialing', v_end, now(), v_end, true);
    insert into subscription_events (org_id, event_type, payload, actor_id)
      values (v_org, 'subscription.trial_started', jsonb_build_object('plan_id', v_plan, 'trial_days', coalesce(v_days, 14), 'source', 'platform_console'), p_actor);
    update organizations set trial_ends_at = v_end where id = v_org;
  end if;
  insert into branches (org_id, code, name) values (v_org, 'HQ', 'Main Branch') returning id into v_br;
  insert into staff_invitations (org_id, email, role_key, branch_id, expires_at) values (v_org, v_email, 'owner', v_br, now() + interval '14 days');
  return v_org;
end $$;
revoke all on function public.provision_org_for_owner(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.provision_org_for_owner(text, text, text, text, uuid) to service_role;
