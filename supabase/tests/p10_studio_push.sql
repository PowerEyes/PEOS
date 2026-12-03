\set ON_ERROR_STOP on
create temp table _r(n text, ok boolean); grant all on _r to public;
create or replace function pg_temp.ok(n text, b boolean) returns void language plpgsql as $$ begin insert into _r values (n,b); if not b then raise exception 'FAIL: %', n; end if; end $$;
create or replace function pg_temp.fails(n text, sql text) returns void language plpgsql as $$ begin begin execute sql; exception when others then insert into _r values (n,true); return; end; raise exception 'FAIL (no error): %', n; end $$;
\i supabase/tests/rbac_role_fixtures.sql
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', u::text, false); perform set_config('request.jwt.claim.role', 'authenticated', false);
end $$;
-- push: only subscribed users get queued notifications
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
insert into push_subscriptions(user_id, endpoint, p256dh, auth) values (pg_temp.rbac_uid('cashier'), 'https://push.example/c1', 'k', 'a');
insert into tasks(title, assignee, branch_id) values ('Count shelf', pg_temp.rbac_uid('cashier'), (select branch_east from _rbac));
insert into tasks(title, assignee, branch_id) values ('Unsubscribed task', pg_temp.rbac_uid('branch_manager'), (select branch_east from _rbac));
select pg_temp.ok('subscribed assignee queued', (select count(*)=1 from push_outbox where user_id=pg_temp.rbac_uid('cashier') and title like 'New task:%'));
select pg_temp.ok('unsubscribed assignee not queued', (select count(*)=0 from push_outbox where user_id=pg_temp.rbac_uid('branch_manager')));
insert into tasks(title, assignee, branch_id) values ('Self task', pg_temp.rbac_uid('owner'), (select branch_east from _rbac));
select pg_temp.ok('no self-notification', (select count(*)=0 from push_outbox where title like '%Self task'));
-- worker
set role service_role;
select pg_temp.ok('claim returns the notification with endpoint', (select count(*)=1 and min(endpoint)='https://push.example/c1' from claim_push_batch(10)));
select finish_push((select id from push_outbox limit 1), false, 'boom');
select pg_temp.ok('failure kept for retry', (select sent_at is null and error='boom' and attempts=1 from push_outbox limit 1));
select finish_push((select id from push_outbox limit 1), true);
select pg_temp.ok('success marks sent', (select sent_at is not null and error is null from push_outbox limit 1));
select pg_temp.ok('sent not re-claimed', (select count(*)=0 from claim_push_batch(10)));
reset role;
set role authenticated;
select pg_temp.fails('tenants cannot read outbox', 'select * from push_outbox');
select pg_temp.fails('tenants cannot claim', 'select * from claim_push_batch(5)');
reset role;
-- own subscriptions only
select pg_temp.as_user(pg_temp.rbac_uid('branch_manager'));
set role authenticated;
select pg_temp.ok('cannot see others subscriptions', (select count(*)=0 from push_subscriptions));
reset role;
-- SEO + blog
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
insert into site_seo(site_title, site_description) values ('My Optical','Eye care');
insert into blog_posts(slug, title, status) values ('hello','Hello','draft');
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
set role authenticated;
select pg_temp.fails('non-admin cannot write SEO', $$insert into site_seo(site_title) values ('x')$$);
do $$ declare n int; begin delete from blog_posts where slug='hello'; get diagnostics n = row_count; insert into _r values ('non-admin cannot delete blog', n=0); if n<>0 then raise exception 'FAIL: non-admin deleted'; end if; end $$;
reset role;
set role anon;
select pg_temp.ok('anon can read site seo', (select count(*)>=0 from site_seo));
reset role;
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
set role authenticated;
do $$ declare n int; begin delete from blog_posts where slug='hello'; get diagnostics n = row_count; insert into _r values ('admin can delete blog', n=1); if n<>1 then raise exception 'FAIL: admin delete'; end if; end $$;
reset role;
select pg_temp.ok('exports exclude push secrets', not (backup_tables() && array['push_subscriptions','push_outbox','integration_secrets']) and 'customers' = any(backup_tables()));
select 'p10 ok: ' || count(*) from _r;
