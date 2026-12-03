-- Email bounce/complaint suppression. Provider webhooks and manual actions
-- write here; the durable outbox worker skips suppressed recipients.
-- No seed data is inserted.

create table if not exists public.email_suppressions (
  id uuid primary key default gen_random_uuid(),
  email text not null check (length(btrim(email)) between 3 and 254),
  reason text not null check (reason in ('bounce', 'complaint', 'unsubscribe', 'manual')),
  source text,
  provider_event_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists email_suppressions_email_key
  on public.email_suppressions (lower(email));
create index if not exists email_suppressions_created_idx
  on public.email_suppressions (created_at desc);

alter table public.email_suppressions enable row level security;
revoke all on public.email_suppressions from anon, authenticated;
grant select, insert, update, delete on public.email_suppressions to service_role;

create or replace function public.suppress_email(
  p_email text,
  p_reason text,
  p_source text default null,
  p_provider_event_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    return false;
  end if;
  if coalesce(p_reason, '') not in ('bounce', 'complaint', 'unsubscribe', 'manual') then
    return false;
  end if;

  insert into public.email_suppressions
    (email, reason, source, provider_event_id, details)
  values
    (v_email, p_reason, p_source, p_provider_event_id, coalesce(p_details, '{}'::jsonb))
  on conflict (lower(email)) do update
     set reason = excluded.reason,
         source = coalesce(excluded.source, public.email_suppressions.source),
         provider_event_id = coalesce(excluded.provider_event_id, public.email_suppressions.provider_event_id),
         details = coalesce(excluded.details, public.email_suppressions.details),
         updated_at = now();

  return true;
end $$;

create or replace function public.is_email_suppressed(p_email text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.email_suppressions s
     where lower(s.email) = lower(btrim(p_email))
  );
$$;

revoke all on function public.suppress_email(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.suppress_email(text, text, text, text, jsonb) to service_role;

revoke all on function public.is_email_suppressed(text) from public, anon, authenticated;
grant execute on function public.is_email_suppressed(text) to service_role;

comment on table public.email_suppressions is 'Recipients that must not receive transactional email.';
comment on function public.is_email_suppressed(text) is 'Case-insensitive suppression check used by the outbox worker.';
