-- 20270201010000_platform_dunning_rbac.sql
-- Next SaaS ops block: dunning lifecycle + platform staff controls.
--   * dunning timestamps/counters on org_subscriptions
--   * privileged sweep that suspends subscriptions whose grace window expired
--   * platform staff roles extended with finance/engineer
--   * per-staff MFA requirement, IP allowlist and session timeout
--
-- All helpers are service-role only. Tenant sessions must never be able to
-- suspend their own subscription or bypass a platform staff control.

-- 1. Dunning lifecycle on the canonical subscription row.
alter table public.org_subscriptions
  add column if not exists dunning_next_attempt_at timestamptz,
  add column if not exists dunning_reminders_sent integer not null default 0,
  add column if not exists dunning_last_reminder_at timestamptz,
  add column if not exists suspended_at timestamptz;

-- 2. Platform staff controls. `role` was added by the live-alignment migration;
-- platform_role remains the enforced column.
alter table public.platform_users
  add column if not exists mfa_required boolean not null default false,
  add column if not exists ip_allowlist text[] not null default '{}'::text[],
  add column if not exists session_timeout_minutes integer not null default 480;

alter table public.platform_users
  drop constraint if exists platform_users_platform_role_check;
alter table public.platform_users
  add constraint platform_users_platform_role_check
  check (platform_role in ('super_admin','support','finance','billing','engineer','read_only'));

-- Keep the legacy alias in sync for code that reads either column.
update public.platform_users set role = platform_role where role is distinct from platform_role;

-- 3. Expired-grace sweep. Auditable and idempotent: a row is only suspended once.
create or replace function public.process_expired_dunning()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sub record;
  v_count integer := 0;
begin
  for v_sub in
    select id, org_id
      from public.org_subscriptions
     where status = 'past_due'
       and grace_ends_at is not null
       and grace_ends_at < now()
       and suspended_at is null
  loop
    update public.org_subscriptions
       set status = 'suspended',
           dunning_stage = 'suspended',
           suspended_at = now(),
           updated_at = now()
     where id = v_sub.id;

    insert into public.subscription_events (org_id, event_type, payload)
    values (v_sub.org_id, 'subscription.dunning_suspended',
            jsonb_build_object('subscription_id', v_sub.id, 'reason', 'grace_window_expired'));

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'suspended', v_count);
end $$;

revoke execute on function public.process_expired_dunning() from public, anon, authenticated;
grant execute on function public.process_expired_dunning() to service_role;
