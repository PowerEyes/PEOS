-- P0: server-side release gates. Even a crafted client update cannot mark an order ready/delivered or edit money fields.
create or replace function public.guard_sale_release() returns trigger language plpgsql set search_path = public as $$
declare v_trusted boolean := current_user not in ('anon','authenticated','public');
begin
  if new.kind = 'order' and new.status is distinct from old.status then
    if old.status in ('delivered','cancelled') and new.status is distinct from old.status then
      raise exception 'A % order cannot change status', old.status using errcode = '42501';
    end if;
    -- Stock-only orders (no lab work) are ready at sale time; anything with lab work must come through the lab workflow.
    if new.status = 'ready' and not v_trusted
       and exists (select 1 from lab_orders where sale_id = new.id and status not in ('ready','delivered','cancelled')) then
      raise exception 'Lab work / QC is not complete — use the workshop workflow' using errcode = '42501';
    end if;
    if new.status = 'delivered' and not v_trusted then
      raise exception 'Use the dispensing workflow (deliver_order) to hand over an order' using errcode = '42501';
    end if;
    if new.status = 'delivered' then
      if old.status <> 'ready' then raise exception 'Only orders marked ready can be delivered'; end if;
      if new.paid_total < new.grand_total
         and coalesce((select sum(amount) from online_payments where sale_id = new.id and status = 'paid'), 0) < new.grand_total then raise exception 'Balance of % is still due', (new.grand_total - new.paid_total); end if;
      if exists (select 1 from lab_orders where sale_id = new.id and status not in ('ready','delivered','cancelled')) then
        raise exception 'Lab work / QC is not complete for this order'; end if;
    end if;
  end if;
  -- Money fields must always agree with the posted payment rows (a client cannot invent a payment total or status).
  if not v_trusted and (new.paid_total is distinct from old.paid_total or new.payment_status is distinct from old.payment_status) then
    declare v_sum numeric := (select coalesce(sum(amount),0) from payments where sale_id = new.id);
    begin
      if new.paid_total is distinct from v_sum
         or new.payment_status is distinct from (case when v_sum >= new.grand_total and v_sum > 0 then 'paid' when v_sum > 0 then 'partial' else 'unpaid' end) then
        raise exception 'Payments are recorded through the payment workflow only' using errcode = '42501';
      end if;
    end;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_sale_release on public.sales;
create trigger trg_guard_sale_release before update on public.sales for each row execute function public.guard_sale_release();
