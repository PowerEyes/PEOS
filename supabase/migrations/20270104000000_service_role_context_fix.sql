-- Forward repair: the live database carries the Phase 0/2 org guards
-- that check request.jwt.claim.role directly. PostgREST service-role calls do
-- not populate that GUC the way direct SQL sessions do, so storefront checkout
-- was rejected with "No organisation context ..." even though the caller is a
-- trusted service role passing an explicit org id.
--
-- Same rule as place_sale: accept an explicit org from service_role/postgres,
-- while authenticated staff remain bound to public.current_org(). No RLS or
-- staff permission check is weakened.

-- effective_setting: service-org guard repair

create or replace function public.effective_setting(
  p_org uuid,
  p_key text,
  p_branch uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_session_org uuid := public.current_org();
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_service boolean := v_call_role = 'service_role' or current_user in ('service_role', 'postgres');
  v_def public.setting_definitions%rowtype;
  v_canonical text;
  v_value jsonb;
  v_default jsonb := case
    when p_key in ('tax.gst_enabled', 'gst_enabled') then 'true'::jsonb
    when p_key in ('tax.gstin', 'gstin') then '""'::jsonb
    when p_key in ('tax.default_supply_type', 'default_supply_type') then '"intrastate"'::jsonb
    when p_key in ('tax.default_state_of_supply', 'default_state_of_supply') then '"Tamil Nadu"'::jsonb
    when p_key in ('tax.invoice_footer', 'invoice_footer') then '""'::jsonb
    when p_key in ('sales.max_discount_pct', 'max_staff_discount_pct') then '10'::jsonb
    when p_key in ('sales.quote_valid_days', 'quotation_valid_days') then '14'::jsonb
    when p_key in ('lab.lead_days', 'lab_lead_days') then '5'::jsonb
    when p_key in ('numbering.code_prefixes', 'code_prefixes') then '{}'::jsonb
    when p_key like 'module.%' then 'true'::jsonb
    else null
  end;
begin
  -- Authenticated callers are bound to their own organisation. Service-role
  -- callers (storefront checkout) pass an explicit org id.
  if v_session_org is not null then
    if p_org is distinct from v_session_org then
      raise exception 'Organisation mismatch for setting %', p_key;
    end if;
  elsif not v_service then
    raise exception 'No organisation context for setting %', p_key;
  end if;

  select d.* into v_def
    from public.setting_definitions d
   where not d.deprecated
     and (d.key = p_key or d.legacy_key = p_key)
   order by case when d.key = p_key then 0 else 1 end
   limit 1;

  v_canonical := coalesce(v_def.key, p_key);
  v_default := coalesce(v_def.default_value, v_default);

  if v_def.scope = 'branch' and p_branch is not null then
    select s.value into v_value
      from public.branch_settings s
     where s.org_id = p_org
       and s.branch_id = p_branch
       and s.key = v_canonical;
  end if;

  if v_value is null then
    select s.value into v_value
      from public.org_settings s
     where s.org_id = p_org
       and (
         s.key = v_canonical
         or s.key = p_key
         or (v_def.legacy_key is not null and s.key = v_def.legacy_key)
       )
     order by case
       when s.key = v_canonical then 0
       when s.key = p_key then 1
       else 2
     end
     limit 1;
  end if;

  if v_value is not null and public.validate_setting_value(v_canonical, v_value) then
    return v_value;
  end if;

  return coalesce(v_default, 'null'::jsonb);
end $$;

revoke all on function public.effective_setting(uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.effective_setting(uuid,text,uuid) to authenticated, service_role;

comment on function public.effective_setting(uuid,text,uuid) is
  'Validated org/branch effective setting with canonical-first, legacy-fallback resolution and fail-closed defaults.';



-- next_code: service-org guard repair

create or replace function public.next_code(p_org uuid, p_key text, p_prefix text) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_org uuid := public.current_org();
  v_call_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  v_service boolean := v_call_role = 'service_role' or current_user in ('service_role', 'postgres');
  n int;
  v_prefixes jsonb;
  v_prefix text;
begin
  -- Authenticated callers may only advance their own org's counters. Service
  -- role (storefront) and migration/superuser sessions pass an explicit org.
  if v_session_org is not null then
    if p_org is distinct from v_session_org then
      raise exception 'Organisation mismatch for code sequence %', p_key;
    end if;
  elsif not v_service then
    raise exception 'No organisation context for code sequence %', p_key;
  end if;

  if p_org is null then
    raise exception 'Organisation is required for code sequence %', p_key;
  end if;
  if p_key is null or p_key !~ '^[a-z0-9_.-]{1,80}$' then
    raise exception 'Invalid code sequence key';
  end if;
  if p_prefix is null or char_length(p_prefix) > 16 then
    raise exception 'Invalid code prefix';
  end if;

  v_prefixes := public.effective_setting(p_org, 'numbering.code_prefixes');

  if jsonb_typeof(v_prefixes) = 'object' then
    v_prefix := nullif(v_prefixes ->> p_key, '');
  end if;

  -- Final belt-and-braces fallback for databases where the catalog row was not
  -- seeded: the helper already handles the normal canonical/legacy mapping.
  if v_prefix is null then
    select case when jsonb_typeof(value) = 'object' then nullif(value ->> p_key, '') end
      into v_prefix
      from public.org_settings
     where org_id = p_org and key = 'code_prefixes';
  end if;

  v_prefix := coalesce(v_prefix, p_prefix);
  insert into counters(org_id, key, value) values (p_org, p_key, 1)
  on conflict (org_id, key) do update set value = counters.value + 1 returning value into n;
  return v_prefix || lpad(n::text, 4, '0');
end $$;

revoke all on function public.next_code(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.next_code(uuid, text, text) to authenticated, service_role;

comment on function public.next_code(uuid, text, text) is
  'Sequential document code generator bound to the caller organisation, using validated numbering.code_prefixes.';



-- Fail the migration if a later migration reopens or de-hardens the function.
do $$
begin
  if not (select prosecdef from pg_proc where oid = 'public.next_code(uuid, text, text)'::regprocedure) then
    raise exception 'FAIL: next_code(uuid, text, text) is not SECURITY DEFINER';
  end if;
  if has_function_privilege('anon', 'public.next_code(uuid, text, text)'::regprocedure, 'execute') then
    raise exception 'FAIL: next_code is executable by anon';
  end if;
  if not has_function_privilege('service_role', 'public.next_code(uuid, text, text)'::regprocedure, 'execute') then
    raise exception 'FAIL: next_code lost service_role EXECUTE';
  end if;
end $$;
