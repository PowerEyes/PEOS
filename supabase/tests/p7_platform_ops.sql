\set ON_ERROR_STOP on
create temp table _r(n text, ok boolean); grant all on _r to public;
create or replace function pg_temp.ok(n text, b boolean) returns void language plpgsql as $$ begin insert into _r values (n,b); if not b then raise exception 'FAIL: %', n; end if; end $$;
create or replace function pg_temp.fails(n text, sql text) returns void language plpgsql as $$ begin begin execute sql; exception when others then insert into _r values (n,true); return; end; raise exception 'FAIL (no error): %', n; end $$;
insert into organizations (id, name) values ('00000000-0000-0000-0000-0000000000e1','OpsCo'),('00000000-0000-0000-0000-0000000000e2','ChurnCo'),('00000000-0000-0000-0000-0000000000e3','TrialCo');
insert into billing_plans(code, name, price_minor, interval, max_branches, max_employees, max_customers, storage_mb) values ('ops_m','OpsM',100000,'month',2,5,500,1000),('ops_y','OpsY',1200000,'year',2,5,500,1000) on conflict do nothing;
-- history + metrics
insert into org_subscriptions(org_id, plan_id, status) select '00000000-0000-0000-0000-0000000000e1', id, 'trialing' from billing_plans where code='ops_m';
insert into org_subscriptions(org_id, plan_id, status) select '00000000-0000-0000-0000-0000000000e2', id, 'trialing' from billing_plans where code='ops_y';
insert into org_subscriptions(org_id, plan_id, status) select '00000000-0000-0000-0000-0000000000e3', id, 'trialing' from billing_plans where code='ops_m';
select pg_temp.ok('history on insert', (select count(*)=3 from subscription_status_history where not backfill and org_id::text like '%e_'));
create temp table _m0 as select (platform_metrics(30)->>'mrr_minor')::bigint mrr, (platform_metrics(30)->>'paying_orgs')::int paying from (select 1) x;
update org_subscriptions set status='active' where org_id in ('00000000-0000-0000-0000-0000000000e1','00000000-0000-0000-0000-0000000000e2');
select pg_temp.ok('trial not counted, paying counted', (select (platform_metrics(30)->>'paying_orgs')::int = (select paying from _m0)+2 and (platform_metrics(30)->>'mrr_minor')::bigint = (select mrr from _m0)+200000 from (select 1) x));
select pg_temp.ok('trialing counted separately', (platform_metrics(30)->>'trialing_orgs')::int >= 1);
update org_subscriptions set status='cancelled' where org_id='00000000-0000-0000-0000-0000000000e2';
select pg_temp.ok('churn counted', (platform_metrics(30)->>'churned_orgs')::int = 1 and (platform_metrics(30)->>'churned_mrr_minor')::bigint = 100000);
select pg_temp.ok('conversion pct present', (platform_metrics(30)->>'trial_conversion_pct') is not null);
select pg_temp.ok('revenue series has 6 months', jsonb_array_length(platform_metrics(30)->'revenue') = 6);
set role authenticated;
select pg_temp.fails('tenants cannot read metrics', $$select platform_metrics(30)$$);
select pg_temp.fails('tenants cannot read history', $$select * from subscription_status_history$$);
reset role;
-- overrides
select pg_temp.ok('plan limits baseline', (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->'limits'->>'customers')::int = 500);
insert into org_entitlement_overrides(org_id, limits, features, note) values ('00000000-0000-0000-0000-0000000000e1','{"customers":2000,"branches":null}','{"reports":true}','pilot deal');
select pg_temp.ok('override raises limit', (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->'limits'->>'customers')::int = 2000);
select pg_temp.ok('null = unlimited', (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->'limits'->'branches') = 'null'::jsonb);
select pg_temp.ok('override flag + feature', (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->>'overridden')='true' and (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->'features'->>'reports')='true');
update org_entitlement_overrides set expires_at = now() - interval '1 minute';
select pg_temp.ok('expired override ignored', (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->'limits'->>'customers')::int = 500);
select pg_temp.fails('unknown limit key', $$update org_entitlement_overrides set limits='{"bogus":1}'$$);
select pg_temp.fails('negative limit', $$update org_entitlement_overrides set limits='{"customers":-1}'$$);
select pg_temp.fails('reserved feature key', $$update org_entitlement_overrides set features='{"_writes_blocked":false}'$$);
select pg_temp.fails('non-boolean feature', $$update org_entitlement_overrides set features='{"x":"yes"}'$$);
select pg_temp.fails('note required', $$update org_entitlement_overrides set note=' '$$);
update org_entitlement_overrides set expires_at = null, features='{"_x":true}'::jsonb - '_x';
update org_subscriptions set status='suspended' where org_id='00000000-0000-0000-0000-0000000000e1';
select pg_temp.ok('override cannot lift writes block', (resolve_entitlements('00000000-0000-0000-0000-0000000000e1')->'features'->>'_writes_blocked')='true');
-- email log + webhook ref
insert into email_log(to_email, subject, status, created_at) values ('a@b.c','old','sent', now()-interval '100 days'),('a@b.c','new','sent', now());
set role service_role;
select pg_temp.ok('prune keeps recent', (select prune_email_log(90)) = 1);
reset role;
select pg_temp.ok('recent kept', (select count(*)=1 from email_log));
insert into payment_webhook_events(provider, event_id, event_type, payload_sha, status) values ('razorpay_saas','ev1','payment.captured','x','failed');
set role service_role; select set_webhook_event_ref('razorpay_saas','ev1','{"order_id":"o1"}'); reset role;
select pg_temp.ok('ref stored', (select ref->>'order_id' = 'o1' from payment_webhook_events where event_id='ev1'));
-- offboarding + purge
set role service_role;
select pg_temp.fails('reason required', $$select request_org_offboarding('00000000-0000-0000-0000-0000000000e3',' ',null,0)$$);
select request_org_offboarding('00000000-0000-0000-0000-0000000000e3','customer asked',null,7);
select pg_temp.ok('tenant suspended', (select status='suspended' from org_subscriptions where org_id='00000000-0000-0000-0000-0000000000e3'));
select pg_temp.fails('grace not elapsed', $$select purge_org('00000000-0000-0000-0000-0000000000e3',null,'TrialCo')$$);
reset role;
update org_offboarding set delete_after = now() - interval '1 minute';
set role service_role;
select pg_temp.fails('export required', $$select purge_org('00000000-0000-0000-0000-0000000000e3',null,'TrialCo')$$);
select confirm_org_export('00000000-0000-0000-0000-0000000000e3');
select pg_temp.fails('wrong name', $$select purge_org('00000000-0000-0000-0000-0000000000e3',null,'trialco')$$);
select pg_temp.fails('not requested', $$select purge_org('00000000-0000-0000-0000-0000000000e1',null,'OpsCo')$$);
select cancel_org_offboarding('00000000-0000-0000-0000-0000000000e3', null);
select pg_temp.fails('cancelled cannot purge', $$select purge_org('00000000-0000-0000-0000-0000000000e3',null,'TrialCo')$$);
select request_org_offboarding('00000000-0000-0000-0000-0000000000e3','again',null,0);
select confirm_org_export('00000000-0000-0000-0000-0000000000e3');
reset role;
insert into branches(org_id, code, name) values ('00000000-0000-0000-0000-0000000000e3','B1','B1');
insert into customers(org_id, full_name, phone) values ('00000000-0000-0000-0000-0000000000e3','Purge Me','9000000001');
set role service_role;
select pg_temp.ok('purge runs', (select purge_org('00000000-0000-0000-0000-0000000000e3',null,'TrialCo')) is not null);
reset role;
select pg_temp.ok('org gone', not exists (select 1 from organizations where id='00000000-0000-0000-0000-0000000000e3'));
select pg_temp.ok('no org_id rows remain', (select count(*)=0 from (
  select table_name t from information_schema.columns c where table_schema='public' and column_name='org_id' and table_name not in ('org_purge_log') and (select table_type from information_schema.tables x where x.table_schema='public' and x.table_name=c.table_name)='BASE TABLE') s
  where (xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I where org_id=%L', t, '00000000-0000-0000-0000-0000000000e3'), false, true, '')))[1]::text::int > 0));
select pg_temp.ok('purge logged', (select org_name='TrialCo' and rows_deleted ? 'customers' from org_purge_log where org_id='00000000-0000-0000-0000-0000000000e3'));
select pg_temp.ok('other tenant untouched', exists (select 1 from organizations where id='00000000-0000-0000-0000-0000000000e1') and exists (select 1 from org_subscriptions where org_id='00000000-0000-0000-0000-0000000000e1'));
select pg_temp.ok('triggers re-enabled', (select count(*)=0 from pg_trigger where tgenabled='D' and not tgisinternal and tgrelid::regclass::text like 'public.%'));
select 'p7 ok: ' || count(*) from _r;
