-- STAGING ONLY. Backfills historical prescription VA from linked eye exams using
-- the same aided-first/unaided-fallback rule as exam_va_to_prescription().
-- Only null prescription VA fields are written; existing clinical values win.

do $$
declare
  v_guard text := coalesce(current_setting('poweros.staging_repair', true), '');
  v_by text := coalesce(current_setting('poweros.staging_confirmed_by', true), '');
  v_count int := 0;
  r record;
begin
  if v_guard <> '1' then
    raise exception 'Refusing to run: set poweros.staging_repair = 1 via the staging runner';
  end if;
  if v_by = '' then raise exception 'Refusing to run: staging_confirmed_by is required'; end if;

  for r in
    select p.id, p.org_id,
           jsonb_build_object(
             'od_va_dist', p.od_va_dist, 'os_va_dist', p.os_va_dist,
             'od_va_near', p.od_va_near, 'os_va_near', p.os_va_near
           ) as before_data
      from public.prescriptions p
      join public.eye_examinations e
        on e.prescription_id = p.id and e.org_id = p.org_id
     where (p.od_va_dist is null and coalesce(e.va_od_dist_a, e.va_od_dist_ua) is not null)
        or (p.os_va_dist is null and coalesce(e.va_os_dist_a, e.va_os_dist_ua) is not null)
        or (p.od_va_near is null and coalesce(e.va_od_near_a, e.va_od_near_ua) is not null)
        or (p.os_va_near is null and coalesce(e.va_os_near_a, e.va_os_near_ua) is not null)
  loop
    insert into public.audit_log (org_id, table_name, row_id, action, old_data, new_data)
    values (r.org_id, 'prescriptions', r.id, 'STAGING_VA_BACKFILL', r.before_data,
            jsonb_build_object('confirmed_by', v_by, 'source', 'eye_examinations.prescription_id'));
    v_count := v_count + 1;
  end loop;

  update public.prescriptions p
     set od_va_dist = coalesce(p.od_va_dist, e.va_od_dist_a, e.va_od_dist_ua),
         os_va_dist = coalesce(p.os_va_dist, e.va_os_dist_a, e.va_os_dist_ua),
         od_va_near = coalesce(p.od_va_near, e.va_od_near_a, e.va_od_near_ua),
         os_va_near = coalesce(p.os_va_near, e.va_os_near_a, e.va_os_near_ua)
    from public.eye_examinations e
   where e.prescription_id = p.id
     and e.org_id = p.org_id
     and ((p.od_va_dist is null and coalesce(e.va_od_dist_a, e.va_od_dist_ua) is not null)
       or (p.os_va_dist is null and coalesce(e.va_os_dist_a, e.va_os_dist_ua) is not null)
       or (p.od_va_near is null and coalesce(e.va_od_near_a, e.va_od_near_ua) is not null)
       or (p.os_va_near is null and coalesce(e.va_os_near_a, e.va_os_near_ua) is not null));

  raise notice 'VA backfill audited % prescription row(s)', v_count;
end $$;
