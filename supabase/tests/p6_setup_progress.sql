\set ON_ERROR_STOP on
create temp table _r(n text, ok boolean); grant all on _r to public;
create or replace function pg_temp.ok(n text, b boolean) returns void language plpgsql as $$ begin insert into _r values (n,b); if not b then raise exception 'FAIL: %', n; end if; end $$;
\i supabase/tests/rbac_role_fixtures.sql
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', u::text, false); perform set_config('request.jwt.claim.role', 'authenticated', false);
end $$;
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
select pg_temp.ok('eight steps', (select count(*)=8 from setup_progress()));
select pg_temp.ok('sale step reflects data', (select done from setup_progress() where step_key='first_sale') = exists(select 1 from sales));
select pg_temp.ok('branch step done', (select done from setup_progress() where step_key='branch'));
select pg_temp.as_user(pg_temp.rbac_uid('org2_owner'));
select pg_temp.ok('other org sees only its own data', (select done from setup_progress() where step_key='first_sale') = exists(select 1 from sales where org_id = public.current_org()));
select 'p6 ok: ' || count(*) from _r;
