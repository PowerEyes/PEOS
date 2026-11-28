-- STAGING ONLY. Never run against production or the live development database.
-- Requires the staging runner's session flags plus an accountant/finance ticket
-- reference in poweros.finance_approval_ref. All changes are audited; no rows
-- are deleted and no cashbook/credit-note history is rewritten.

do $$
declare
  v_sale sales%rowtype;
  v_cn credit_notes%rowtype;
  v_refund numeric(12,2);
  v_new_paid numeric(12,2);
  v_new_status text;
  v_ref text;
begin
  if coalesce(current_setting('poweros.staging_repair', true), '') <> '1' then
    raise exception 'Refusing to run: set poweros.staging_repair = 1 via scripts/run-staging-migrations.mjs';
  end if;
  if coalesce(current_setting('poweros.staging_confirmed_by', true), '') = '' then
    raise exception 'Refusing to run: staging_confirmed_by is required';
  end if;
  v_ref := nullif(btrim(coalesce(current_setting('poweros.finance_approval_ref', true), '')), '');
  if v_ref is null then
    raise exception 'Refusing to run: finance approval reference is required';
  end if;

  select * into v_sale from public.sales where code = 'ORD-0003';
  if not found then raise exception 'ORD-0003 not found; inspect before repairing'; end if;

  select * into v_cn
    from public.credit_notes
   where code = 'CN-0001'
     and original_sale_id = v_sale.id
     and org_id = v_sale.org_id;
  if not found then raise exception 'CN-0001 is not linked to ORD-0003; inspect before repairing'; end if;
  if v_cn.status <> 'refunded' then
    raise exception 'CN-0001 status is %, expected refunded', v_cn.status;
  end if;

  select coalesce(sum(amount), 0) into v_refund
    from public.cashbook
   where org_id = v_sale.org_id
     and source = 'refund'
     and source_id = v_cn.id
     and direction = 'out';
  v_refund := coalesce(nullif(v_refund, 0), v_cn.grand_total);
  if v_refund <= 0 then raise exception 'Refund amount is not positive; inspect before repairing'; end if;
  if v_sale.paid_total < v_refund then
    raise exception 'Refund % exceeds paid_total % on ORD-0003', v_refund, v_sale.paid_total;
  end if;

  v_new_paid := round(v_sale.paid_total - v_refund, 2);
  v_new_status := case
    when v_new_paid <= 0 then 'unpaid'
    when v_new_paid >= v_sale.grand_total then 'paid'
    else 'partial'
  end;

  insert into public.audit_log (org_id, table_name, row_id, action, old_data, new_data)
  values (
    v_sale.org_id, 'sales', v_sale.id, 'STAGING_REFUND_REPAIR',
    jsonb_build_object('code', v_sale.code, 'paid_total', v_sale.paid_total, 'payment_status', v_sale.payment_status),
    jsonb_build_object('code', v_sale.code, 'paid_total', v_new_paid, 'payment_status', v_new_status,
                       'credit_note', v_cn.code, 'refund_amount', v_refund, 'approval_ref', v_ref)
  );

  update public.sales
     set paid_total = v_new_paid, payment_status = v_new_status
   where id = v_sale.id;
end $$;

-- Post-condition: the sale must agree with the posted refund.
do $$
declare v_sale sales%rowtype; v_refund numeric(12,2);
begin
  select * into v_sale from public.sales where code = 'ORD-0003';
  select coalesce(sum(amount), 0) into v_refund
    from public.cashbook
   where org_id = v_sale.org_id and source = 'refund' and source_id in (
     select id from public.credit_notes where code = 'CN-0001' and original_sale_id = v_sale.id
   ) and direction = 'out';
  if round(v_sale.paid_total + v_refund, 2) <> round(v_sale.grand_total, 2) then
    raise exception 'Repair failed: paid_total % + refund % <> grand_total %',
      v_sale.paid_total, v_refund, v_sale.grand_total;
  end if;
end $$;
