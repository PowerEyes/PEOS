-- STAGING ONLY. Backfills customer.branch_id from the earliest attributable
-- sales/exam branch. Run AFTER the duplicate-phone merge. Rows with no
-- attributable branch are intentionally left null for manual review.

do $$
declare
  v_guard text := coalesce(current_setting('poweros.staging_repair', true), '');
  v_by text := coalesce(current_setting('poweros.staging_confirmed_by', true), '');
  r record;
  v_count int := 0;
begin
  if v_guard <> '1' then
    raise exception 'Refusing to run: set poweros.staging_repair = 1 via the staging runner';
  end if;
  if v_by = '' then raise exception 'Refusing to run: staging_confirmed_by is required'; end if;

  for r in
    with sources as (
      select c.id as customer_id, c.org_id, s.branch_id, s.created_at as at
        from public.customers c
        join public.sales s on s.customer_id = c.id and s.org_id = c.org_id
       where c.branch_id is null and s.branch_id is not null
      union all
      select c.id, c.org_id, e.branch_id, e.created_at
        from public.customers c
        join public.eye_examinations e on e.customer_id = c.id and e.org_id = c.org_id
       where c.branch_id is null and e.branch_id is not null
    ),
    derived as (
      select distinct on (customer_id) customer_id, org_id, branch_id, at
        from sources
       order by customer_id, at, branch_id
    )
    select d.*, c.branch_id as old_branch_id
      from derived d
      join public.customers c on c.id = d.customer_id
     where c.branch_id is null
  loop
    insert into public.audit_log (org_id, table_name, row_id, action, old_data, new_data)
    values (
      r.org_id, 'customers', r.customer_id, 'STAGING_BRANCH_BACKFILL',
      jsonb_build_object('branch_id', r.old_branch_id),
      jsonb_build_object('branch_id', r.branch_id, 'source_at', r.at, 'confirmed_by', v_by)
    );
    update public.customers set branch_id = r.branch_id where id = r.customer_id and branch_id is null;
    v_count := v_count + 1;
  end loop;

  raise notice 'Customer branch backfill audited % row(s)', v_count;
end $$;
