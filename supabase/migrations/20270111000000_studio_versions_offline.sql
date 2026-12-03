-- Website Studio: drafts, version history (change log) and rollback for site_pages; offline-queue audit hardening.

-- Drafts live in their own admin-only table: site_pages is readable by anon, so a draft column there would leak unpublished content.
create table if not exists public.site_page_drafts (
  page_id uuid primary key references public.site_pages(id) on delete cascade,
  org_id uuid not null default public.current_org() references public.organizations(id),
  draft jsonb not null,
  saved_by uuid default auth.uid(),
  saved_at timestamptz not null default now()
);
alter table public.site_page_drafts enable row level security;
create policy spd_admin on public.site_page_drafts for all to authenticated
  using (org_id = public.current_org() and public.is_admin()) with check (org_id = public.current_org() and public.is_admin());
revoke all on public.site_page_drafts from anon;
grant select, insert, update, delete on public.site_page_drafts to authenticated;

create table if not exists public.site_page_revisions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  page_id uuid not null references public.site_pages(id) on delete cascade,
  action text not null check (action in ('edit','publish','rollback','visibility')),
  title text not null, subtitle text, hero_image text, body jsonb not null,
  is_active boolean not null, show_in_nav boolean not null,
  actor uuid, created_at timestamptz not null default now()
);
create index if not exists spr_page_idx on public.site_page_revisions (page_id, created_at desc);
alter table public.site_page_revisions enable row level security;
create policy spr_admin_read on public.site_page_revisions for select to authenticated using (org_id = public.current_org() and public.is_admin());
revoke all on public.site_page_revisions from anon, authenticated;
grant select on public.site_page_revisions to authenticated;   -- writes only via the trigger below

-- Every content change is snapshotted (state AFTER the change). Context flag lets publish/rollback label their own revision.
create or replace function public.trg_site_page_revision() returns trigger language plpgsql security definer set search_path = public as $$
declare v_action text := coalesce(nullif(current_setting('app.site_page_action', true), ''), 'edit');
begin
  if (new.title, new.subtitle, new.hero_image, new.body, new.is_active, new.show_in_nav) is not distinct from (old.title, old.subtitle, old.hero_image, old.body, old.is_active, old.show_in_nav) then return null; end if;
  if v_action = 'edit' and (new.title, new.subtitle, new.hero_image, new.body, new.show_in_nav) is not distinct from (old.title, old.subtitle, old.hero_image, old.body, old.show_in_nav) then v_action := 'visibility'; end if;
  insert into site_page_revisions(org_id, page_id, action, title, subtitle, hero_image, body, is_active, show_in_nav, actor)
    values (new.org_id, new.id, v_action, new.title, new.subtitle, new.hero_image, new.body, new.is_active, new.show_in_nav, auth.uid());
  delete from site_page_revisions where page_id = new.id and id not in (select id from site_page_revisions where page_id = new.id order by created_at desc limit 50);
  return null;
end $$;
revoke execute on function public.trg_site_page_revision() from public, anon, authenticated;
drop trigger if exists trg_site_page_revision on public.site_pages;
create trigger trg_site_page_revision after update on public.site_pages for each row execute function public.trg_site_page_revision();

-- Save (replace) the pending draft for a page. Draft carries only editable content fields.
create or replace function public.save_page_draft(p_page uuid, p_draft jsonb) returns void
language plpgsql set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can edit the website' using errcode = '42501'; end if;
  if jsonb_typeof(p_draft) <> 'object' or coalesce(trim(p_draft->>'title'),'') = '' then raise exception 'A draft needs a title'; end if;
  if not exists (select 1 from site_pages where id = p_page and org_id = public.current_org()) then raise exception 'Page not found'; end if;
  insert into site_page_drafts(page_id, org_id, draft) values (p_page, public.current_org(), p_draft)
    on conflict (page_id) do update set draft = excluded.draft, saved_by = auth.uid(), saved_at = now();
end $$;

create or replace function public.discard_page_draft(p_page uuid) returns void language plpgsql set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only admins can edit the website' using errcode = '42501'; end if;
  delete from site_page_drafts where page_id = p_page and org_id = public.current_org();
end $$;

-- Publish the draft: applies it to the live page (one revision labelled 'publish') and removes the draft.
create or replace function public.publish_page_draft(p_page uuid) returns void language plpgsql set search_path = public as $$
declare d jsonb;
begin
  if not public.is_admin() then raise exception 'Only admins can edit the website' using errcode = '42501'; end if;
  select draft into d from site_page_drafts where page_id = p_page and org_id = public.current_org() for update;
  if d is null then raise exception 'There is no draft to publish'; end if;
  perform set_config('app.site_page_action', 'publish', true);
  update site_pages set title = d->>'title', subtitle = nullif(d->>'subtitle',''), hero_image = nullif(d->>'hero_image',''),
         body = coalesce(d->'body', body), is_active = coalesce((d->>'is_active')::boolean, is_active), show_in_nav = coalesce((d->>'show_in_nav')::boolean, show_in_nav)
   where id = p_page and org_id = public.current_org();
  delete from site_page_drafts where page_id = p_page;
end $$;

-- Roll the live page back to an earlier revision (recorded as a new revision, so a rollback can itself be undone).
create or replace function public.rollback_page(p_revision uuid) returns void language plpgsql set search_path = public as $$
declare r site_page_revisions%rowtype;
begin
  if not public.is_admin() then raise exception 'Only admins can edit the website' using errcode = '42501'; end if;
  select * into r from site_page_revisions where id = p_revision and org_id = public.current_org();
  if not found then raise exception 'Revision not found'; end if;
  perform set_config('app.site_page_action', 'rollback', true);
  update site_pages set title = r.title, subtitle = r.subtitle, hero_image = r.hero_image, body = r.body, is_active = r.is_active, show_in_nav = r.show_in_nav
   where id = r.page_id and org_id = public.current_org();
end $$;
do $$ declare f text; begin foreach f in array array['save_page_draft(uuid,jsonb)','discard_page_draft(uuid)','publish_page_draft(uuid)','rollback_page(uuid)'] loop
  execute format('revoke execute on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop; end $$;
