-- One server-side provisioning path for self-serve website signups, mirroring create_organisation():
-- organisation + trial on the real billing engine (org_subscriptions) + first branch + owner profile
-- (+ the website's organization_members row). Service role only: the marketing site calls it after Supabase
-- Auth has created the (unconfirmed) user, so the owner can sign in to the ERP as soon as they verify email.
create or replace function public.provision_self_serve_org(p_user uuid, p_name text, p_email text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_br uuid; v_plan uuid; v_days int; v_end timestamptz; v_name text := trim(coalesce(p_name, ''));
begin
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then raise exception 'Unknown user'; end if;
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Business name must be 2-120 characters'; end if;
  if exists (select 1 from profiles where id = p_user and org_id is not null and is_approved) then raise exception 'This account already belongs to an organisation'; end if;

  insert into organizations (name, business_email, created_by) values (v_name, nullif(trim(p_email), ''), p_user) returning id into v_org;

  select id, trial_days into v_plan, v_days from billing_plans where is_public and active order by display_order limit 1;
  if v_plan is null then select id, trial_days into v_plan, v_days from billing_plans order by display_order limit 1; end if;
  if v_plan is not null then
    v_end := now() + make_interval(days => coalesce(nullif(v_days, 0), 14));
    insert into org_subscriptions (org_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, auto_renew)
      values (v_org, v_plan, 'trialing', v_end, now(), v_end, true);
    insert into subscription_events (org_id, event_type, payload, actor_id)
      values (v_org, 'subscription.trial_started', jsonb_build_object('plan_id', v_plan, 'trial_days', coalesce(v_days, 14), 'source', 'website_signup'), p_user);
    update organizations set trial_ends_at = v_end where id = v_org;
  end if;

  insert into branches (org_id, code, name) values (v_org, 'HQ', 'Main Branch') returning id into v_br;
  insert into profiles (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
    values (p_user, v_org, coalesce((select nullif(trim(raw_user_meta_data->>'full_name'), '') from auth.users where id = p_user), v_name), 'owner', v_br, true, false)
    on conflict (id) do update set org_id = v_org, role_key = 'owner', branch_id = v_br, is_approved = true, deactivated = false;
  insert into organization_members (org_id, user_id, role) values (v_org, p_user, 'owner') on conflict do nothing;
  return v_org;
end $$;
revoke all on function public.provision_self_serve_org(uuid, text, text) from public, anon, authenticated;
grant execute on function public.provision_self_serve_org(uuid, text, text) to service_role;
