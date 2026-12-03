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
insert into customers(full_name, phone) values ('Gate A','9000000011'),('Gate B','9000000012');
create temp table _c as select id, full_name from customers where full_name in ('Gate A','Gate B'); grant all on _c to public;
select pg_temp.ok('no opt-in: no events', (select count(*)=0 from consent_events where customer_id in (select id from _c)));
select pg_temp.ok('transactional always ok', message_gate((select id from _c where full_name='Gate A'),'transactional')='ok');
select pg_temp.ok('reminder ok without opt-out', message_gate((select id from _c where full_name='Gate A'),'reminder')='ok');
select pg_temp.ok('marketing needs consent', message_gate((select id from _c where full_name='Gate A'),'marketing')='no_consent');
select pg_temp.fails('marketing send refused and not logged', format('select log_message_send(%L,''marketing'',''referral'')', (select id from _c where full_name='Gate A')));
update customers set whatsapp_opt_in = true where full_name='Gate A';
select pg_temp.ok('opt-in recorded for 3 purposes', (select count(*)=3 and bool_and(opted_in) from consent_events where customer_id=(select id from _c where full_name='Gate A')));
select pg_temp.ok('marketing ok after opt-in', message_gate((select id from _c where full_name='Gate A'),'marketing')='ok');
select log_message_send((select id from _c where full_name='Gate A'),'marketing','referral');
select pg_temp.ok('send logged', (select count(*)=1 and min(gate)='ok' and min(template_key)='referral' from message_log where customer_id=(select id from _c where full_name='Gate A')));
update customers set whatsapp_opt_in = false where full_name='Gate A';
select pg_temp.ok('opt-out blocks marketing', message_gate((select id from _c where full_name='Gate A'),'marketing')='opted_out');
select pg_temp.ok('opt-out blocks reminders', message_gate((select id from _c where full_name='Gate A'),'reminder')='opted_out');
select pg_temp.ok('opt-out keeps transactional', message_gate((select id from _c where full_name='Gate A'),'transactional')='ok');
update customers set whatsapp_opt_in = true where full_name='Gate A';
select pg_temp.ok('re-opt-in restores (latest wins)', message_gate((select id from _c where full_name='Gate A'),'marketing')='ok');
select pg_temp.fails('unknown purpose', format('select message_gate(%L,''spam'')', (select id from _c limit 1)));
select pg_temp.as_user(pg_temp.rbac_uid('org2_owner'));
select pg_temp.fails('other org cannot gate/log my customer', format('select message_gate(%L,''reminder'')', (select id from _c limit 1)));
set role authenticated;
select pg_temp.ok('other org cannot read log', (select count(*)=0 from message_log where customer_id in (select id from _c)));
reset role;
-- signup plan (provisioning runs as the server, not as a tenant user)
select set_config('request.jwt.claims','',false), set_config('request.jwt.claim.sub','',false);
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a1@x.test'),('00000000-0000-0000-0000-0000000000a2','a2@x.test'),('00000000-0000-0000-0000-0000000000a3','a3@x.test');
insert into billing_plans(code, name, price_minor, trial_days, is_public, active, display_order) values ('pick_default','Dflt',100000,14,true,true,-5),('pick_pro','Pro',500000,21,true,true,900),('pick_hidden','Hid',500000,21,false,true,901),('pick_quote','Quote',null,21,true,true,902) on conflict do nothing;
select provision_self_serve_org('00000000-0000-0000-0000-0000000000a1','Plan Shop One','a1@x.test','pick_pro');
select provision_self_serve_org('00000000-0000-0000-0000-0000000000a2','Plan Shop Two','a2@x.test','pick_hidden');
select provision_self_serve_org('00000000-0000-0000-0000-0000000000a3','Plan Shop Three','a3@x.test');
select pg_temp.ok('chosen plan applied', (select p.code='pick_pro' and s.status='trialing' from org_subscriptions s join billing_plans p on p.id=s.plan_id join organizations o on o.id=s.org_id where o.name='Plan Shop One'));
select pg_temp.ok('chosen trial length used', (select abs(extract(day from (s.trial_ends_at - now())) - 20) <= 1 from org_subscriptions s join organizations o on o.id=s.org_id where o.name='Plan Shop One'));
select pg_temp.ok('hidden plan cannot be chosen', (select p.code = 'pick_default' from org_subscriptions s join billing_plans p on p.id=s.plan_id join organizations o on o.id=s.org_id where o.name='Plan Shop Two'));
select pg_temp.ok('no plan -> default', (select p.code = 'pick_default' from org_subscriptions s join billing_plans p on p.id=s.plan_id join organizations o on o.id=s.org_id where o.name='Plan Shop Three'));
select 'p9 ok: ' || count(*) from _r;
