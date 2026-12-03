-- Durable transactional email outbox.
-- The email service enqueues here synchronously and a worker delivers with
-- bounded retries and idempotency keys. No tenant seed data is inserted.

create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  recipient text not null,
  sender text not null,
  subject text not null,
  template text,
  context jsonb not null default '{}'::jsonb,
  text_body text,
  html_body text,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed', 'dead')),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  provider_message_id text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists email_outbox_due_idx
  on public.email_outbox (status, next_attempt_at, created_at)
  where status in ('pending', 'failed');

create index if not exists email_outbox_created_idx
  on public.email_outbox (created_at desc);

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
grant select, insert, update on public.email_outbox to service_role;

comment on table public.email_outbox is
  'Durable queue for transactional email with idempotency and retry state.';
comment on column public.email_outbox.idempotency_key is
  'Caller-supplied stable key; duplicate enqueues are no-ops.';
