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
insert into lens_packages (org_id, code, name, design, base_price) select org_a, 'SVT', 'Single vision', 'single_vision', 500 from _rbac;
-- power grid
select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT'),null,-2.00,-0.50,90,0,10,'opening');
select pg_temp.ok('grid qty', (select qty=10 from lens_power_stock));
select pg_temp.fails('bad step', $$select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT'),null,-2.10,0,0,0,5,'opening')$$);
select pg_temp.fails('cyl needs axis', $$select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT'),null,-1.00,-0.75,0,0,5,'opening')$$);
select pg_temp.fails('cannot go negative', $$select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT'),null,-2.00,-0.50,90,0,-11,'sale')$$);
select reserve_power_stock((select id from lens_power_stock), 4);
select pg_temp.fails('cannot over-reserve', $$select reserve_power_stock((select id from lens_power_stock), 7)$$);
select pg_temp.fails('sale cannot eat reserved', $$select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT'),null,-2.00,-0.50,90,0,-7,'sale')$$);
select pg_temp.fails('adjustment needs note', $$select adjust_power_stock((select branch_east from _rbac),(select id from lens_packages where code='SVT'),null,-2.00,-0.50,90,0,-1,'adjustment')$$);
-- purchase requests
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
insert into purchase_requests (org_id, branch_id, title, supplier_name, lines, requested_by) select org_a, branch_east, 'Restock', 'Acme', '[{"description":"Frame","qty":10,"rate":100,"tax_pct":12}]'::jsonb, pg_temp.rbac_uid('cashier') from _rbac;
select submit_purchase_request((select id from purchase_requests));
select pg_temp.fails('cashier cannot approve', $$select decide_purchase_request((select id from purchase_requests), true, null)$$);
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
select pg_temp.fails('reject needs reason', $$select decide_purchase_request((select id from purchase_requests), false, '')$$);
select pg_temp.fails('cannot convert unapproved', $$select convert_purchase_request((select id from purchase_requests))$$);
select decide_purchase_request((select id from purchase_requests), true, 'ok');
select convert_purchase_request((select id from purchase_requests));
select pg_temp.ok('po drafted with totals', (select status='draft' and grand_total=1120 from purchase_orders where notes like 'From purchase request%'));
select pg_temp.fails('convert once', $$select convert_purchase_request((select id from purchase_requests))$$);
-- order states + partial fulfilment
update sales set status='ready', grand_total=1000, paid_total=0, payment_status='unpaid' where id=(select sale_id from _rbac);
insert into sale_lines (org_id, sale_id, line_no, line_type, description, qty, unit_price, line_total) select org_a, sale_id, 90, 'accessory', 'Case', 2, 100, 200 from _rbac;
select pg_temp.fails('unpaid cannot handover', $$select fulfil_sale_line((select id from sale_lines where line_no=90),1)$$);
select pg_temp.ok('payment state unpaid', (select payment_state='unpaid' and fulfilment_state='ready_for_handover' from sale_order_states where sale_id=(select sale_id from _rbac)));
update sales set paid_total=1000, payment_status='paid' where id=(select sale_id from _rbac);
select fulfil_sale_line((select id from sale_lines where line_no=90),1);
select pg_temp.ok('partial fulfilment', (select fulfilment_state='partial' and payment_state='paid' from sale_order_states where sale_id=(select sale_id from _rbac)));
select pg_temp.fails('over-fulfil', $$select fulfil_sale_line((select id from sale_lines where line_no=90),2)$$);
select 'p2_ops ok: ' || count(*) from _r;
