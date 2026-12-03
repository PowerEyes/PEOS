-- P1: lens power-grid stock, purchase requests, three-state orders + partial line fulfilment.

-- ══ 1. Lens power-grid stock (exact SPH/CYL/AXIS/ADD per lens package or contact-lens product) ══
create table if not exists public.lens_power_stock (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  lens_package_id uuid references lens_packages(id),
  product_id uuid references products(id),
  sph numeric(4,2) not null check (sph between -30 and 30 and mod(sph*100, 25) = 0),
  cyl numeric(4,2) not null default 0 check (cyl between -10 and 10 and mod(cyl*100, 25) = 0),
  axis int not null default 0 check (axis between 0 and 180),
  add_power numeric(3,2) not null default 0 check (add_power between 0 and 4 and mod(add_power*100, 25) = 0),
  qty int not null default 0 check (qty >= 0),
  reserved int not null default 0 check (reserved >= 0),
  updated_at timestamptz not null default now(),
  check ((lens_package_id is null) <> (product_id is null)),
  check (reserved <= qty),
  check (cyl = 0 or axis between 1 and 180)
);
create unique index if not exists lens_power_stock_uq on public.lens_power_stock
  (org_id, branch_id, coalesce(lens_package_id, product_id), sph, cyl, axis, add_power);
create table if not exists public.lens_power_movements (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references organizations(id),
  stock_id uuid not null references lens_power_stock(id),
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('opening','purchase','sale','return','adjustment','damage','reserve','release')),
  note text, created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
do $$ declare t text; begin foreach t in array array['lens_power_stock','lens_power_movements'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('drop policy if exists %I on public.%I', t||'_sel', t);
  execute format('create policy %I on public.%I for select to authenticated using (org_id = public.current_org())', t||'_sel', t);
  execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
end loop; end $$;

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
  return v_id;
exception when check_violation then raise exception 'Not enough stock at this power (or reserved units would be left uncovered)';
end $$;

create or replace function public.reserve_power_stock(p_stock uuid, p_qty int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  update lens_power_stock set reserved = reserved + p_qty, updated_at = now() where id = p_stock and org_id = public.current_org() and public.can_access_branch(branch_id) and qty - reserved >= p_qty;
  if not found then raise exception 'Not enough available stock at this power to reserve'; end if;
  insert into lens_power_movements(org_id, stock_id, delta, reason) values (public.current_org(), p_stock, p_qty, 'reserve');
end $$;
create or replace function public.release_power_stock(p_stock uuid, p_qty int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  update lens_power_stock set reserved = reserved - p_qty, updated_at = now() where id = p_stock and org_id = public.current_org() and public.can_access_branch(branch_id) and reserved >= p_qty;
  if not found then raise exception 'Nothing reserved at this power to release'; end if;
  insert into lens_power_movements(org_id, stock_id, delta, reason) values (public.current_org(), p_stock, -p_qty, 'release');
end $$;
do $$ declare f text; begin foreach f in array array['adjust_power_stock(uuid,uuid,uuid,numeric,numeric,int,numeric,int,text,text)','reserve_power_stock(uuid,int)','release_power_stock(uuid,int)'] loop
  execute format('revoke execute on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop; end $$;

-- ══ 2. Purchase requests: request → approve → convert to draft PO ══
create table if not exists public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  code text, title text not null,
  supplier_id uuid references suppliers(id), supplier_name text,
  lines jsonb not null default '[]',   -- [{product_id, description, qty, rate, tax_pct}]
  status text not null default 'draft' check (status in ('draft','submitted','approved','rejected','converted')),
  requested_by uuid default auth.uid(), submitted_at timestamptz,
  decided_by uuid, decided_at timestamptz, decision_note text,
  po_id uuid references purchase_orders(id),
  created_at timestamptz not null default now()
);
alter table public.purchase_requests enable row level security;
drop policy if exists pr_sel on public.purchase_requests; drop policy if exists pr_ins on public.purchase_requests;
create policy pr_sel on public.purchase_requests for select to authenticated using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy pr_ins on public.purchase_requests for insert to authenticated with check (org_id = public.current_org() and public.can_access_branch(branch_id) and status = 'draft' and requested_by = auth.uid());
revoke update, delete on public.purchase_requests from anon, authenticated;

create or replace function public.pr_before() returns trigger language plpgsql set search_path = public as $$
begin
  if new.code is null then new.code := public.next_code(new.org_id, 'purchase_request', 'PR-'); end if;
  return new;
end $$;
drop trigger if exists trg_pr_before on public.purchase_requests;
create trigger trg_pr_before before insert on public.purchase_requests for each row execute function public.pr_before();

create or replace function public.submit_purchase_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r purchase_requests%rowtype;
begin
  select * into r from purchase_requests where id = p_id and org_id = public.current_org() and public.can_access_branch(branch_id) for update;
  if not found then raise exception 'Request not found'; end if;
  if r.requested_by <> auth.uid() and not (public.is_manager() or public.is_admin()) then raise exception 'Only the requester can submit this' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft can be submitted'; end if;
  if jsonb_typeof(r.lines) <> 'array' or jsonb_array_length(r.lines) = 0 then raise exception 'Add at least one line'; end if;
  update purchase_requests set status = 'submitted', submitted_at = now() where id = p_id;
end $$;

create or replace function public.decide_purchase_request(p_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare r purchase_requests%rowtype;
begin
  if not (public.is_manager() or public.is_admin()) then raise exception 'Only a manager or admin can decide a purchase request' using errcode = '42501'; end if;
  select * into r from purchase_requests where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'submitted' then raise exception 'Only a submitted request can be decided'; end if;
  if r.requested_by = auth.uid() and not public.is_admin() then raise exception 'You cannot approve your own request' using errcode = '42501'; end if;
  if not p_approve and coalesce(trim(p_note),'') = '' then raise exception 'A reason is required to reject'; end if;
  update purchase_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_id;
end $$;

create or replace function public.convert_purchase_request(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare r purchase_requests%rowtype; v_po uuid; v_lines jsonb := '[]'; l jsonb; v_sub numeric := 0; v_tax numeric := 0; v_name text;
begin
  if not (public.is_manager() or public.is_admin()) then raise exception 'Only a manager or admin can raise a purchase order' using errcode = '42501'; end if;
  select * into r from purchase_requests where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Request not found'; end if;
  if r.status <> 'approved' then raise exception 'Only an approved request can become a purchase order'; end if;
  v_name := coalesce(r.supplier_name, (select name from suppliers where id = r.supplier_id));
  if v_name is null then raise exception 'Choose a supplier before raising the purchase order'; end if;
  for l in select * from jsonb_array_elements(r.lines) loop
    v_lines := v_lines || (l || jsonb_build_object('received_qty', 0));
    v_sub := v_sub + coalesce((l->>'qty')::numeric,0) * coalesce((l->>'rate')::numeric,0);
    v_tax := v_tax + coalesce((l->>'qty')::numeric,0) * coalesce((l->>'rate')::numeric,0) * coalesce((l->>'tax_pct')::numeric,0) / 100;
  end loop;
  insert into purchase_orders(org_id, branch_id, supplier_id, supplier_name, status, lines, subtotal, taxable_value, cgst_amount, sgst_amount, igst_amount, grand_total, notes, created_by)
    values (r.org_id, r.branch_id, r.supplier_id, v_name, 'draft', v_lines, round(v_sub,2), round(v_sub,2), round(v_tax/2,2), round(v_tax/2,2), 0, round(v_sub+v_tax,2), 'From purchase request '||r.code, auth.uid())
    returning id into v_po;
  update purchase_requests set status = 'converted', po_id = v_po where id = p_id;
  return v_po;
end $$;
do $$ declare f text; begin foreach f in array array['submit_purchase_request(uuid)','decide_purchase_request(uuid,boolean,text)','convert_purchase_request(uuid)'] loop
  execute format('revoke execute on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f); end loop; end $$;

-- ══ 3. Three order state machines + partial line fulfilment ══
alter table public.sale_lines add column if not exists fulfilled_qty int not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sale_lines_fulfilled_chk') then
    alter table public.sale_lines add constraint sale_lines_fulfilled_chk check (fulfilled_qty between 0 and qty); end if;
end $$;

create or replace view public.sale_order_states with (security_invoker = true) as
select s.id as sale_id, s.org_id, s.branch_id, s.code, s.status as legacy_status, s.grand_total, s.paid_total,
  case when s.grand_total > 0 and s.paid_total >= s.grand_total then 'paid' when s.paid_total > 0 then 'partial' else 'unpaid' end as payment_state,
  case
    when not exists (select 1 from lab_orders lo where lo.sale_id = s.id and lo.status <> 'cancelled') then 'not_required'
    when not exists (select 1 from lab_orders lo where lo.sale_id = s.id and lo.status not in ('ready','delivered','cancelled')) then 'done'
    when exists (select 1 from lab_orders lo where lo.sale_id = s.id and lo.status = 'qc') then 'in_qc'
    when exists (select 1 from lab_orders lo where lo.sale_id = s.id and lo.status in ('to_buy','ordered')) then 'awaiting_lens'
    else 'in_workshop' end as production_state,
  case
    when s.status = 'cancelled' then 'cancelled'
    when s.status = 'delivered' then 'fulfilled'
    when exists (select 1 from sale_lines sl where sl.sale_id = s.id and sl.fulfilled_qty > 0) then 'partial'
    when s.status = 'ready' then 'ready_for_handover'
    else 'unfulfilled' end as fulfilment_state
from sales s;
grant select on public.sale_order_states to authenticated;

-- Hand over some or all of a line. Same gates as final delivery: order ready, lab done, paid in full.
create or replace function public.fulfil_sale_line(p_line uuid, p_qty int) returns text
language plpgsql security definer set search_path = public as $$
declare l sale_lines%rowtype; s sales%rowtype; v_open int; v_left int;
begin
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  select * into l from sale_lines where id = p_line and org_id = public.current_org() for update;
  if not found then raise exception 'Line not found'; end if;
  select * into s from sales where id = l.sale_id for update;
  if not public.can_access_branch(s.branch_id) then raise exception 'No access to this branch' using errcode = '42501'; end if;
  if s.status <> 'ready' then raise exception 'The order is not ready for handover (status: %)', s.status; end if;
  if s.paid_total < s.grand_total then raise exception 'The order must be paid in full before handover'; end if;
  select count(*) into v_open from lab_orders where sale_id = s.id and status not in ('ready','delivered','cancelled');
  if v_open > 0 then raise exception 'Lab work is still open on this order'; end if;
  if l.fulfilled_qty + p_qty > l.qty then raise exception 'Only % unit(s) remain on this line', l.qty - l.fulfilled_qty; end if;
  update sale_lines set fulfilled_qty = fulfilled_qty + p_qty where id = p_line;
  select count(*) into v_left from sale_lines where sale_id = s.id and line_type <> 'service' and fulfilled_qty < qty;
  if v_left = 0 then update sales set status = 'delivered' where id = s.id; return 'delivered'; end if;
  return 'partial';
end $$;
revoke execute on function public.fulfil_sale_line(uuid,int) from public, anon;
grant execute on function public.fulfil_sale_line(uuid,int) to authenticated;
