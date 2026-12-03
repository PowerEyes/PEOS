-- The legacy backfill must not auto-approve a prescription a clinician edited (approval was reset on purpose).
CREATE OR REPLACE FUNCTION public.backfill_legacy_prescription_approvals(p_actor_map jsonb, p_reason text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rx public.prescriptions%rowtype;
  v_actor uuid;
  v_codes text;
  v_new jsonb;
  v_count int := 0;
begin
  if coalesce(btrim(coalesce(p_reason, '')), '') = '' then
    raise exception 'A written reason is required for the Rx approval backfill';
  end if;

  for v_rx in
    select p.*
      from public.prescriptions p
     where p.status = 'active'
       and (p.review_status is distinct from 'approved' or p.approved_by is null)
       and (p.valid_till is null or p.valid_till >= current_date)
       and exists (select 1 from public.sales s where s.prescription_id = p.id)
       -- an Rx whose values were edited after approval was deliberately reset: it needs a real re-review
       and not exists (select 1 from public.prescription_audit_log a where a.prescription_id = p.id and a.action = 'corrected')
     order by p.org_id, p.rx_code
     for update of p
  loop
    v_actor := nullif(p_actor_map ->> v_rx.org_id::text, '')::uuid;

    if v_actor is null then
      raise exception 'No approver mapped for organisation %', v_rx.org_id;
    end if;

    if not exists (
      select 1
        from public.profiles pr
       where pr.id = v_actor
         and pr.org_id = v_rx.org_id
         and pr.is_approved
         and coalesce(pr.deactivated, false) = false
         and pr.role_key in ('owner', 'admin', 'optometrist')
    ) then
      raise exception 'Mapped approver % is not an active authorised reviewer for organisation %', v_actor, v_rx.org_id;
    end if;

    select string_agg(s.code, ', ' order by s.code) into v_codes
      from public.sales s
     where s.prescription_id = v_rx.id;

    update public.prescriptions
       set review_status = 'approved',
           approved_by = v_actor,
           approved_at = now()
     where id = v_rx.id
    returning to_jsonb(prescriptions) into v_new;

    insert into public.prescription_audit_log
      (org_id, prescription_id, action, old_values, new_values, performed_by, performed_at, reason)
    values
      (v_rx.org_id, v_rx.id, 'approved', to_jsonb(v_rx), v_new, v_actor, now(),
       p_reason || '; legacy Rx already used by sale ' || coalesce(v_codes, 'unknown'));

    insert into public.audit_log
      (org_id, user_id, table_name, row_id, action, old_data, new_data)
    values
      (v_rx.org_id, v_actor, 'prescriptions', v_rx.id,
       'RX_LEGACY_BACKFILL_APPROVED', to_jsonb(v_rx), v_new);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;
