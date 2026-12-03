-- CRM + support SLA workflow. SLA clocks are database-owned so website forms,
-- platform actions and future integrations cannot accidentally skip them.
-- No tenant seed data is inserted.

-- ── Leads ────────────────────────────────────────────────────────────────────
alter table public.saas_leads
  add column if not exists priority text,
  add column if not exists source text,
  add column if not exists assigned_to uuid,
  add column if not exists sla_due_at timestamptz,
  add column if not exists first_contacted_at timestamptz,
  add column if not exists resolved_at timestamptz;

update public.saas_leads set priority = 'normal' where priority is null;
update public.saas_leads set source = 'website' where source is null;
alter table public.saas_leads alter column priority set default 'normal';
alter table public.saas_leads alter column priority set not null;
alter table public.saas_leads alter column source set default 'website';
alter table public.saas_leads alter column source set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'saas_leads_priority_chk') then
    alter table public.saas_leads add constraint saas_leads_priority_chk
      check (priority in ('low', 'normal', 'high', 'urgent'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'saas_leads_source_chk') then
    alter table public.saas_leads add constraint saas_leads_source_chk
      check (source in ('website', 'demo', 'contact', 'referral', 'manual'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'saas_leads_assigned_to_fkey') then
    alter table public.saas_leads add constraint saas_leads_assigned_to_fkey
      foreign key (assigned_to) references auth.users(id) on delete set null;
  end if;
end $$;

create or replace function public.apply_saas_lead_sla()
returns trigger language plpgsql set search_path = public as $$
declare
  target interval;
begin
  target := case coalesce(new.priority, 'normal')
    when 'urgent' then interval '1 hour'
    when 'high' then interval '4 hours'
    when 'low' then interval '72 hours'
    else interval '24 hours'
  end;
  -- Demo requests are time-sensitive regardless of the chosen priority.
  if coalesce(new.source, '') = 'demo' or lower(coalesce(new.plan_code, '')) = 'demo' then
    target := least(target, interval '2 hours');
  end if;
  new.sla_due_at := now() + target;
  return new;
end $$;

create or replace function public.touch_saas_lead_progress()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status in ('contacted', 'converted') and old.status = 'new' and new.first_contacted_at is null then
    new.first_contacted_at := now();
  end if;
  if new.status = 'converted' and new.resolved_at is null then
    new.resolved_at := now();
  end if;
  if new.status = 'new' then
    new.first_contacted_at := null;
    new.resolved_at := null;
  end if;
  return new;
end $$;

drop trigger if exists saas_leads_sla on public.saas_leads;
create trigger saas_leads_sla
  before insert or update of priority, source, plan_code on public.saas_leads
  for each row execute function public.apply_saas_lead_sla();

drop trigger if exists saas_leads_progress on public.saas_leads;
create trigger saas_leads_progress
  before update of status on public.saas_leads
  for each row execute function public.touch_saas_lead_progress();

create index if not exists saas_leads_open_sla_idx
  on public.saas_leads (sla_due_at) where status in ('new', 'contacted');

-- ── Support tickets ─────────────────────────────────────────────────────────
alter table public.support_tickets
  add column if not exists sla_due_at timestamptz,
  add column if not exists first_response_at timestamptz,
  add column if not exists resolved_at timestamptz;

create or replace function public.apply_support_ticket_sla()
returns trigger language plpgsql set search_path = public as $$
declare
  target interval;
begin
  target := case coalesce(new.priority, 'normal')
    when 'urgent' then interval '1 hour'
    when 'high' then interval '4 hours'
    when 'low' then interval '72 hours'
    else interval '24 hours'
  end;
  new.sla_due_at := now() + target;
  return new;
end $$;

create or replace function public.touch_support_ticket_status()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status in ('resolved', 'closed') and old.status not in ('resolved', 'closed') and new.resolved_at is null then
    new.resolved_at := now();
  end if;
  if new.status in ('open', 'pending') then
    new.resolved_at := null;
  end if;
  return new;
end $$;

create or replace function public.record_support_first_response()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(new.is_internal, false) = false then
    update public.support_tickets
       set first_response_at = coalesce(first_response_at, coalesce(new.created_at, now())),
           updated_at = now()
     where id = new.ticket_id and first_response_at is null;
  end if;
  return new;
end $$;

drop trigger if exists support_tickets_sla on public.support_tickets;
create trigger support_tickets_sla
  before insert or update of priority on public.support_tickets
  for each row execute function public.apply_support_ticket_sla();

drop trigger if exists support_tickets_status on public.support_tickets;
create trigger support_tickets_status
  before update of status on public.support_tickets
  for each row execute function public.touch_support_ticket_status();

drop trigger if exists support_ticket_first_response on public.support_ticket_messages;
create trigger support_ticket_first_response
  after insert on public.support_ticket_messages
  for each row execute function public.record_support_first_response();

create index if not exists support_tickets_open_sla_idx
  on public.support_tickets (sla_due_at) where status in ('open', 'pending');
create index if not exists support_ticket_messages_ticket_created_idx
  on public.support_ticket_messages (ticket_id, created_at);

comment on column public.saas_leads.sla_due_at is 'First-response target set from lead priority and source.';
comment on column public.support_tickets.sla_due_at is 'First-response target set from ticket priority.';
comment on column public.support_tickets.first_response_at is 'Timestamp of the first non-internal reply.';
