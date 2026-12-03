-- CRM/support extras: tags, canned responses, CSAT and private attachments.
-- Metadata lives in public tables; attachment bytes live in a private Storage
-- bucket under <org_id>/<ticket_id>/<generated-name>. No tenant seed data.

-- ── Tags ─────────────────────────────────────────────────────────────────────
alter table public.saas_leads
  add column if not exists tags text[] not null default '{}';
alter table public.support_tickets
  add column if not exists tags text[] not null default '{}';

create index if not exists saas_leads_tags_gin on public.saas_leads using gin (tags);
create index if not exists support_tickets_tags_gin on public.support_tickets using gin (tags);

-- ── Canned responses ─────────────────────────────────────────────────────────
create table if not exists public.canned_responses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint canned_responses_title_not_blank check (length(trim(title)) > 0),
  constraint canned_responses_body_not_blank check (length(trim(body)) > 0)
);

create unique index if not exists canned_responses_title_key
  on public.canned_responses (lower(trim(title))) where is_active;

-- ── CSAT ─────────────────────────────────────────────────────────────────────
create table if not exists public.support_ticket_csat (
  ticket_id uuid primary key references public.support_tickets(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  rating smallint not null,
  comment text,
  created_at timestamptz not null default now(),
  constraint support_ticket_csat_rating_chk check (rating between 1 and 5)
);
create index if not exists support_ticket_csat_org_idx on public.support_ticket_csat (org_id, created_at desc);

-- ── Attachment metadata ──────────────────────────────────────────────────────
create table if not exists public.support_attachments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  content_type text,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists support_attachments_ticket_idx on public.support_attachments (ticket_id, created_at);

-- ── Private Storage bucket ───────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-attachments',
  'support-attachments',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ── Least privilege ──────────────────────────────────────────────────────────
alter table public.canned_responses enable row level security;
alter table public.support_ticket_csat enable row level security;
alter table public.support_attachments enable row level security;

revoke all on public.canned_responses from anon, authenticated;
revoke all on public.support_ticket_csat from anon, authenticated;
revoke all on public.support_attachments from anon, authenticated;
grant all on public.canned_responses to service_role;
grant all on public.support_ticket_csat to service_role;
grant all on public.support_attachments to service_role;

comment on column public.saas_leads.tags is 'Platform-managed CRM labels.';
comment on column public.support_tickets.tags is 'Platform-managed support labels.';
comment on table public.canned_responses is 'Reusable support reply text managed by platform staff.';
comment on table public.support_ticket_csat is 'One customer satisfaction response per resolved ticket.';
comment on table public.support_attachments is 'Metadata for files stored in the private support-attachments bucket.';
