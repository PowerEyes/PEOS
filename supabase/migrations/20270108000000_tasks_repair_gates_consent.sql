-- P1: daily tasks, repair photo gates, communications consent by purpose.

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  title text not null check (length(trim(title)) > 0),
  detail text,
  assignee uuid references profiles(id),
  due_date date,
  require_evidence boolean not null default false,
  status text not null default 'open' check (status in ('open','blocked','done')),
  blocked_reason text, evidence_url text,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  completed_at timestamptz, completed_by uuid
);
create index if not exists tasks_assignee_idx on public.tasks (org_id, assignee, status, due_date);

create or replace function public.guard_task() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'blocked' and coalesce(trim(new.blocked_reason),'') = '' then raise exception 'A reason is required to block a task'; end if;
  if new.status <> 'blocked' then new.blocked_reason := null; end if;
  if new.status = 'done' then
    if new.require_evidence and coalesce(trim(new.evidence_url),'') = '' then raise exception 'This task needs evidence (a link or note) before it can be completed'; end if;
    if tg_op = 'INSERT' or old.status <> 'done' then new.completed_at := now(); new.completed_by := auth.uid(); end if;
  else new.completed_at := null; new.completed_by := null; end if;
  if tg_op = 'UPDATE' then
    -- only managers may re-assign, re-date or change what the task requires
    if (old.title, old.assignee, old.due_date, old.require_evidence) is distinct from (new.title, new.assignee, new.due_date, new.require_evidence)
       and not (public.is_manager() or public.is_admin()) then raise exception 'Only a manager can change the title, assignee, due date or evidence rule' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_task on public.tasks;
create trigger trg_guard_task before insert or update on public.tasks for each row execute function public.guard_task();

alter table public.tasks enable row level security;
drop policy if exists tasks_sel on public.tasks; drop policy if exists tasks_ins on public.tasks; drop policy if exists tasks_upd on public.tasks;
create policy tasks_sel on public.tasks for select to authenticated using (org_id = public.current_org() and (assignee = auth.uid() or created_by = auth.uid() or public.is_manager() or public.is_admin()));
create policy tasks_ins on public.tasks for insert to authenticated with check (org_id = public.current_org() and (public.is_manager() or public.is_admin() or assignee = auth.uid()));
create policy tasks_upd on public.tasks for update to authenticated using (org_id = public.current_org() and (assignee = auth.uid() or public.is_manager() or public.is_admin()))
  with check (org_id = public.current_org());
revoke delete on public.tasks from anon, authenticated;

-- Repairs: no work without an intake photo, no "ready" without proof-of-fix photo.
create or replace function public.guard_repair_photos() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'in_progress' and coalesce(array_length(new.images,1),0) = 0 then raise exception 'Add at least one intake photo before starting the repair'; end if;
    if new.status = 'ready' and coalesce(array_length(new.after_images,1),0) = 0 then raise exception 'Add a proof-of-fix photo before marking the repair ready'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_repair_photos on public.repairs;
create trigger trg_guard_repair_photos before update on public.repairs for each row execute function public.guard_repair_photos();

-- Consent per channel AND purpose; latest event wins.
alter table public.consent_events add column if not exists purpose text not null default 'transactional' check (purpose in ('transactional','reminder','marketing'));
create or replace function public.has_consent(p_customer uuid, p_channel text, p_purpose text default 'transactional') returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select opted_in from consent_events
     where customer_id = p_customer and channel = p_channel and purpose = p_purpose and org_id = public.current_org()
     order by changed_at desc, id desc limit 1), false)
$$;
grant execute on function public.has_consent(uuid,text,text) to authenticated;
