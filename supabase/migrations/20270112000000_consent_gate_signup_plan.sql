-- Consent gate for outgoing messages, plan chosen on the pricing page carried through signup.

-- ══ 1. Consent history is now actually recorded ══
-- The customer form's WhatsApp checkbox is the shop's consent capture; every change is written to consent_events
-- (one row per purpose) so has_consent()/message_gate() have real history to read.
create or replace function public.trg_customer_consent_events() returns trigger language plpgsql security definer set search_path = public as $$
declare p text;
begin
  if tg_op = 'UPDATE' and coalesce(new.whatsapp_opt_in,false) = coalesce(old.whatsapp_opt_in,false) then return null; end if;
  if tg_op = 'INSERT' and not coalesce(new.whatsapp_opt_in,false) then return null; end if;   -- never opted in: nothing to record
  foreach p in array array['transactional','reminder','marketing'] loop
    insert into consent_events(org_id, customer_id, channel, opted_in, purpose, changed_by) values (new.org_id, new.id, 'whatsapp', coalesce(new.whatsapp_opt_in,false), p, auth.uid());
  end loop;
  return null;
end $$;
revoke execute on function public.trg_customer_consent_events() from public, anon, authenticated;
drop trigger if exists trg_customer_consent_events on public.customers;
create trigger trg_customer_consent_events after insert or update of whatsapp_opt_in on public.customers for each row execute function public.trg_customer_consent_events();

insert into public.consent_events(org_id, customer_id, channel, opted_in, purpose, changed_at)
  select c.org_id, c.id, 'whatsapp', true, p.purpose, coalesce(c.whatsapp_opt_in_at, now())
  from public.customers c cross join (values ('transactional'),('reminder'),('marketing')) p(purpose)
  where c.whatsapp_opt_in and not exists (select 1 from public.consent_events e where e.customer_id = c.id and e.channel = 'whatsapp');

-- ══ 2. The gate ══
-- transactional (order/repair/receipt updates)  → always allowed: needed to perform the service.
-- reminder (appointment, balance, Rx expiry…)    → allowed unless the customer has opted out.
-- marketing (offers, referral, birthday…)        → only with an explicit, current opt-in.
create or replace function public.message_gate(p_customer uuid, p_purpose text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_latest boolean;
begin
  if p_purpose not in ('transactional','reminder','marketing') then raise exception 'Unknown purpose'; end if;
  if not exists (select 1 from customers where id = p_customer and org_id = public.current_org()) then raise exception 'Customer not found'; end if;
  if p_purpose = 'transactional' then return 'ok'; end if;
  select opted_in into v_latest from consent_events where customer_id = p_customer and channel = 'whatsapp' and purpose = p_purpose and org_id = public.current_org() order by changed_at desc, id desc limit 1;
  if p_purpose = 'reminder' then return case when v_latest is false then 'opted_out' else 'ok' end; end if;
  return case when v_latest is true then 'ok' when v_latest is false then 'opted_out' else 'no_consent' end;
end $$;
revoke execute on function public.message_gate(uuid,text) from public, anon; grant execute on function public.message_gate(uuid,text) to authenticated;

-- ══ 3. Send log (who messaged which customer, what kind, when) ══
create table if not exists public.message_log (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references organizations(id),
  customer_id uuid not null references customers(id) on delete cascade,
  channel text not null default 'whatsapp', template_key text, purpose text not null,
  gate text not null, sent_by uuid default auth.uid(), sent_at timestamptz not null default now()
);
create index if not exists message_log_cust_idx on public.message_log (customer_id, sent_at desc);
alter table public.message_log enable row level security;
create policy message_log_read on public.message_log for select to authenticated using (org_id = public.current_org());
revoke all on public.message_log from anon, authenticated; grant select on public.message_log to authenticated;

-- The log row is written by the function after it re-runs the gate: a blocked message cannot be logged as sent.
create or replace function public.log_message_send(p_customer uuid, p_purpose text, p_template text default null) returns void
language plpgsql security definer set search_path = public as $$
declare g text := public.message_gate(p_customer, p_purpose);
begin
  if g <> 'ok' then raise exception 'Message blocked: customer consent is %', g; end if;
  insert into message_log(org_id, customer_id, template_key, purpose, gate) values (public.current_org(), p_customer, p_template, p_purpose, g);
end $$;
revoke execute on function public.log_message_send(uuid,text,text) from public, anon; grant execute on function public.log_message_send(uuid,text,text) to authenticated;

-- ══ 4. Plan chosen on the pricing page ══
drop function if exists public.provision_self_serve_org(uuid, text, text);
create or replace function public.provision_self_serve_org(p_user uuid, p_name text, p_email text, p_plan_code text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_br uuid; v_plan uuid; v_days int; v_end timestamptz; v_name text := trim(coalesce(p_name, ''));
begin
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then raise exception 'Unknown user'; end if;
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'Business name must be 2-120 characters'; end if;
  if exists (select 1 from profiles where id = p_user and org_id is not null and is_approved) then raise exception 'This account already belongs to an organisation'; end if;

  insert into organizations (name, business_email, created_by) values (v_name, nullif(trim(p_email), ''), p_user) returning id into v_org;

  -- Plan picked on the pricing page: only a public, active, priced plan may be chosen; anything else falls back to the default.
  if nullif(trim(p_plan_code), '') is not null then select id, trial_days into v_plan, v_days from billing_plans where code = trim(p_plan_code) and is_public and active and price_minor is not null; end if;
  if v_plan is null then select id, trial_days into v_plan, v_days from billing_plans where is_public and active order by display_order limit 1; end if;
  if v_plan is null then select id, trial_days into v_plan, v_days from billing_plans order by display_order limit 1; end if;
  if v_plan is not null then
    v_end := now() + make_interval(days => coalesce(nullif(v_days, 0), 14));
    insert into org_subscriptions (org_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, auto_renew)
      values (v_org, v_plan, 'trialing', v_end, now(), v_end, true);
    insert into subscription_events (org_id, event_type, payload, actor_id)
      values (v_org, 'subscription.trial_started', jsonb_build_object('plan_id', v_plan, 'trial_days', coalesce(v_days, 14), 'source', 'website_signup', 'requested_plan', nullif(trim(p_plan_code), '')), p_user);
    update organizations set trial_ends_at = v_end where id = v_org;
  end if;

  insert into branches (org_id, code, name) values (v_org, 'HQ', 'Main Branch') returning id into v_br;
  insert into profiles (id, org_id, full_name, role_key, branch_id, is_approved, deactivated)
    values (p_user, v_org, coalesce((select nullif(trim(raw_user_meta_data->>'full_name'), '') from auth.users where id = p_user), v_name), 'owner', v_br, true, false)
    on conflict (id) do update set org_id = v_org, role_key = 'owner', branch_id = v_br, is_approved = true, deactivated = false;
  insert into organization_members (org_id, user_id, role) values (v_org, p_user, 'owner') on conflict do nothing;
  return v_org;
end $$;
revoke all on function public.provision_self_serve_org(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.provision_self_serve_org(uuid, text, text, text) to service_role;
