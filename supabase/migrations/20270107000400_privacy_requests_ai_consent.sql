-- P0 privacy (DPDP): data-subject requests + explicit consent before a prescription image goes to a third-party AI.
create table if not exists public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  customer_id uuid references customers(id),
  kind text not null check (kind in ('access_export','correction','erasure','consent_withdrawal','grievance')),
  details text,
  status text not null default 'open' check (status in ('open','in_review','completed','rejected')),
  decision_note text,
  requested_by uuid default auth.uid(), created_at timestamptz not null default now(),
  due_at timestamptz not null default (now() + interval '30 days'),
  resolved_by uuid, resolved_at timestamptz
);
alter table public.privacy_requests enable row level security;
drop policy if exists privacy_requests_sel on public.privacy_requests;
drop policy if exists privacy_requests_ins on public.privacy_requests;
create policy privacy_requests_sel on public.privacy_requests for select to authenticated
  using (org_id = public.current_org() and (public.is_admin() or requested_by = auth.uid()
         or customer_id in (select id from customers where org_id = public.current_org() and auth_user_id = auth.uid())));
create policy privacy_requests_ins on public.privacy_requests for insert to authenticated
  with check (org_id = public.current_org() and requested_by = auth.uid());
revoke update, delete on public.privacy_requests from anon, authenticated;

create or replace function public.resolve_privacy_request(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an owner or admin can resolve privacy requests' using errcode = '42501'; end if;
  if p_status not in ('in_review','completed','rejected') then raise exception 'Invalid status'; end if;
  if p_status in ('completed','rejected') and coalesce(trim(p_note),'') = '' then raise exception 'A decision note is required'; end if;
  update privacy_requests set status = p_status, decision_note = p_note, resolved_by = auth.uid(),
    resolved_at = case when p_status in ('completed','rejected') then now() end
   where id = p_id and org_id = public.current_org();
  if not found then raise exception 'Request not found'; end if;
end $$;
revoke execute on function public.resolve_privacy_request(uuid,text,text) from public, anon;
grant execute on function public.resolve_privacy_request(uuid,text,text) to authenticated;

-- Log of every Rx image sent to an AI provider (who consented, which provider) — no image content stored.
create table if not exists public.ai_ocr_consents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  customer_id uuid references customers(id),
  actor_id uuid default auth.uid(),
  provider text not null, consent_text_version text not null default 'v1',
  channel text not null default 'staff' check (channel in ('staff','storefront')),
  created_at timestamptz not null default now()
);
alter table public.ai_ocr_consents enable row level security;
drop policy if exists ai_ocr_consents_sel on public.ai_ocr_consents;
create policy ai_ocr_consents_sel on public.ai_ocr_consents for select to authenticated using (org_id = public.current_org() and public.is_admin());
revoke insert, update, delete on public.ai_ocr_consents from anon, authenticated;
