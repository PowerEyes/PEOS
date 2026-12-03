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
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
insert into site_pages(slug, kind, title, body) values ('studio-t','page','V1','{"sections":[{"heading":"a","body":"one"}]}');
create temp table _p as select id from site_pages where slug='studio-t'; grant all on _p to public;
select pg_temp.ok('no revision without change', (select count(*)=0 from site_page_revisions where page_id=(select id from _p)));
update site_pages set title='V2', body='{"sections":[{"heading":"a","body":"two"}]}' where id=(select id from _p);
select pg_temp.ok('edit logged', (select count(*)=1 and min(action)='edit' from site_page_revisions where page_id=(select id from _p)));
update site_pages set is_active=false where id=(select id from _p);
select pg_temp.ok('visibility logged', exists(select 1 from site_page_revisions where page_id=(select id from _p) and action='visibility'));
-- draft → live untouched until publish
select save_page_draft((select id from _p), '{"title":"V3 draft","subtitle":"s","body":{"sections":[]},"is_active":true,"show_in_nav":true}');
select pg_temp.ok('live page unchanged by draft', (select title='V2' and is_active=false from site_pages where id=(select id from _p)));
select publish_page_draft((select id from _p));
select pg_temp.ok('publish applies draft', (select title='V3 draft' and is_active and show_in_nav and subtitle='s' from site_pages where id=(select id from _p)));
select pg_temp.ok('publish labelled', exists(select 1 from site_page_revisions where page_id=(select id from _p) and action='publish'));
select pg_temp.ok('draft consumed', not exists(select 1 from site_page_drafts where page_id=(select id from _p)));
select pg_temp.fails('publish with no draft', format('select publish_page_draft(%L)', (select id from _p)));
-- rollback to V2 content
select rollback_page((select id from site_page_revisions where page_id=(select id from _p) and title='V2' and action='edit' order by created_at limit 1));
select pg_temp.ok('rolled back', (select title='V2' and body->'sections'->0->>'body'='two' from site_pages where id=(select id from _p)));
select pg_temp.ok('rollback is itself logged', exists(select 1 from site_page_revisions where page_id=(select id from _p) and action='rollback'));
select save_page_draft((select id from _p), '{"title":"x"}'); select discard_page_draft((select id from _p));
select pg_temp.ok('discard removes draft', not exists(select 1 from site_page_drafts where page_id=(select id from _p)));
select pg_temp.fails('draft needs title', format('select save_page_draft(%L, %L::jsonb)', (select id from _p), '{"title":" "}'));
-- non-admin cannot draft/publish/rollback or read history
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
select pg_temp.fails('cashier cannot draft', format('select save_page_draft(%L, %L::jsonb)', (select id from _p), '{"title":"hack"}'));
set role authenticated;
select pg_temp.ok('cashier sees no revisions', (select count(*)=0 from site_page_revisions));
reset role;
-- other tenant cannot touch it
select pg_temp.as_user(pg_temp.rbac_uid('org2_owner'));
select pg_temp.fails('other org cannot draft', format('select save_page_draft(%L, %L::jsonb)', (select id from _p), '{"title":"hack"}'));
set role authenticated;
select pg_temp.ok('other org sees no drafts/revisions', (select count(*)=0 from site_page_revisions where page_id=(select id from _p)) and (select count(*)=0 from site_page_drafts));
reset role;
-- anon cannot read drafts
set role anon;
select pg_temp.fails('anon cannot read drafts', 'select * from site_page_drafts');
reset role;
select 'p8 ok: ' || count(*) from _r;
