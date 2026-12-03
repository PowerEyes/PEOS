-- Trial & dunning reminder queue. The cron route reads due_billing_reminders(), emails the owners, then calls mark_billing_reminder().
create table if not exists public.billing_reminder_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('trial_3d','trial_1d','trial_expired','past_due','grace_ending')),
  ref text not null,
  sent_at timestamptz not null default now(),
  unique (org_id, kind, ref)
);
alter table public.billing_reminder_log enable row level security;
revoke all on public.billing_reminder_log from anon, authenticated;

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

create or replace function public.mark_billing_reminder(p_org uuid, p_kind text, p_ref text) returns void
language sql security definer set search_path = public as $$
  insert into billing_reminder_log(org_id, kind, ref) values (p_org, p_kind, p_ref) on conflict do nothing
$$;
revoke execute on function public.due_billing_reminders() from public, anon, authenticated;
revoke execute on function public.mark_billing_reminder(uuid,text,text) from public, anon, authenticated;
grant execute on function public.due_billing_reminders() to service_role;
grant execute on function public.mark_billing_reminder(uuid,text,text) to service_role;
