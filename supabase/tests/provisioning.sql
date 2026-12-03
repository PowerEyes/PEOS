-- Both company-creation paths (website self-serve signup, platform console) produce a usable tenant.
begin;
create temp table _p as select gen_random_uuid() u_self, gen_random_uuid() u_owner, gen_random_uuid() u_plat;
insert into auth.users (id,email,email_confirmed_at) select u_self,'self@new.test',now() from _p;
insert into auth.users (id,email,email_confirmed_at) select u_owner,'owner@plat.test',now() from _p;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if not coalesce(c,false) then raise exception 'FAIL: %', m; end if; raise notice 'ok   %', m; end $$;

-- 1. self-serve: org + trial on billing engine + branch + owner profile
select public.provision_self_serve_org((select u_self from _p), 'Self Serve Optics', 'self@new.test') as org \gset
select pg_temp.ok((select role_key from profiles where id=(select u_self from _p))='owner' and (select is_approved from profiles where id=(select u_self from _p)), 'self-serve owner profile is approved owner');
select pg_temp.ok((select status from org_subscriptions where org_id=:'org')='trialing', 'self-serve org is trialing on org_subscriptions');
select pg_temp.ok((select count(*) from branches where org_id=:'org')=1, 'self-serve org has a first branch');
select pg_temp.ok((select count(*) from organization_members where org_id=:'org')=1, 'website membership row exists');
do $$ begin begin perform public.provision_self_serve_org((select u_self from _p),'Again','self@new.test'); raise exception 'FAIL: second org allowed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end; raise notice 'ok   an account cannot create a second organisation'; end $$;

-- 2. platform console: org + trial + branch + owner invitation, claimed on first sign-in
select public.provision_org_for_owner('Platform Made Optics','owner@plat.test',null,null,(select u_plat from _p)) as org2 \gset
select pg_temp.ok((select status from org_subscriptions where org_id=:'org2')='trialing', 'platform org is trialing');
select pg_temp.ok((select count(*) from staff_invitations where org_id=:'org2' and role_key='owner')=1, 'owner invitation created');
select set_config('request.jwt.claims', json_build_object('sub',(select u_owner from _p),'role','authenticated')::text, true), set_config('request.jwt.claim.sub',(select u_owner::text from _p), true);
set local role authenticated;
select pg_temp.ok(public.claim_invitation(), 'owner claims the invitation');
reset role;
select pg_temp.ok((select org_id from profiles where id=(select u_owner from _p))=:'org2'::uuid, 'owner belongs to the platform-made org');

-- 3. the provisioning functions are service-role only
select pg_temp.ok(not has_function_privilege('authenticated','public.provision_self_serve_org(uuid,text,text,text)','execute') and not has_function_privilege('anon','public.provision_org_for_owner(text,text,text,text,uuid)','execute'), 'provisioning RPCs are not callable by tenants/anon');
rollback;
