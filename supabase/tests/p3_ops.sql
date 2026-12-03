\set ON_ERROR_STOP on
create temp table _r(n text, ok boolean); grant all on _r to public;
create or replace function pg_temp.ok(n text, b boolean) returns void language plpgsql as $$ begin insert into _r values (n,b); if not b then raise exception 'FAIL: %', n; end if; end $$;
create or replace function pg_temp.fails(n text, sql text) returns void language plpgsql as $$ begin begin execute sql; exception when others then insert into _r values (n,true); return; end; raise exception 'FAIL (no error): %', n; end $$;
\i supabase/tests/rbac_role_fixtures.sql
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', u::text, false);
  perform set_config('request.jwt.claim.role', 'authenticated', false);
end $$;
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
insert into lens_packages (org_id, code, name, design, base_price) select org_a, 'SVT2', 'SV', 'single_vision', 500 from _rbac;
create or replace function pg_temp.mklab(p_od numeric, p_os numeric) returns uuid language sql as $$
  insert into lab_orders (org_id, branch_id, sale_id, customer_id, lens_package_id, lens_desc, od_sph, od_cyl, od_axis, os_sph, os_cyl, os_axis)
  select org_a, branch_east, sale_id, customer_id, (select id from lens_packages where code='SVT2'), 'SV', p_od, 0, 0, p_os, 0, 0 from _rbac returning id $$;
-- stock only for -1.00 (x2)
select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT2'),null,-1.00,0,0,0,2,'opening');
select pg_temp.mklab(-1.00,-1.00) as a \gset
select pg_temp.ok('full reserve auto-receives', (select status='received' and power_stock_state='reserved' from lab_orders where id=:'a'));
select pg_temp.ok('stock reserved', (select qty=2 and reserved=2 from lens_power_stock where sph=-1.00));
select pg_temp.mklab(-1.00,-2.00) as b \gset
select pg_temp.ok('no stock → to_buy', (select status='to_buy' and power_stock_state='none' from lab_orders where id=:'b'));
-- edging consumes
update lab_orders set status='edging' where id=:'a';
select pg_temp.ok('consumed on edging', (select qty=0 and reserved=0 from lens_power_stock where sph=-1.00) and (select power_stock_state='consumed' from lab_orders where id=:'a'));
-- cancel releases
select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT2'),null,-1.00,0,0,0,2,'purchase');
select pg_temp.ok('new stock fills waiting order partially', (select power_stock_state='partial' from lab_orders where id=:'b'));
update lab_orders set status='cancelled' where id=:'b';
select pg_temp.ok('cancel releases reservation', (select reserved=0 and qty=2 from lens_power_stock where sph=-1.00) and (select power_stock_state='released' from lab_orders where id=:'b'));
-- waiting order filled by arriving stock
select pg_temp.mklab(-3.00,null) as c \gset
select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT2'),null,-3.00,0,0,0,1,'purchase');
select pg_temp.ok('arriving stock allocates oldest waiting', (select status='received' from lab_orders where id=:'c'));
select pg_temp.ok('shortfall view empty of served', (select count(*)=0 from lab_power_shortfalls where lab_order_id=:'c'));
select 'p3_ops ok: ' || count(*) from _r;
