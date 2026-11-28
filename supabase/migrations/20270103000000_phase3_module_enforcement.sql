-- Phase 3: fail-open org module enforcement for the critical business RPCs.
--
-- The canonical setting key is module.<key>; the stale module.<key>.enabled
-- spelling is honoured as well. Missing rows, unknown keys, a missing org
-- context and invalid values all fail open so the ERP keeps working before the
-- settings migration is applied. Only an explicit jsonb false or "false"
-- string raises SQLSTATE 42501.
--
-- Guarded RPCs (signature -> module):
--   place_sale(p jsonb) -> sales
--   cancel_order(p_id uuid) -> sales
--   deliver_order(p_id uuid) -> sales
--   advance_web_order(p_sale uuid, p_status text) -> sales
--   create_credit_note(p jsonb) -> finance
--   request_transfer(p_from uuid, p_to uuid, p_product uuid, p_qty integer, p_note text) -> inventory
--   approve_transfer(p_id uuid) -> inventory
--   receive_transfer(p_id uuid) -> inventory
--   close_transfer(p_id uuid) -> inventory
--   start_stock_audit(p_branch uuid, p_title text, p_products uuid[]) -> inventory
--   approve_stock_audit(p_session uuid) -> inventory
--   advance_lab_orders(p_ids uuid[], p_to text, p_note text, p_supplier text) -> workshop
--   save_eye_examination(p_data jsonb) -> prescriptions
--   set_prescription_review(p_prescription_id uuid, p_decision text, p_reason text) -> prescriptions
--   advance_repair(p_id uuid, p_to text, p_note text) -> repairs
--   generate_payroll(p_period date) -> payroll
--   update_payslip(p_id uuid, p_paid_days numeric, p_other_deduction numeric, p_note text) -> payroll
--   finalize_payroll(p_run uuid) -> payroll
--   delete_draft_payroll(p_run uuid) -> payroll
--   mark_payslip_paid(p_id uuid, p_method text, p_reference text, p_date date) -> payroll
--   admin_restore_site_pages() -> website
--
-- Deliberately not gated: /settings, /platform, auth/onboarding, settings
-- writers, module toggle writers and every re-enable path. Owners must always
-- be able to switch a module back on.

create or replace function public.assert_module_enabled(p_module text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := public.current_org();
  v_key text := lower(trim(coalesce(p_module, '')));
begin
  if v_org is null or v_key = '' or to_regclass('public.org_settings') is null then
    return;
  end if;

  -- Unknown module names are not a configured disable; never block on them.
  if v_key not in (
    'platform', 'business', 'branches', 'tax', 'numbering', 'customers', 'crm',
    'appointments', 'prescriptions', 'sales', 'inventory', 'purchases', 'workshop',
    'repairs', 'finance', 'staff', 'payroll', 'website', 'storefront', 'integrations', 'system'
  ) then
    return;
  end if;

  if exists (
    select 1
      from public.org_settings s
     where s.org_id = v_org
       and s.key in ('module.' || v_key, 'module.' || v_key || '.enabled')
       and (s.value = 'false'::jsonb or s.value = '"false"'::jsonb)
  ) then
    raise exception 'Module is disabled: %', v_key using errcode = '42501';
  end if;
end $$;

revoke all on function public.assert_module_enabled(text) from public, anon;
grant execute on function public.assert_module_enabled(text) to authenticated, service_role;

comment on function public.assert_module_enabled(text) is
  'Fail-open org module gate: only an explicit false for module.<key> or module.<key>.enabled raises 42501.';

-- Wrap the existing bodies without rewriting them. pg_get_functiondef() keeps
-- each signature, argument defaults, SECURITY DEFINER/search_path, volatility
-- and return type; the guard is injected immediately after the first PL/pgSQL
-- begin. Missing functions and unexpected body delimiters are skipped with a
-- notice so a partially restored database still migrates. Re-running the file
-- leaves already-guarded bodies untouched.
do $$
declare
  v_target record;
  v_def text;
  v_search text;
  v_pos int;
  v_hit int;
  v_offset int;
  v_at int;
  v_before text;
  v_after text;
begin
  for v_target in
    select *
      from (values
        ('place_sale'::text, 'p jsonb'::text, 'sales'::text),
        ('cancel_order'::text, 'p_id uuid'::text, 'sales'::text),
        ('deliver_order'::text, 'p_id uuid'::text, 'sales'::text),
        ('advance_web_order'::text, 'p_sale uuid, p_status text'::text, 'sales'::text),
        ('create_credit_note'::text, 'p jsonb'::text, 'finance'::text),
        ('request_transfer'::text, 'p_from uuid, p_to uuid, p_product uuid, p_qty integer, p_note text'::text, 'inventory'::text),
        ('approve_transfer'::text, 'p_id uuid'::text, 'inventory'::text),
        ('receive_transfer'::text, 'p_id uuid'::text, 'inventory'::text),
        ('close_transfer'::text, 'p_id uuid'::text, 'inventory'::text),
        ('start_stock_audit'::text, 'p_branch uuid, p_title text, p_products uuid[]'::text, 'inventory'::text),
        ('approve_stock_audit'::text, 'p_session uuid'::text, 'inventory'::text),
        ('advance_lab_orders'::text, 'p_ids uuid[], p_to text, p_note text, p_supplier text'::text, 'workshop'::text),
        ('save_eye_examination'::text, 'p_data jsonb'::text, 'prescriptions'::text),
        ('set_prescription_review'::text, 'p_prescription_id uuid, p_decision text, p_reason text'::text, 'prescriptions'::text),
        ('advance_repair'::text, 'p_id uuid, p_to text, p_note text'::text, 'repairs'::text),
        ('generate_payroll'::text, 'p_period date'::text, 'payroll'::text),
        ('update_payslip'::text, 'p_id uuid, p_paid_days numeric, p_other_deduction numeric, p_note text'::text, 'payroll'::text),
        ('finalize_payroll'::text, 'p_run uuid'::text, 'payroll'::text),
        ('delete_draft_payroll'::text, 'p_run uuid'::text, 'payroll'::text),
        ('mark_payslip_paid'::text, 'p_id uuid, p_method text, p_reference text, p_date date'::text, 'payroll'::text),
        ('admin_restore_site_pages'::text, ''::text, 'website'::text)
      ) as t(proname, args, module_key)
  loop
    select pg_get_functiondef(p.oid)
      into v_def
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = v_target.proname
       and pg_get_function_identity_arguments(p.oid) = v_target.args;

    if v_def is null then
      raise notice 'Phase 3: skipping missing function public.%(%)', v_target.proname, v_target.args;
      continue;
    end if;
    if position('public.assert_module_enabled(' in v_def) > 0 then
      continue;
    end if;

    v_pos := strpos(v_def, '$function$');
    if v_pos = 0 then
      raise notice 'Phase 3: skipping public.%(%) with unexpected body delimiter', v_target.proname, v_target.args;
      continue;
    end if;
    v_pos := v_pos + length('$function$');

    v_search := substr(v_def, v_pos);
    v_offset := 0;
    loop
      v_hit := strpos(lower(substr(v_search, v_offset + 1)), 'begin');
      exit when v_hit = 0;
      v_at := v_offset + v_hit;
      v_before := case when v_at = 1 then ' ' else substr(v_search, v_at - 1, 1) end;
      v_after := substr(v_search, v_at + length('begin'), 1);
      if v_before !~ '[A-Za-z0-9_]' and (v_after = '' or v_after !~ '[A-Za-z0-9_]') then
        exit;
      end if;
      v_offset := v_at + length('begin') - 1;
    end loop;

    if v_hit = 0 then
      raise notice 'Phase 3: skipping public.%(%) with no plpgsql begin block', v_target.proname, v_target.args;
      continue;
    end if;

    v_at := v_pos + v_at + length('begin') - 2;
    v_def := substr(v_def, 1, v_at)
          || format(E'\n  perform public.assert_module_enabled(%L);', v_target.module_key)
          || substr(v_def, v_at + 1);
    execute v_def;
  end loop;
end $$;
