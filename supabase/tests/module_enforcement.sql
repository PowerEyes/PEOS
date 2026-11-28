-- Phase 3 module enforcement checks. Run against a scratch DB with all
-- migrations applied, including 20270103000000_phase3_module_enforcement.sql:
--   psql -v ON_ERROR_STOP=1 -f module_enforcement.sql
-- Everything runs in one transaction and is rolled back.

begin;

create or replace function pg_temp.expect_error(sql text, pattern text, label text)
returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL: % did not raise', label;
exception when others then
  if sqlerrm not ilike '%' || pattern || '%' then
    raise exception 'FAIL: % raised %, expected %', label, sqlerrm, pattern;
  end if;
  raise notice 'ok   %', label;
end $$;

create or replace function pg_temp.expect_ok(sql text, label text)
returns void language plpgsql as $$
begin
  execute sql;
  raise notice 'ok   %', label;
exception when others then
  raise exception 'FAIL: % raised %', label, sqlerrm;
end $$;

do $$
declare
  v_org uuid := '22222222-2222-4222-8222-222222222222'::uuid;
  v_user uuid := '33333333-3333-4333-8333-333333333333'::uuid;
begin
  if to_regprocedure('public.assert_module_enabled(text)') is null then
    raise exception 'FAIL: public.assert_module_enabled(text) is missing';
  end if;
  raise notice 'ok   module guard function exists';

  insert into public.organizations (id, name) values (v_org, 'Module enforcement test');
  insert into public.profiles (id, org_id, role_key, is_approved, deactivated)
    values (v_user, v_org, 'owner', true, false);

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated', 'org_id', v_org)::text, true);

  -- Missing key is fail-open so a fresh org is not bricked and owners can
  -- still reach the settings catalog.
  perform pg_temp.expect_ok($q$select public.assert_module_enabled('sales')$q$,
    'missing module setting fails open');

  insert into public.org_settings (org_id, key, value)
    values (v_org, 'module.sales', 'false'::jsonb);
  perform pg_temp.expect_error($q$select public.assert_module_enabled('sales')$q$,
    'disabled', 'explicit boolean false blocks the module');

  update public.org_settings set value = '"false"'::jsonb
   where org_id = v_org and key = 'module.sales';
  perform pg_temp.expect_error($q$select public.assert_module_enabled('sales')$q$,
    'disabled', 'legacy string false blocks the module');

  update public.org_settings set value = '"true"'::jsonb
   where org_id = v_org and key = 'module.sales';
  perform pg_temp.expect_ok($q$select public.assert_module_enabled('sales')$q$,
    'explicit string true re-enables the module');

  -- Unknown keys must never close a route.
  perform pg_temp.expect_ok($q$select public.assert_module_enabled('not_in_registry')$q$,
    'unknown module key fails open');
end $$;

rollback;
