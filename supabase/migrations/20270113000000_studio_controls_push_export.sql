-- Studio controls (SEO, blog delete), push notifications, tenant data-export log.

-- ══ 1. SEO ══
create table if not exists public.site_seo (
  org_id uuid primary key default public.current_org() references public.organizations(id),
  site_title text, site_description text, og_image text, noindex boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.site_seo enable row level security;
create policy site_seo_public on public.site_seo for select to anon, authenticated using (org_id = public.request_org());
create policy site_seo_ins on public.site_seo for insert to authenticated with check (org_id = public.current_org() and public.is_admin());
create policy site_seo_upd on public.site_seo for update to authenticated using (org_id = public.current_org() and public.is_admin()) with check (org_id = public.current_org());
grant select on public.site_seo to anon, authenticated; grant insert, update on public.site_seo to authenticated;
alter table public.site_pages add column if not exists seo_title text, add column if not exists seo_description text, add column if not exists og_image text;
alter table public.blog_posts add column if not exists seo_title text, add column if not exists seo_description text;
do $$ begin
  if not exists (select 1 from pg_policies where tablename='blog_posts' and policyname='blog_delete') then
    create policy blog_delete on public.blog_posts for delete to authenticated using (org_id = public.current_org() and public.is_admin());
  end if;
end $$;
grant delete on public.blog_posts to authenticated;

-- ══ 2. Push notifications ══
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  endpoint text not null unique, p256dh text not null, auth text not null,
  user_agent text, created_at timestamptz not null default now(), last_ok_at timestamptz
);
create index if not exists push_sub_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy push_sub_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid() and org_id = public.current_org()) with check (user_id = auth.uid() and org_id = public.current_org());
revoke all on public.push_subscriptions from anon; grant select, insert, delete on public.push_subscriptions to authenticated;

create table if not exists public.push_outbox (
  id bigserial primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null, title text not null, body text, url text,
  created_at timestamptz not null default now(), sent_at timestamptz, attempts int not null default 0, error text
);
create index if not exists push_outbox_pending_idx on public.push_outbox (id) where sent_at is null;
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

-- Queue a notification (internal; only triggers/definer code call it). Skips users who turned push off.
create or replace function public.enqueue_push(p_org uuid, p_user uuid, p_title text, p_body text, p_url text) returns void
language sql security definer set search_path = public as $$
  insert into push_outbox(org_id, user_id, title, body, url)
  select p_org, p_user, left(p_title, 120), left(p_body, 240), p_url
   where exists (select 1 from push_subscriptions where user_id = p_user and org_id = p_org)
$$;
revoke execute on function public.enqueue_push(uuid,uuid,text,text,text) from public, anon, authenticated;

create or replace function public.trg_push_task() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee is not null and new.assignee is distinct from coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000') and (tg_op = 'INSERT' or new.assignee is distinct from old.assignee) and new.status not in ('done','cancelled') then
    perform public.enqueue_push(new.org_id, new.assignee, 'New task: ' || new.title, new.detail, '/tasks');
  end if;
  return null;
end $$;
revoke execute on function public.trg_push_task() from public, anon, authenticated;
drop trigger if exists trg_push_task on public.tasks;
create trigger trg_push_task after insert or update of assignee on public.tasks for each row execute function public.trg_push_task();

create or replace function public.trg_push_lab_ready() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if new.status = 'ready' and old.status is distinct from 'ready' then
    for u in select id from profiles where org_id = new.org_id and is_approved and not coalesce(deactivated,false)
                and (branch_id = new.branch_id or role_key in ('owner','admin')) and role_key in ('owner','admin','branch_manager','cashier','sales_executive') loop
      perform public.enqueue_push(new.org_id, u, 'Lab order ready: ' || new.code, 'Ready for hand-over', '/workshop');
    end loop;
  end if;
  return null;
end $$;
revoke execute on function public.trg_push_lab_ready() from public, anon, authenticated;
drop trigger if exists trg_push_lab_ready on public.lab_orders;
create trigger trg_push_lab_ready after update of status on public.lab_orders for each row execute function public.trg_push_lab_ready();

-- Delivery worker (service role): claim a batch, report results, drop dead endpoints, prune.
create or replace function public.claim_push_batch(p_limit int default 100) returns table (id bigint, user_id uuid, title text, body text, url text, endpoint text, p256dh text, auth text, sub_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with c as (select o.id from push_outbox o where o.sent_at is null and o.attempts < 3 order by o.id limit p_limit for update skip locked),
       u as (update push_outbox o set attempts = o.attempts + 1 from c where o.id = c.id returning o.*)
  select u.id, u.user_id, u.title, u.body, u.url, s.endpoint, s.p256dh, s.auth, s.id from u join push_subscriptions s on s.user_id = u.user_id and s.org_id = u.org_id;
end $$;
create or replace function public.finish_push(p_id bigint, p_ok boolean, p_error text default null) returns void language sql security definer set search_path = public as $$
  update push_outbox set sent_at = case when p_ok then now() else sent_at end, error = case when p_ok then null else left(p_error, 200) end where id = p_id
$$;
create or replace function public.drop_push_subscription(p_sub uuid) returns void language sql security definer set search_path = public as $$ delete from push_subscriptions where id = p_sub $$;
create or replace function public.prune_push_outbox() returns int language sql security definer set search_path = public as $$
  with d as (delete from push_outbox where created_at < now() - interval '7 days' returning 1) select count(*)::int from d
$$;
do $$ declare f text; begin foreach f in array array['claim_push_batch(int)','finish_push(bigint,boolean,text)','drop_push_subscription(uuid)','prune_push_outbox()'] loop
  execute format('revoke execute on function public.%s from public, anon, authenticated', f); execute format('grant execute on function public.%s to service_role', f); end loop; end $$;

-- ══ 3. Tenant data-export log ══
create table if not exists public.data_export_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid, tables int, row_count bigint, created_at timestamptz not null default now()
);
alter table public.data_export_log enable row level security;
create policy data_export_log_read on public.data_export_log for select to authenticated using (org_id = public.current_org() and public.is_admin());
revoke all on public.data_export_log from anon, authenticated; grant select on public.data_export_log to authenticated;

-- Backups / exports must never include delivery secrets (push endpoints + keys) or the transient outbox.
create or replace function public.backup_tables() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(c.table_name order by c.table_name), '{}') from information_schema.columns c join information_schema.tables t
    on t.table_schema = c.table_schema and t.table_name = c.table_name
  where c.table_schema = 'public' and c.column_name = 'org_id' and t.table_type = 'BASE TABLE'
    and c.table_name not in ('integration_secrets', 'backup_runs', 'push_subscriptions', 'push_outbox') $$;
