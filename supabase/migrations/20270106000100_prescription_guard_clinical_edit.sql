-- Fix: a clinician's clinical edit (which automatically resets approval to pending) was rejected by the
-- same trigger as an illegal approval change. Only an explicit approval-field change by the caller is refused.
CREATE OR REPLACE FUNCTION public.guard_prescription_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  -- SECURITY DEFINER reviewers and migration owners are trusted; direct PostgREST
  -- writes always run as anon/authenticated and must use set_prescription_review().
  v_trusted boolean := current_user not in ('anon', 'authenticated', 'public');
  v_attempt boolean;
begin
  if tg_op = 'INSERT' then
    if not v_trusted
       and (new.review_status = 'approved' or new.approved_by is not null) then
      raise exception 'Use set_prescription_review() to approve a prescription'
        using errcode = '42501';
    end if;

    if new.review_status is distinct from 'approved' then
      new.approved_by := null;
      new.approved_at := null;
    end if;

    return new;
  end if;

  -- Did the caller itself try to change the approval fields? (decided before the automatic reset below)
  v_attempt := new.review_status is distinct from old.review_status
            or new.approved_by is distinct from old.approved_by
            or new.approved_at is distinct from old.approved_at;

  -- A clinical edit invalidates an earlier approval.
  if (old.od_sph, old.od_cyl, old.od_axis, old.od_add,
      old.os_sph, old.os_cyl, old.os_axis, old.os_add,
      old.od_va_dist, old.od_va_near, old.os_va_dist, old.os_va_near,
      old.pd_far, old.pd_near, old.valid_till)
     is distinct from
     (new.od_sph, new.od_cyl, new.od_axis, new.od_add,
      new.os_sph, new.os_cyl, new.os_axis, new.os_add,
      new.od_va_dist, new.od_va_near, new.os_va_dist, new.os_va_near,
      new.pd_far, new.pd_near, new.valid_till) then

    new.review_status := 'pending';
    new.approved_by := null;
    new.approved_at := null;

    insert into public.prescription_audit_log
      (org_id, prescription_id, action, old_values, new_values, performed_by, performed_at, reason)
    values
      (new.org_id, new.id, 'corrected', to_jsonb(old), to_jsonb(new), auth.uid(), now(),
       'Clinical values changed; prior approval reset by 20270101000010_prescription_approval_resolution.sql');
  end if;

  if not v_trusted and v_attempt then
    raise exception 'Use set_prescription_review() to change prescription approval'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;
