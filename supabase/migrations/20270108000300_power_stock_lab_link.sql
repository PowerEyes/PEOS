-- Connect exact-power lens stock to the sale → lab flow.
-- Rule: when a lab order is created, each eye's lens is reserved from branch power stock if an exact match is available.
--       Fully reserved orders skip "to buy" and go straight to "received". Reserved lenses are consumed when edging starts and
--       released if the lab order is cancelled. New stock arriving fills waiting orders oldest-first.

alter table public.lab_orders add column if not exists power_stock_state text not null default 'none'
  check (power_stock_state in ('none','partial','reserved','consumed','released'));

create table if not exists public.lab_power_reservations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  lab_order_id uuid not null references lab_orders(id) on delete cascade,
  eye text not null check (eye in ('od','os')),
  stock_id uuid not null references lens_power_stock(id),
  status text not null default 'reserved' check (status in ('reserved','consumed','released')),
  created_at timestamptz not null default now(),
  unique (lab_order_id, eye)
);
alter table public.lab_power_reservations enable row level security;
drop policy if exists lpr_sel on public.lab_power_reservations;
create policy lpr_sel on public.lab_power_reservations for select to authenticated using (org_id = public.current_org());
revoke insert, update, delete on public.lab_power_reservations from anon, authenticated;

create or replace function public.try_reserve_lab_order(p_lab uuid) returns void
language plpgsql security definer set search_path = public as $$
declare lo lab_orders%rowtype; e text; v_sph numeric; v_cyl numeric; v_axis int; v_add numeric; v_stock uuid; v_need int := 0; v_have int := 0;
begin
  select * into lo from lab_orders where id = p_lab for update;
  if not found or lo.lens_package_id is null or lo.status <> 'to_buy' then return; end if;
  foreach e in array array['od','os'] loop
    v_sph := case e when 'od' then lo.od_sph else lo.os_sph end;
    if v_sph is null then continue; end if;
    v_need := v_need + 1;
    if exists (select 1 from lab_power_reservations where lab_order_id = p_lab and eye = e and status = 'reserved') then v_have := v_have + 1; continue; end if;
    v_cyl := coalesce(case e when 'od' then lo.od_cyl else lo.os_cyl end, 0);
    v_axis := case when v_cyl = 0 then 0 else coalesce(case e when 'od' then lo.od_axis else lo.os_axis end, 0) end;
    v_add := coalesce(case e when 'od' then lo.od_add else lo.os_add end, 0);
    select id into v_stock from lens_power_stock
      where org_id = lo.org_id and branch_id = lo.branch_id and lens_package_id = lo.lens_package_id
        and sph = v_sph and cyl = v_cyl and axis = v_axis and add_power = v_add and qty - reserved >= 1
      for update skip locked limit 1;
    if v_stock is null then continue; end if;
    update lens_power_stock set reserved = reserved + 1, updated_at = now() where id = v_stock;
    insert into lens_power_movements(org_id, stock_id, delta, reason, note) values (lo.org_id, v_stock, 1, 'reserve', 'Lab '||lo.code||' '||e);
    insert into lab_power_reservations(org_id, lab_order_id, eye, stock_id) values (lo.org_id, p_lab, e, v_stock);
    v_have := v_have + 1;
  end loop;
  if v_need = 0 then return; end if;
  update lab_orders set power_stock_state = case when v_have = 0 then 'none' when v_have < v_need then 'partial' else 'reserved' end where id = p_lab;
  if v_have = v_need then
    update lab_orders set status = 'received', received_at = now(), supplier_name = coalesce(supplier_name, 'In-house stock') where id = p_lab;
    insert into lab_events(org_id, lab_order_id, from_status, to_status, note) values (lo.org_id, p_lab, 'to_buy', 'received', 'Lenses reserved from branch power stock');
  end if;
end $$;

create or replace function public.trg_lab_reserve() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin perform public.try_reserve_lab_order(new.id);
  exception when others then null;   -- stock allocation must never block a sale
  end;
  return null;
end $$;
drop trigger if exists trg_lab_reserve on public.lab_orders;
create trigger trg_lab_reserve after insert on public.lab_orders for each row execute function public.trg_lab_reserve();

create or replace function public.trg_lab_consume_release() returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status in ('edging','fitting','qc','ready','delivered') then
    for r in select * from lab_power_reservations where lab_order_id = new.id and status = 'reserved' loop
      update lens_power_stock set qty = qty - 1, reserved = reserved - 1, updated_at = now() where id = r.stock_id;
      insert into lens_power_movements(org_id, stock_id, delta, reason, note) values (new.org_id, r.stock_id, -1, 'sale', 'Lab '||new.code||' '||r.eye);
      update lab_power_reservations set status = 'consumed' where id = r.id;
    end loop;
    update lab_orders set power_stock_state = 'consumed' where id = new.id and exists (select 1 from lab_power_reservations where lab_order_id = new.id and status = 'consumed') and power_stock_state <> 'consumed';
  elsif new.status = 'cancelled' then
    for r in select * from lab_power_reservations where lab_order_id = new.id and status = 'reserved' loop
      update lens_power_stock set reserved = reserved - 1, updated_at = now() where id = r.stock_id;
      insert into lens_power_movements(org_id, stock_id, delta, reason, note) values (new.org_id, r.stock_id, -1, 'release', 'Lab '||new.code||' cancelled');
      update lab_power_reservations set status = 'released' where id = r.id;
    end loop;
    update lab_orders set power_stock_state = 'released' where id = new.id and exists (select 1 from lab_power_reservations where lab_order_id = new.id and status = 'released');
  end if;
  return null;
end $$;
drop trigger if exists trg_lab_consume_release on public.lab_orders;
create trigger trg_lab_consume_release after update of status on public.lab_orders for each row execute function public.trg_lab_consume_release();

-- New stock fills waiting orders, oldest first.
create or replace function public.allocate_waiting_lab_orders(p_branch uuid, p_package uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from lab_orders where branch_id = p_branch and lens_package_id = p_package and status = 'to_buy' order by created_at, id loop
    perform public.try_reserve_lab_order(r.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.try_reserve_lab_order(uuid), public.allocate_waiting_lab_orders(uuid,uuid) from public, anon, authenticated;

create or replace function public.adjust_power_stock(p_branch uuid, p_package uuid, p_product uuid, p_sph numeric, p_cyl numeric, p_axis int, p_add numeric, p_delta int, p_reason text, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_org uuid := public.current_org();
begin
  if not public.can_access_branch(p_branch) then raise exception 'No access to this branch' using errcode = '42501'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'Quantity change cannot be zero'; end if;
  if p_reason in ('adjustment','damage') and coalesce(trim(p_note),'') = '' then raise exception 'A note is required for adjustments and damage'; end if;
  if p_reason not in ('opening','purchase','sale','return','adjustment','damage') then raise exception 'Invalid reason'; end if;
  insert into lens_power_stock(org_id, branch_id, lens_package_id, product_id, sph, cyl, axis, add_power, qty)
    values (v_org, p_branch, p_package, p_product, p_sph, coalesce(p_cyl,0), coalesce(p_axis,0), coalesce(p_add,0), greatest(p_delta,0))
  on conflict (org_id, branch_id, coalesce(lens_package_id, product_id), sph, cyl, axis, add_power) do update set qty = lens_power_stock.qty + p_delta, updated_at = now()
  returning id into v_id;
  insert into lens_power_movements(org_id, stock_id, delta, reason, note) values (v_org, v_id, p_delta, p_reason, p_note);
  if p_delta > 0 and p_package is not null then perform public.allocate_waiting_lab_orders(p_branch, p_package); end if;
  return v_id;
exception when check_violation then raise exception 'Not enough stock at this power (or reserved units would be left uncovered)';
end $$;
revoke execute on function public.adjust_power_stock(uuid,uuid,uuid,numeric,numeric,int,numeric,int,text,text) from public, anon;
grant execute on function public.adjust_power_stock(uuid,uuid,uuid,numeric,numeric,int,numeric,int,text,text) to authenticated;

-- Lab orders still needing lenses bought (drives purchasing)
create or replace view public.lab_power_shortfalls with (security_invoker = true) as
select lo.id as lab_order_id, lo.org_id, lo.branch_id, lo.code, lo.lens_package_id, lo.lens_desc, lo.created_at, lo.power_stock_state,
  lo.od_sph, lo.od_cyl, lo.od_axis, lo.od_add, lo.os_sph, lo.os_cyl, lo.os_axis, lo.os_add
from lab_orders lo where lo.status = 'to_buy' and lo.lens_package_id is not null;
grant select on public.lab_power_shortfalls to authenticated;
