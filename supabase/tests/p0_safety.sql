-- P0 safety: webhook replay, journals + period lock, cash sessions, order release gates, contact-lens Rx, measurements.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
end $$;
create or replace function pg_temp.blocked(label text, stmt text) returns void language plpgsql as $$
declare b boolean := false;
begin
  begin execute stmt; exception when others then b := true; end;
  if not b then raise exception 'FAIL (should be blocked): %', label; end if;
  raise notice 'ok   blocked: %', label;
end $$;
create or replace function pg_temp.ok(label text, cond boolean) returns void language plpgsql as $$
begin if not coalesce(cond,false) then raise exception 'FAIL: %', label; end if; raise notice 'ok   %', label; end $$;
grant execute on function pg_temp.as_user(uuid), pg_temp.blocked(text,text), pg_temp.ok(text,boolean) to public;
\ir rbac_role_fixtures.sql

-- ── 1. webhook replay ────────────────────────────────────────────────────────────
select pg_temp.ok('first webhook event processed', public.record_webhook_event('razorpay','evt_1','payment.captured','abc'));
select pg_temp.ok('replayed webhook event is a no-op', not public.record_webhook_event('razorpay','evt_1','payment.captured','abc'));
select pg_temp.ok('same id, other provider is distinct', public.record_webhook_event('other','evt_1'));
select public.finish_webhook_event('razorpay','evt_1','processed');
select pg_temp.ok('processed event stays a replay', not public.record_webhook_event('razorpay','evt_1'));
select public.record_webhook_event('razorpay','evt_f'); select public.finish_webhook_event('razorpay','evt_f','failed','boom');
select pg_temp.ok('failed event may be retried', public.record_webhook_event('razorpay','evt_f'));
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
select pg_temp.blocked('client cannot call record_webhook_event', $$select public.record_webhook_event('razorpay','evt_x')$$);
select pg_temp.blocked('client cannot read webhook ledger', $$select count(*) from public.payment_webhook_events$$);
reset role;

-- ── 2. journals ──────────────────────────────────────────────────────────────────
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
select public.seed_gl_accounts();
select pg_temp.ok('balanced journal posts', public.post_journal(current_date, 'T1', '[{"account":"1000","debit":500},{"account":"4000","credit":500}]'::jsonb) is not null);
select pg_temp.blocked('unbalanced journal refused', $$select public.post_journal(current_date,'T2','[{"account":"1000","debit":500},{"account":"4000","credit":400}]'::jsonb)$$);
select pg_temp.blocked('one-line journal refused', $$select public.post_journal(current_date,'T3','[{"account":"1000","debit":0}]'::jsonb)$$);
select pg_temp.blocked('unknown account refused', $$select public.post_journal(current_date,'T4','[{"account":"9999","debit":5},{"account":"4000","credit":5}]'::jsonb)$$);
select pg_temp.blocked('posted journal cannot be updated', $$update public.gl_journals set memo = 'x'$$);
select pg_temp.blocked('posted line cannot be deleted', $$delete from public.gl_journal_lines$$);
reset role;
select pg_temp.blocked('lines immutable even for owner role', $$delete from public.gl_journal_lines$$);
select pg_temp.as_user(pg_temp.rbac_uid('owner'));
select pg_temp.ok('reversal posts', public.reverse_journal((select id from public.gl_journals where reference = 'T1'), 'entered twice') is not null);
select pg_temp.blocked('journal reversed only once', $$select public.reverse_journal((select id from public.gl_journals where reference = 'T1'), 'again')$$);
select pg_temp.ok('trial balance nets to zero after reversal',
  (select sum(debit) - sum(credit) from public.gl_journal_lines) = 0 and (select sum(debit) from public.gl_journal_lines) = 1000);
select public.close_accounting_period(date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date);
select pg_temp.blocked('closed period refuses posting', $$select public.post_journal(current_date,'T5','[{"account":"1000","debit":5},{"account":"4000","credit":5}]'::jsonb)$$);
select pg_temp.ok('closed period allows other months', public.post_journal((date_trunc('month', current_date) - interval '40 days')::date,'T6','[{"account":"1000","debit":5},{"account":"4000","credit":5}]'::jsonb) is not null);
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
select pg_temp.blocked('cashier cannot post journals', $$select public.post_journal(current_date,'T7','[{"account":"1000","debit":5},{"account":"4000","credit":5}]'::jsonb)$$);
select pg_temp.as_user(pg_temp.rbac_uid('org2_owner'));
select pg_temp.ok('other org sees no journals', (select count(*) from public.gl_journals) = 0);
reset role;

-- ── 3. cash sessions ─────────────────────────────────────────────────────────────
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
create temp table _cs as select public.open_cash_session((select branch_east from _rbac), 1000) as id;
grant all on _cs to public;
select pg_temp.blocked('second open session refused', $$select public.open_cash_session((select branch_east from _rbac), 10)$$);
select pg_temp.blocked('cashier cannot open session at another branch', $$select public.open_cash_session((select branch_west from _rbac), 10)$$);
reset role;
insert into public.cashbook (org_id, branch_id, direction, source, source_id, amount, method, occurred_on, created_by)
  select org_a, branch_east, 'in', 'sale_payment', gen_random_uuid(), 2500, 'cash', current_date, cashier_id from _rbac;
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
select pg_temp.blocked('large variance needs a reason', $$select public.close_cash_session((select id from _cs), 3000, null)$$);
select pg_temp.ok('variance over tolerance goes to approval', public.close_cash_session((select id from _cs), 3000, 'short by 500') = 'pending_approval');
select pg_temp.ok('expected cash = float + cash takings', (select expected_cash from public.cash_sessions where id = (select id from _cs)) = 3500);
select pg_temp.blocked('cashier cannot approve own session', $$select public.approve_cash_session((select id from _cs))$$);
select pg_temp.as_user(pg_temp.rbac_uid('branch_manager'));
select public.approve_cash_session((select id from _cs));
select pg_temp.ok('manager approval closes session', (select status from public.cash_sessions where id = (select id from _cs)) = 'closed');
reset role;
select pg_temp.blocked('closed session is immutable', $$update public.cash_sessions set counted_cash = 3500$$);
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
select pg_temp.blocked('client cannot insert a session directly', $$insert into public.cash_sessions (branch_id, cashier_id, opening_float) select branch_east, cashier_id, 0 from _rbac$$);
reset role;

-- ── 4. order release gates ───────────────────────────────────────────────────────
update public.sales set status = 'qc', paid_total = 0, grand_total = 1000 where id = (select sale_id from _rbac);
insert into public.lab_orders (org_id, branch_id, sale_id, customer_id, status, lens_desc)
  select org_a, branch_east, sale_id, customer_id, 'qc', 'test lens' from _rbac;
select pg_temp.as_user(pg_temp.rbac_uid('branch_manager'));
select pg_temp.blocked('client cannot mark order ready while lab/QC is open', $$update public.sales set status = 'ready' where id = (select sale_id from _rbac)$$);
select pg_temp.blocked('client cannot mark order delivered', $$update public.sales set status = 'delivered' where id = (select sale_id from _rbac)$$);
select pg_temp.blocked('client cannot edit paid_total', $$update public.sales set paid_total = 1000 where id = (select sale_id from _rbac)$$);
select pg_temp.blocked('client cannot edit payment_status', $$update public.sales set payment_status = 'paid' where id = (select sale_id from _rbac)$$);
reset role;
update public.lab_orders set status = 'ready' where sale_id = (select sale_id from _rbac);
update public.sales set status = 'ready' where id = (select sale_id from _rbac);
select pg_temp.blocked('trusted path still refuses delivery with balance due', $$update public.sales set status = 'delivered' where id = (select sale_id from _rbac)$$);
update public.sales set paid_total = 1000, payment_status = 'paid' where id = (select sale_id from _rbac);
update public.sales set status = 'delivered' where id = (select sale_id from _rbac);
select pg_temp.ok('paid + ready order can be delivered', (select status from public.sales where id = (select sale_id from _rbac)) = 'delivered');
select pg_temp.blocked('delivered order is final', $$update public.sales set status = 'cancelled' where id = (select sale_id from _rbac)$$);

-- ── 5. contact-lens Rx ───────────────────────────────────────────────────────────
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
create temp table _crx as select gen_random_uuid() as id; grant all on _crx to public;
insert into public.contact_lens_rx (id, branch_id, customer_id, brand, modality, od_sph, od_bc, od_dia, os_sph, os_bc, os_dia)
  select (select id from _crx), branch_east, customer_id, 'Acme', 'monthly', -2.25, 8.6, 14.2, -2.00, 8.6, 14.2 from _rbac;
select pg_temp.blocked('cylinder without axis refused', $$insert into public.contact_lens_rx (customer_id, od_cyl) select customer_id, -1.25 from _rbac$$);
select pg_temp.blocked('implausible base curve refused', $$insert into public.contact_lens_rx (customer_id, od_bc) select customer_id, 3.0 from _rbac$$);
select pg_temp.blocked('staff cannot self-approve on insert', $$insert into public.contact_lens_rx (customer_id, review_status) select customer_id, 'approved' from _rbac$$);
select pg_temp.blocked('cashier cannot approve', $$select public.set_contact_rx_review((select id from _crx), 'approved')$$);
select pg_temp.blocked('cashier cannot flip status directly', $$update public.contact_lens_rx set review_status = 'approved' where id = (select id from _crx)$$);
select pg_temp.as_user(pg_temp.rbac_uid('optometrist'));
select pg_temp.blocked('approval needs a fit assessment', $$select public.set_contact_rx_review((select id from _crx), 'approved')$$);
reset role;
update public.contact_lens_rx set fit_assessed = true where id = (select id from _crx);
select pg_temp.as_user(pg_temp.rbac_uid('optometrist'));
select public.set_contact_rx_review((select id from _crx), 'approved');
reset role;
select pg_temp.ok('optometrist approves', (select review_status from public.contact_lens_rx where id = (select id from _crx)) = 'approved');
select pg_temp.as_user(pg_temp.rbac_uid('cashier'));
select pg_temp.blocked('approved contact Rx is immutable to clients', $$update public.contact_lens_rx set od_sph = -3 where id = (select id from _crx)$$);
reset role;

-- ── 6. measurements ──────────────────────────────────────────────────────────────
select pg_temp.as_user(pg_temp.rbac_uid('optometrist'));
insert into public.optical_measurements (branch_id, customer_id, pd_far_total, pd_far_od, pd_far_os, seg_height_od, seg_height_os)
  select branch_west, customer_id, 63, 31.5, 31.5, 18, 18.5 from _rbac;
select pg_temp.ok('OD/OS heights stored independently', (select seg_height_od <> seg_height_os from public.optical_measurements limit 1));
select pg_temp.blocked('conflicting PD refused', $$insert into public.optical_measurements (customer_id, pd_far_total, pd_far_od, pd_far_os) select customer_id, 70, 30, 30 from _rbac$$);
reset role;
update public.optical_measurements set locked = true;
select pg_temp.as_user(pg_temp.rbac_uid('optometrist'));
select pg_temp.blocked('locked measurement cannot change', $$update public.optical_measurements set pd_far_total = 62$$);
reset role;
rollback;
