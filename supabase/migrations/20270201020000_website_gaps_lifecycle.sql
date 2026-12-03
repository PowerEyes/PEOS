-- Website gap block: trial lifecycle emails, automatic expiry, read-only enforcement.
-- Applied directly with scripts/apply-one-migration.mjs because this project has
-- duplicate legacy migration prefixes and an unpopulated migration ledger.

alter table public.org_subscriptions
  add column if not exists trial_reminder_sent_at timestamptz,
  add column if not exists trial_expired_notice_sent_at timestamptz;

-- Trial rows that passed their end date stop granting write access. Reads and
-- billing remain available so the customer can renew. Service-role only: the
-- cron route signs its request with CRON_SECRET before calling this.
create or replace function public.expire_trials()
returns jsonb
language plpgsql
security definer
set search_path = 'public'
as $function$
declare
  v_sub record;
  v_count integer := 0;
begin
  for v_sub in
    select id, org_id
      from public.org_subscriptions
     where status = 'trialing'
       and trial_ends_at is not null
       and trial_ends_at < now()
  loop
    update public.org_subscriptions
       set status = 'expired',
           dunning_stage = 'none',
           updated_at = now()
     where id = v_sub.id;

    insert into public.subscription_events (org_id, event_type, payload)
    values (
      v_sub.org_id,
      'subscription.trial_expired',
      jsonb_build_object('subscription_id', v_sub.id, 'reason', 'trial_window_ended')
    );

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'expired', v_count);
end
$function$;

revoke all on function public.expire_trials() from public, anon, authenticated;
grant execute on function public.expire_trials() to service_role;

-- Turn the existing rollout knob on: once a trial is expired (or suspended),
-- writes are refused by the shared entitlement guard instead of only logged.
update public.platform_settings
   set value = '"enforce"'::jsonb,
       updated_at = now()
 where key = 'entitlement_enforcement';
