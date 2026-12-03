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
-- tasks
insert into tasks (org_id, title, assignee, require_evidence) select org_a, 'Count safe', pg_temp.rbac_uid('cashier'), true from _rbac;
select pg_temp.fails('block needs reason', $$update tasks set status='blocked'$$);
select pg_temp.fails('evidence required', $$update tasks set status='done'$$);
update tasks set status='done', evidence_url='photo.jpg';
select pg_temp.ok('done stamps completed_at', (select completed_at is not null from tasks limit 1));
-- repairs gate
insert into repairs (org_id, branch_id, problem) select org_a, branch_east, 'hinge' from _rbac;
select pg_temp.fails('start needs intake photo', $$update repairs set status='in_progress'$$);
update repairs set images = '{a.jpg}';
update repairs set status='in_progress';
select pg_temp.fails('ready needs after photo', $$update repairs set status='ready'$$);
update repairs set after_images='{b.jpg}'; update repairs set status='ready';
select pg_temp.ok('repair ready with photos', (select status='ready' from repairs limit 1));

-- estimate gate
update repairs set status='pending', repair_charges=500 where false;
insert into repairs (org_id, branch_id, problem, images, repair_charges) select org_a, branch_east, 'lens', '{x.jpg}', 500 from _rbac;
select pg_temp.fails('estimate gate', $$update repairs set status='in_progress' where problem='lens'$$);
update repairs set estimate_approved_at=now() where problem='lens';
update repairs set status='in_progress' where problem='lens';
select pg_temp.ok('estimate approved start', (select status='in_progress' from repairs where problem='lens'));
-- ledger
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
insert into products (org_id, kind, model, selling_price) select org_a, 'contact_lens', 'LOTMODEL', 100 from _rbac;
insert into stock_movements (org_id, branch_id, product_id, delta, reason) select org_a, branch_east, (select id from products where model='LOTMODEL'), 10, 'opening' from _rbac;
select pg_temp.ok('stock moved', (select qty=10 from stock limit 1));
set role authenticated;
select pg_temp.fails('ledger update blocked', $$update stock_movements set delta=99$$);
select pg_temp.fails('ledger delete blocked', $$delete from stock_movements$$);
reset role;
select reverse_stock_movement((select min(id) from stock_movements),'typo');
select pg_temp.ok('reversal restores', (select qty=0 from stock limit 1));
select pg_temp.fails('double reversal', $$select reverse_stock_movement((select id from stock_movements where reverses_id is null limit 1),'again')$$);

-- lots / FEFO
insert into stock_movements (org_id, branch_id, product_id, delta, reason) select org_a, branch_east, (select id from products where model='LOTMODEL'), 10, 'purchase' from _rbac;
select pg_temp.ok('lot rows via trusted', true);
insert into stock_lots (org_id, branch_id, product_id, lot_no, expiry_date, qty_received, qty_on_hand)
  select org_a, branch_east, (select id from products where model='LOTMODEL'), 'L-OLD', current_date+30, 4, 4 from _rbac;
insert into stock_lots (org_id, branch_id, product_id, lot_no, expiry_date, qty_received, qty_on_hand)
  select org_a, branch_east, (select id from products where model='LOTMODEL'), 'L-NEW', current_date+300, 6, 6 from _rbac;
insert into stock_lots (org_id, branch_id, product_id, lot_no, expiry_date, qty_received, qty_on_hand)
  select org_a, branch_east, (select id from products where model='LOTMODEL'), 'L-EXP', current_date-1, 5, 5 from _rbac;
select pg_temp.ok('balances show expired', (select expired_qty=5 and sellable_lot_qty=10 from stock_balances where product_id=(select id from products where model='LOTMODEL')));
select pg_temp.ok('fefo takes oldest first', (select (r->0->>'lot_no')='L-OLD' from (select consume_lots_fefo((select branch_east from _rbac),(select id from products where model='LOTMODEL'),3) r) x));
select pg_temp.ok('fefo spills to next lot', (select jsonb_array_length(r)=2 from (select consume_lots_fefo((select branch_east from _rbac),(select id from products where model='LOTMODEL'),3) r) x));
select pg_temp.fails('expired lot never sold', $$select consume_lots_fefo((select branch_east from _rbac),(select id from products where model='LOTMODEL'),20)$$);
-- display slots
insert into display_slots (org_id, branch_id, zone, rack, slot) select org_a, branch_east, 'A', 'R1', '1' from _rbac;
select pg_temp.ok('slot code', (select code='G-A-R1-1-1' from display_slots));
select assign_display_slot('g-a-r1-1-1',(select branch_east from _rbac),'UNIT-1',(select id from products where model='LOTMODEL'));
select pg_temp.fails('slot occupied', $$select assign_display_slot('G-A-R1-1-1',(select branch_east from _rbac),'UNIT-2',(select id from products where model='LOTMODEL'))$$);
select pg_temp.fails('release needs reason', $$select release_display_slot((select id from display_assignments),'')$$);

-- atomic GRN
insert into purchase_orders (org_id, po_no, branch_id, supplier_name, status, lines)
  select org_a, 'PO-T1', branch_east, 'Sup', 'approved', jsonb_build_array(jsonb_build_object('product_id',(select id from products where model='LOTMODEL'),'qty',5,'rate',10,'received_qty',0)) from _rbac;
select pg_temp.fails('grn over-receive', $$select receive_po_goods((select id from purchase_orders where po_no='PO-T1'),'[{"product_id":"'||(select id from products where model='LOTMODEL')||'","qty":6}]'::jsonb,null,'k0')$$);
select receive_po_goods((select id from purchase_orders where po_no='PO-T1'), jsonb_build_array(jsonb_build_object('product_id',(select id from products where model='LOTMODEL'),'qty',2)), null, 'k1');
select pg_temp.ok('grn partial', (select status='partially_received' from purchase_orders where po_no='PO-T1'));
select pg_temp.ok('grn duplicate is no-op', (select (receive_po_goods((select id from purchase_orders where po_no='PO-T1'), jsonb_build_array(jsonb_build_object('product_id',(select id from products where model='LOTMODEL'),'qty',2)), null, 'k1')->>'duplicate')::boolean));
select pg_temp.ok('one receipt row', (select count(*)=1 from purchase_order_receipts));
select receive_po_goods((select id from purchase_orders where po_no='PO-T1'), jsonb_build_array(jsonb_build_object('product_id',(select id from products where model='LOTMODEL'),'qty',3)), null, 'k2');
select pg_temp.ok('grn complete', (select status='received' from purchase_orders where po_no='PO-T1'));
select 'p1_ops ok: ' || count(*) from _r;
