-- P1: append-only stock ledger, lots/expiry (FEFO), display slots, repair estimate approval, GRN idempotency.

-- ── Stock ledger: append-only, corrections by reversal only ──
alter table public.stock_movements add column if not exists reverses_id bigint references public.stock_movements(id);
create unique index if not exists stock_movements_one_reversal on public.stock_movements (reverses_id) where reverses_id is not null;
create or replace function public.stock_ledger_immutable() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon','authenticated','public') then
    if tg_op = 'DELETE' then return old; else return new; end if;  -- service/maintenance paths only
  end if;
  raise exception 'The stock ledger is append-only — post a reversal instead' using errcode = '42501';
end $$;
drop trigger if exists trg_stock_ledger_immutable on public.stock_movements;
create trigger trg_stock_ledger_immutable before update or delete on public.stock_movements for each row execute function public.stock_ledger_immutable();
revoke update, delete on public.stock_movements from anon, authenticated;

create or replace function public.reverse_stock_movement(p_id bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = public as $$
declare m stock_movements%rowtype; v_new bigint;
begin
  if not (public.is_manager() or public.is_admin()) then raise exception 'Only a manager or admin can reverse a stock movement' using errcode = '42501'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'A reason is required'; end if;
  select * into m from stock_movements where id = p_id and org_id = public.current_org();
  if not found then raise exception 'Movement not found'; end if;
  if m.reverses_id is not null then raise exception 'A reversal cannot itself be reversed'; end if;
  if exists (select 1 from stock_movements where reverses_id = p_id) then raise exception 'This movement was already reversed'; end if;
  insert into stock_movements(org_id, branch_id, product_id, delta, reason, note, reverses_id)
    values (m.org_id, m.branch_id, m.product_id, -m.delta, 'adjustment', 'Reversal of #'||p_id||': '||p_reason, p_id) returning id into v_new;
  return v_new;
end $$;
revoke execute on function public.reverse_stock_movement(bigint,text) from public, anon;
grant execute on function public.reverse_stock_movement(bigint,text) to authenticated;

-- ── Lots & expiry ──
create table if not exists public.stock_lots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  product_id uuid not null references products(id),
  lot_no text not null check (length(trim(lot_no)) > 0),
  expiry_date date,
  qty_received int not null check (qty_received > 0),
  qty_on_hand int not null check (qty_on_hand >= 0),
  quarantined boolean not null default false, quarantine_reason text,
  received_at timestamptz not null default now(), created_by uuid default auth.uid(),
  unique (org_id, branch_id, product_id, lot_no)
);
create index if not exists stock_lots_fefo on public.stock_lots (org_id, branch_id, product_id, expiry_date) where qty_on_hand > 0;
alter table public.stock_lots enable row level security;
drop policy if exists stock_lots_sel on public.stock_lots;
create policy stock_lots_sel on public.stock_lots for select to authenticated using (org_id = public.current_org() and public.can_access_branch(branch_id));
revoke insert, update, delete on public.stock_lots from anon, authenticated;

-- Lot-tracking is a refinement of branch stock: lot quantities never exceed it and booking a lot does not move stock by itself.
create or replace function public.receive_lot(p_branch uuid, p_product uuid, p_lot text, p_expiry date, p_qty int) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_stock int; v_lots int;
begin
  if not public.can_access_branch(p_branch) then raise exception 'No access to this branch' using errcode = '42501'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  if p_expiry is not null and p_expiry <= current_date then raise exception 'Cannot receive an already-expired lot'; end if;
  select coalesce(qty,0) into v_stock from stock where branch_id = p_branch and product_id = p_product;
  select coalesce(sum(qty_on_hand),0) into v_lots from stock_lots where branch_id = p_branch and product_id = p_product;
  if v_lots + p_qty > coalesce(v_stock,0) then raise exception 'Lot quantity exceeds branch stock (% on hand, % already in lots) — receive the stock first', coalesce(v_stock,0), v_lots; end if;
  insert into stock_lots(org_id, branch_id, product_id, lot_no, expiry_date, qty_received, qty_on_hand)
    values (public.current_org(), p_branch, p_product, trim(p_lot), p_expiry, p_qty, p_qty)
    on conflict (org_id, branch_id, product_id, lot_no) do update set qty_received = stock_lots.qty_received + p_qty, qty_on_hand = stock_lots.qty_on_hand + p_qty, expiry_date = coalesce(stock_lots.expiry_date, excluded.expiry_date)
    returning id into v_id;
  return v_id;
end $$;

-- First-expiry-first-out: takes from unexpired, non-quarantined lots; returns the allocation.
create or replace function public.consume_lots_fefo(p_branch uuid, p_product uuid, p_qty int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_left int := p_qty; v_take int; v_out jsonb := '[]';
begin
  if not public.can_access_branch(p_branch) then raise exception 'No access to this branch' using errcode = '42501'; end if;
  if p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  for r in select id, lot_no, expiry_date, qty_on_hand from stock_lots
            where org_id = public.current_org() and branch_id = p_branch and product_id = p_product
              and qty_on_hand > 0 and not quarantined and (expiry_date is null or expiry_date > current_date)
            order by expiry_date nulls last, received_at for update loop
    exit when v_left = 0;
    v_take := least(v_left, r.qty_on_hand);
    update stock_lots set qty_on_hand = qty_on_hand - v_take where id = r.id;
    v_out := v_out || jsonb_build_object('lot_id', r.id, 'lot_no', r.lot_no, 'expiry', r.expiry_date, 'qty', v_take);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then raise exception 'Not enough unexpired, released lot stock (% short)', v_left; end if;
  return v_out;
end $$;

create or replace function public.quarantine_lot(p_id uuid, p_on boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_manager() or public.is_admin()) then raise exception 'Only a manager or admin can quarantine stock' using errcode = '42501'; end if;
  if p_on and coalesce(trim(p_reason),'') = '' then raise exception 'A reason is required'; end if;
  update stock_lots set quarantined = p_on, quarantine_reason = case when p_on then p_reason end where id = p_id and org_id = public.current_org();
  if not found then raise exception 'Lot not found'; end if;
end $$;
do $$ declare f text; begin foreach f in array array['receive_lot(uuid,uuid,text,date,int)','consume_lots_fefo(uuid,uuid,int)','quarantine_lot(uuid,boolean,text)'] loop
  execute format('revoke execute on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop; end $$;

create or replace view public.stock_balances with (security_invoker = true) as
  select s.org_id, s.branch_id, s.product_id, s.qty as on_hand,
    coalesce(sum(l.qty_on_hand) filter (where not l.quarantined and (l.expiry_date is null or l.expiry_date > current_date)),0)::int as sellable_lot_qty,
    coalesce(sum(l.qty_on_hand) filter (where l.expiry_date <= current_date),0)::int as expired_qty,
    coalesce(sum(l.qty_on_hand) filter (where l.quarantined),0)::int as quarantined_qty
  from stock s left join stock_lots l on l.branch_id = s.branch_id and l.product_id = s.product_id
  group by s.org_id, s.branch_id, s.product_id, s.qty;
grant select on public.stock_balances to authenticated;

-- ── GRN idempotency ──
alter table public.purchase_order_receipts add column if not exists idempotency_key text;
create unique index if not exists por_idem on public.purchase_order_receipts (po_id, idempotency_key) where idempotency_key is not null;

-- ── Display slots (floor → zone → rack → tray → slot), one unit per slot ──
create table if not exists public.display_slots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  floor text not null default 'G', zone text not null, rack text not null, tray text not null default '1', slot text not null,
  code text generated always as (upper(floor||'-'||zone||'-'||rack||'-'||tray||'-'||slot)) stored,
  active boolean not null default true, created_at timestamptz not null default now(),
  unique (org_id, branch_id, code)
);
create table if not exists public.display_assignments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  slot_id uuid not null references display_slots(id),
  product_id uuid not null references products(id),
  unit_ref text not null check (length(trim(unit_ref)) > 0),
  assigned_by uuid default auth.uid(), assigned_at timestamptz not null default now(),
  released_at timestamptz, release_reason text
);
create unique index if not exists display_one_unit_per_slot on public.display_assignments (slot_id) where released_at is null;
create unique index if not exists display_one_slot_per_unit on public.display_assignments (org_id, unit_ref) where released_at is null;
do $$ declare t text; begin foreach t in array array['display_slots','display_assignments'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists %I on public.%I', t||'_sel', t);
  execute format('create policy %I on public.%I for select to authenticated using (org_id = public.current_org())', t||'_sel', t);
  execute format('drop policy if exists %I on public.%I', t||'_ins', t);
  execute format('revoke update, delete on public.%I from anon, authenticated', t);
end loop; end $$;
create policy display_slots_ins on public.display_slots for insert to authenticated with check (org_id = public.current_org() and public.can_access_branch(branch_id) and (public.is_manager() or public.is_admin()));

create or replace function public.assign_display_slot(p_code text, p_branch uuid, p_unit text, p_product uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_slot uuid; v_id uuid;
begin
  if not public.can_access_branch(p_branch) then raise exception 'No access to this branch' using errcode = '42501'; end if;
  select id into v_slot from display_slots where org_id = public.current_org() and branch_id = p_branch and code = upper(trim(p_code)) and active;
  if v_slot is null then raise exception 'Unknown slot code'; end if;
  begin
    insert into display_assignments(org_id, slot_id, product_id, unit_ref) values (public.current_org(), v_slot, p_product, trim(p_unit)) returning id into v_id;
  exception when unique_violation then raise exception 'That slot is occupied, or this unit is already placed in another slot'; end;
  return v_id;
end $$;
create or replace function public.release_display_slot(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_reason),'') = '' then raise exception 'A reason is required (sold, moved, damaged…)'; end if;
  update display_assignments set released_at = now(), release_reason = p_reason where id = p_id and org_id = public.current_org() and released_at is null;
  if not found then raise exception 'Assignment not found or already released'; end if;
end $$;
do $$ declare f text; begin foreach f in array array['assign_display_slot(text,uuid,text,uuid)','release_display_slot(uuid,text)'] loop
  execute format('revoke execute on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop; end $$;

-- ── Repair estimate approval gate ──
alter table public.repairs add column if not exists estimate_approved_at timestamptz, add column if not exists estimate_approved_by uuid,
  add column if not exists estimate_approved_via text check (estimate_approved_via in ('in_person','phone','whatsapp'));
create or replace function public.approve_repair_estimate(p_id uuid, p_via text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_via not in ('in_person','phone','whatsapp') then raise exception 'Say how the customer approved'; end if;
  update repairs set estimate_approved_at = now(), estimate_approved_by = auth.uid(), estimate_approved_via = p_via, technician_notes = coalesce(technician_notes||E'\n','') || 'Estimate approved ('||p_via||')'||coalesce(': '||p_note,'')
   where id = p_id and org_id = public.current_org() and public.can_access_branch(branch_id);
  if not found then raise exception 'Repair not found'; end if;
end $$;
revoke execute on function public.approve_repair_estimate(uuid,text,text) from public, anon;
grant execute on function public.approve_repair_estimate(uuid,text,text) to authenticated;

create or replace function public.guard_repair_photos() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'in_progress' and coalesce(array_length(new.images,1),0) = 0 then raise exception 'Add at least one intake photo before starting the repair'; end if;
    if new.status = 'in_progress' and (coalesce(new.repair_charges,0) + coalesce(new.parts_cost,0)) > 0 and new.estimate_approved_at is null then raise exception 'The customer must approve the estimate before work starts'; end if;
    if new.status = 'ready' and coalesce(array_length(new.after_images,1),0) = 0 then raise exception 'Add a proof-of-fix photo before marking the repair ready'; end if;
  end if;
  return new;
end $$;

-- ── Atomic goods receipt: lock PO, validate, book stock, update lines, write GRN — all-or-nothing, idempotent by key ──
create or replace function public.receive_po_goods(p_po uuid, p_lines jsonb, p_note text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare po purchase_orders%rowtype; r jsonb; l jsonb; v_qty int; v_rem int; v_new jsonb := '[]'; v_full boolean := true; v_rec jsonb := '[]'; v_found boolean;
begin
  select * into po from purchase_orders where id = p_po and org_id = public.current_org() for update;
  if not found then raise exception 'Purchase order not found'; end if;
  if not public.can_access_branch(po.branch_id) then raise exception 'No access to this branch' using errcode = '42501'; end if;
  if p_key is not null and exists (select 1 from purchase_order_receipts where po_id = p_po and idempotency_key = p_key) then
    return jsonb_build_object('duplicate', true);
  end if;
  if po.status not in ('approved','partially_received') then raise exception 'Goods can only be received against an approved order (status: %)', po.status; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Enter the quantities received'; end if;
  for r in select * from jsonb_array_elements(p_lines) loop
    v_qty := (r->>'qty')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'Every received quantity must be above zero'; end if;
    v_found := false;
    for l in select * from jsonb_array_elements(po.lines) loop
      if l->>'product_id' = r->>'product_id' then v_found := true;
        v_rem := coalesce((l->>'qty')::int,0) - coalesce((l->>'received_qty')::int,0);
        if v_qty > v_rem then raise exception 'Only % unit(s) remain to receive on %', v_rem, po.po_no; end if;
      end if;
    end loop;
    if not v_found then raise exception 'Product is not on this purchase order'; end if;
  end loop;
  for l in select * from jsonb_array_elements(po.lines) loop
    v_qty := 0;
    for r in select * from jsonb_array_elements(p_lines) loop if r->>'product_id' = l->>'product_id' then v_qty := v_qty + (r->>'qty')::int; end if; end loop;
    if v_qty > 0 then
      insert into stock_movements(org_id, branch_id, product_id, delta, reason, note) values (po.org_id, po.branch_id, (l->>'product_id')::uuid, v_qty, 'purchase', 'PO '||po.po_no);
      l := jsonb_set(l, '{received_qty}', to_jsonb(coalesce((l->>'received_qty')::int,0) + v_qty));
      v_rec := v_rec || jsonb_build_object('product_id', l->>'product_id', 'qty', v_qty, 'rate', coalesce((l->>'rate')::numeric,0));
    end if;
    if coalesce((l->>'received_qty')::int,0) < coalesce((l->>'qty')::int,0) then v_full := false; end if;
    v_new := v_new || l;
  end loop;
  update purchase_orders set lines = v_new, status = case when v_full then 'received' else 'partially_received' end, received_at = case when v_full then now() else received_at end where id = p_po;
  insert into purchase_order_receipts(org_id, po_id, branch_id, lines, note, idempotency_key) values (po.org_id, p_po, po.branch_id, v_rec, p_note, p_key);
  return jsonb_build_object('duplicate', false, 'fully_received', v_full, 'lines', v_new);
end $$;
revoke execute on function public.receive_po_goods(uuid,jsonb,text,text) from public, anon;
grant execute on function public.receive_po_goods(uuid,jsonb,text,text) to authenticated;
