-- ── Variant-level stock + Visual Display Management ───────────────────────────
-- CAT-003 / CAT-010 / INV-001 / INV-002 / DISP-001..010
--
-- Design notes:
--  * Legacy `stock`/`stock_movements` remain the parent-product ledger. A mirror
--    trigger projects those movements onto a default variant. New variant flows
--    write `variant_movements` and keep `stock` in step, so there is ONE stock
--    number, never a second "display stock" pool.
--  * A display slot is a stock LOCATION. Placing a frame is a zero-delta
--    location movement (backroom -> display); selling/removing closes the slot
--    and either returns the unit or decrements on-hand exactly once.
--  * All stock/display writes go through SECURITY DEFINER RPCs or triggers;
--    the ledger and placement tables are select-only for browser clients.

do $$ begin
  create type public.stock_location_kind as enum
    ('backroom', 'display', 'reserved', 'in_transit', 'damaged', 'quarantine');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.display_level as enum
    ('floor', 'zone', 'wall', 'rack', 'shelf', 'slot');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.display_type as enum
    ('men', 'women', 'kids', 'sunglasses', 'mixed');
exception when duplicate_object then null; end $$;

-- ── Product variants ──────────────────────────────────────────────────────────
create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  product_id uuid not null references public.products(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  brand text,
  model text not null,
  color text,
  color_code text,
  size text,
  eye text,
  bridge text,
  temple text,
  sku text not null,
  barcode text,
  gtin text,
  image text,
  attributes jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active', 'draft', 'inactive')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_variants_sku_uq unique (org_id, sku),
  constraint product_variants_barcode_uq unique (org_id, barcode)
);
create index product_variants_product_idx on public.product_variants (org_id, product_id);
-- CAT-003: one sellable combination per product; blanks collapsed so NULLs cannot
-- be used to smuggle duplicate variants in.
create unique index product_variants_combo_uq on public.product_variants
  (org_id, product_id, coalesce(color_code, ''), coalesce(size, ''),
   (coalesce(eye, '') || '-' || coalesce(bridge, '') || '-' || coalesce(temple, '')));

-- ── Locations and per-variant balances ────────────────────────────────────────
create table public.stock_locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  code text not null check (btrim(code) <> ''),
  kind public.stock_location_kind not null,
  label text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint stock_locations_code_uq unique (org_id, branch_id, code)
);
create index stock_locations_branch_idx on public.stock_locations (org_id, branch_id, kind);

create table public.stock_balances_variant (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  location_id uuid not null references public.stock_locations(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  on_hand integer not null default 0 check (on_hand >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  available integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint stock_balances_variant_uq unique (org_id, branch_id, location_id, variant_id)
);
create index stock_balances_variant_variant_idx on public.stock_balances_variant (org_id, variant_id);
create index stock_balances_variant_branch_idx on public.stock_balances_variant (org_id, branch_id, location_id);

-- ── Immutable variant movement ledger (INV-002) ───────────────────────────────
create table public.variant_movements (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_id uuid not null references public.products(id) on delete restrict,
  from_location_id uuid references public.stock_locations(id) on delete restrict,
  to_location_id uuid references public.stock_locations(id) on delete restrict,
  location_id uuid references public.stock_locations(id) on delete restrict,
  delta integer not null default 0 check (delta between -1000000 and 1000000),
  reserved_delta integer not null default 0 check (reserved_delta between -1000000 and 1000000),
  reason text not null check (reason in
    ('opening', 'purchase', 'sale', 'return', 'adjustment', 'damage',
     'transfer_in', 'transfer_out', 'repair_consumption', 'cancellation',
     'location_transfer', 'display_place', 'display_remove')),
  source_document text,
  source_document_id text,
  note text,
  actor uuid default auth.uid(),
  display_placement_id uuid, -- FK added after display_placements exists
  created_at timestamptz not null default now()
);
create index variant_movements_variant_idx on public.variant_movements (org_id, variant_id, created_at desc);
create index variant_movements_doc_idx on public.variant_movements (org_id, source_document);

-- ── Physical display hierarchy (DISP-001/002) ─────────────────────────────────
create table public.display_hierarchy (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  level public.display_level not null,
  parent_id uuid references public.display_hierarchy(id) on delete restrict,
  code text not null check (btrim(code) <> ''),
  label text not null,
  display_type public.display_type not null default 'mixed',
  capacity integer check (capacity is null or (capacity >= 0 and capacity <= 100000)),
  width_mm integer,
  height_mm integer,
  depth_mm integer,
  qr_token text,
  position integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint display_hierarchy_code_uq unique (org_id, branch_id, code),
  constraint display_hierarchy_qr_uq unique (org_id, qr_token)
);
create index display_hierarchy_parent_idx on public.display_hierarchy (org_id, branch_id, parent_id);

create table public.display_slots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  node_id uuid not null unique references public.display_hierarchy(id) on delete cascade,
  code text not null check (btrim(code) <> ''),
  capacity integer not null default 8 check (capacity between 1 and 100000),
  width_mm integer,
  height_mm integer,
  depth_mm integer,
  qr_token text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint display_slots_code_uq unique (org_id, branch_id, code),
  constraint display_slots_qr_uq unique (org_id, qr_token)
);
create index display_slots_branch_idx on public.display_slots (org_id, branch_id);

create table public.display_placements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  slot_id uuid not null references public.display_slots(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  physical_unit_ref text not null check (btrim(physical_unit_ref) <> ''),
  placed_by uuid default auth.uid(),
  placed_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid,
  removal_reason text,
  source_movement_id bigint references public.variant_movements(id) on delete set null,
  audit_note text
);
-- DISP-004: a physical unit is active in at most one slot in the whole tenant,
-- and cannot be inserted twice into the same slot.
create unique index display_placements_active_unit_uq
  on public.display_placements (org_id, physical_unit_ref) where removed_at is null;
create unique index display_placements_active_slot_unit_uq
  on public.display_placements (slot_id, physical_unit_ref) where removed_at is null;
create index display_placements_slot_idx on public.display_placements (slot_id, removed_at);
create index display_placements_variant_idx on public.display_placements (org_id, variant_id, removed_at);

alter table public.variant_movements
  add constraint variant_movements_placement_fk
  foreign key (display_placement_id) references public.display_placements(id) on delete restrict;

create table public.display_scans (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  scanned_code text not null,
  scan_type text not null check (scan_type in ('frame', 'slot', 'unknown')),
  variant_id uuid references public.product_variants(id) on delete set null,
  slot_id uuid references public.display_slots(id) on delete set null,
  scan_source text not null default 'manual' check (scan_source in ('camera', 'barcode', 'manual')),
  scanned_by uuid default auth.uid(),
  scanned_at timestamptz not null default now(),
  result jsonb not null default '{}'::jsonb
);
create index display_scans_branch_idx on public.display_scans (org_id, branch_id, scanned_at desc);

create table public.display_audits (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  placement_id uuid references public.display_placements(id) on delete restrict,
  variant_id uuid references public.product_variants(id) on delete set null,
  from_slot_id uuid references public.display_slots(id) on delete set null,
  to_slot_id uuid references public.display_slots(id) on delete set null,
  action text not null check (action in
    ('place', 'move', 'remove', 'sale_close', 'scan', 'quick_fill', 'batch_move', 'slot_update')),
  actor uuid default auth.uid(),
  at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);
create index display_audits_branch_idx on public.display_audits (org_id, branch_id, at desc);

-- DISP-009: per-branch layout preferences. The seeded values are examples only.
create table public.display_layout_settings (
  org_id uuid not null default public.current_org() references public.organizations(id),
  branch_id uuid not null references public.branches(id) on delete cascade,
  layout jsonb not null default '{}'::jsonb,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (org_id, branch_id)
);

-- ── Row guards ────────────────────────────────────────────────────────────────
create or replace function public.variant_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger trg_variant_touch before update on public.product_variants
  for each row execute function public.variant_touch();

create or replace function public.variant_balance_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.available := greatest(new.on_hand - new.reserved, 0);
  new.updated_at := now();
  return new;
end $$;
create trigger trg_variant_balance_touch before insert or update on public.stock_balances_variant
  for each row execute function public.variant_balance_touch();

-- Defence in depth: even a SECURITY DEFINER writer cannot cross organisations.
create or replace function public.variant_scope_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- service-role migration/maintenance
  if new.org_id is distinct from public.current_org()
     or not public.can_access_branch(new.branch_id)
     or not exists (select 1 from public.branches b where b.id = new.branch_id and b.org_id = new.org_id) then
    raise exception 'Not authorised for this branch' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger trg_stock_locations_scope before insert or update on public.stock_locations
  for each row execute function public.variant_scope_guard();
create trigger trg_variant_balances_scope before insert or update on public.stock_balances_variant
  for each row execute function public.variant_scope_guard();
create trigger trg_variant_movements_scope before insert or update on public.variant_movements
  for each row execute function public.variant_scope_guard();
create trigger trg_display_hierarchy_scope before insert or update on public.display_hierarchy
  for each row execute function public.variant_scope_guard();
create trigger trg_display_slots_scope before insert or update on public.display_slots
  for each row execute function public.variant_scope_guard();
create trigger trg_display_placements_scope before insert or update on public.display_placements
  for each row execute function public.variant_scope_guard();
create trigger trg_display_scans_scope before insert or update on public.display_scans
  for each row execute function public.variant_scope_guard();
create trigger trg_display_audits_scope before insert or update on public.display_audits
  for each row execute function public.variant_scope_guard();
create trigger trg_display_layout_scope before insert or update on public.display_layout_settings
  for each row execute function public.variant_scope_guard();

create or replace function public.display_hierarchy_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_order text[] := array['floor', 'zone', 'wall', 'rack', 'shelf', 'slot'];
  v_parent public.display_hierarchy%rowtype;
begin
  if btrim(new.label) = '' then raise exception 'Enter a label for this display node'; end if;
  if new.parent_id is not null then
    select * into v_parent from public.display_hierarchy where id = new.parent_id;
    if not found then raise exception 'Parent display node not found'; end if;
    if v_parent.org_id <> new.org_id or v_parent.branch_id <> new.branch_id then
      raise exception 'Parent must belong to the same branch' using errcode = '42501';
    end if;
    if array_position(v_order, new.level::text) <= array_position(v_order, v_parent.level::text) then
      raise exception 'Display levels must run floor → zone → wall → rack → shelf → slot';
    end if;
  elsif new.level <> 'floor' then
    raise exception 'Only a floor can be a root display node';
  end if;
  if new.level = 'slot' and new.qr_token is null then
    new.qr_token := public.next_code(new.org_id, 'display_slot_qr', 'SLOT-');
  end if;
  return new;
end $$;
create trigger trg_display_hierarchy_guard before insert or update on public.display_hierarchy
  for each row execute function public.display_hierarchy_guard();

-- Every slot node gets a concrete slot row; capacity defaults to eight frames.
create or replace function public.display_slot_from_hierarchy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.level = 'slot' then
    insert into public.display_slots
      (org_id, branch_id, node_id, code, capacity, width_mm, height_mm, depth_mm, qr_token)
    values
      (new.org_id, new.branch_id, new.id, new.code, coalesce(new.capacity, 8),
       new.width_mm, new.height_mm, new.depth_mm, new.qr_token);
  end if;
  return null;
end $$;
create trigger trg_display_slot_from_hierarchy after insert on public.display_hierarchy
  for each row execute function public.display_slot_from_hierarchy();

create or replace function public.display_slot_capacity_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_active integer;
begin
  select count(*) into v_active from public.display_placements
   where slot_id = new.id and removed_at is null;
  if v_active > new.capacity then
    raise exception 'Slot has % active frames; reduce placements before lowering capacity to %', v_active, new.capacity;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_display_slot_capacity_guard before update on public.display_slots
  for each row execute function public.display_slot_capacity_guard();

-- DISP-004: capacity is checked under a row lock, so concurrent inserts cannot
-- both pass the same free-space check.
create or replace function public.display_placement_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_capacity integer;
  v_active integer;
begin
  if new.removed_at is not null then return new; end if; -- closing a placement
  select capacity into v_capacity from public.display_slots
   where id = new.slot_id and is_active for update;
  if not found then raise exception 'Slot not found or inactive'; end if;
  select count(*) into v_active from public.display_placements
   where slot_id = new.slot_id and removed_at is null
     and (tg_op = 'INSERT' or id <> new.id);
  if v_active >= v_capacity then raise exception 'Slot is full (% of %)', v_active, v_capacity; end if;
  if not exists (select 1 from public.product_variants v
                  where v.id = new.variant_id and v.org_id = new.org_id and v.status = 'active') then
    raise exception 'Variant not found or inactive';
  end if;
  new.physical_unit_ref := upper(btrim(new.physical_unit_ref));
  return new;
end $$;
create trigger trg_display_placement_guard before insert or update on public.display_placements
  for each row execute function public.display_placement_guard();

create trigger trg_variant_audit after insert or update or delete on public.product_variants
  for each row execute function public.audit_row();
create trigger trg_display_hierarchy_audit after insert or update or delete on public.display_hierarchy
  for each row execute function public.audit_row();
create trigger trg_display_slot_audit after insert or update or delete on public.display_slots
  for each row execute function public.audit_row();
create trigger trg_display_placement_audit after insert or update or delete on public.display_placements
  for each row execute function public.audit_row();

-- Ledger tables are append-only at the database level, not just in the UI.
create or replace function public.variant_immutable_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'This ledger is immutable' using errcode = '42501';
end $$;
create trigger trg_variant_movements_immutable before update or delete on public.variant_movements
  for each row execute function public.variant_immutable_guard();
create trigger trg_display_scans_immutable before update or delete on public.display_scans
  for each row execute function public.variant_immutable_guard();
create trigger trg_display_audits_immutable before update or delete on public.display_audits
  for each row execute function public.variant_immutable_guard();

-- ── Balance helpers and the single stock mutation entry point ─────────────────
create or replace function public.variant_ensure_balance(p_org uuid, p_branch uuid, p_loc uuid, p_variant uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  insert into public.stock_balances_variant (org_id, branch_id, location_id, variant_id, on_hand, reserved, available)
  values (p_org, p_branch, p_loc, p_variant, 0, 0, 0)
  on conflict (org_id, branch_id, location_id, variant_id) do update set updated_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.variant_location_id(p_branch uuid, p_code text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.stock_locations
   where org_id = public.current_org() and branch_id = p_branch
     and upper(code) = upper(p_code) and is_active
   limit 1
$$;

-- Internal ledger primitive. Only the permission-checked public wrapper below
-- and trusted triggers may execute this; EXECUTE is revoked from client roles.
-- p jsonb: branch_id, variant_id, delta?, reserved_delta?, from_location_id?,
-- to_location_id?, reason, source_document?, source_document_id?, note?,
-- display_placement_id?, mirror_legacy?, internal?, org_id?, actor?
create or replace function public.variant_move_internal(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_internal boolean := coalesce((p->>'internal')::boolean, false)
    or coalesce(p->>'source_document', '') like 'stock_movement:%';
  v_branch uuid := (p->>'branch_id')::uuid;
  v_variant public.product_variants%rowtype;
  v_from public.stock_locations%rowtype;
  v_to public.stock_locations%rowtype;
  v_delta integer := coalesce((p->>'delta')::int, 0);
  v_reserved integer := coalesce((p->>'reserved_delta')::int, 0);
  v_reason text := coalesce(p->>'reason', 'adjustment');
  v_mirror boolean := coalesce((p->>'mirror_legacy')::boolean, true);
  v_actor uuid := coalesce((p->>'actor')::uuid, auth.uid());
  v_bal_id uuid;
  v_on_hand integer;
  v_reserved_now integer;
  v_stock_qty integer;
  v_location uuid;
  v_id bigint;
begin
  if not v_internal then
    if v_org is null then raise exception 'Only approved staff can move stock' using errcode = '42501'; end if;
    if not public.has_perm('stock_adjust') then raise exception 'You do not have permission to move stock' using errcode = '42501'; end if;
    if auth.uid() is not null and not public.can_access_branch(v_branch) then
      raise exception 'Not authorised for this branch' using errcode = '42501';
    end if;
  elsif v_org is null then
    v_org := nullif(p->>'org_id', '')::uuid;
  end if;

  select * into v_variant from public.product_variants
   where id = (p->>'variant_id')::uuid and org_id = v_org;
  if not found then raise exception 'Variant not found'; end if;

  if nullif(p->>'from_location_id', '') is not null then
    select * into v_from from public.stock_locations
     where id = (p->>'from_location_id')::uuid and org_id = v_org and branch_id = v_branch;
    if not found then raise exception 'Source location not found in this branch'; end if;
  end if;
  if nullif(p->>'to_location_id', '') is not null then
    select * into v_to from public.stock_locations
     where id = (p->>'to_location_id')::uuid and org_id = v_org and branch_id = v_branch;
    if not found then raise exception 'Destination location not found in this branch'; end if;
  end if;

  if v_delta = 0 and v_reserved = 0 and (v_from.id is null or v_to.id is null or v_from.id = v_to.id) then
    raise exception 'Enter a quantity or choose two different locations';
  end if;
  if v_delta > 0 and v_to.id is null then raise exception 'Choose a destination location'; end if;
  if v_delta < 0 and v_from.id is null then raise exception 'Choose a source location'; end if;
  if v_reserved > 0 and v_to.id is null then raise exception 'Choose a location for the reservation'; end if;
  if v_reserved < 0 and v_from.id is null then raise exception 'Choose a location to release from'; end if;

  if v_delta > 0 then
    v_bal_id := public.variant_ensure_balance(v_org, v_branch, v_to.id, v_variant.id);
    update public.stock_balances_variant set on_hand = on_hand + v_delta where id = v_bal_id;
    v_location := v_to.id;
  elsif v_delta < 0 then
    select id, on_hand into v_bal_id, v_on_hand from public.stock_balances_variant
     where org_id = v_org and branch_id = v_branch and location_id = v_from.id and variant_id = v_variant.id
     for update;
    if not found or v_on_hand + v_delta < 0 then
      raise exception 'Insufficient stock in the source location' using errcode = '23514';
    end if;
    update public.stock_balances_variant set on_hand = on_hand + v_delta where id = v_bal_id;
    v_location := v_from.id;
  elsif v_reserved = 0 and v_from.id is not null and v_to.id is not null and v_from.id <> v_to.id then
    -- Zero-delta movement between two distinct locations is a physical unit
    -- transfer (display placement/removal). The branch on_hand total stays the
    -- same, but the per-location balances must move so display stock cannot be
    -- placed more than once.
    select id, on_hand into v_bal_id, v_on_hand from public.stock_balances_variant
     where org_id = v_org and branch_id = v_branch and location_id = v_from.id and variant_id = v_variant.id
     for update;
    if not found or v_on_hand < 1 then
      raise exception 'Insufficient stock in the source location' using errcode = '23514';
    end if;
    update public.stock_balances_variant set on_hand = on_hand - 1 where id = v_bal_id;
    v_bal_id := public.variant_ensure_balance(v_org, v_branch, v_to.id, v_variant.id);
    update public.stock_balances_variant set on_hand = on_hand + 1 where id = v_bal_id;
    v_location := v_to.id;
  else
    v_location := coalesce(v_to.id, v_from.id);
  end if;

  if v_reserved > 0 then
    v_bal_id := public.variant_ensure_balance(v_org, v_branch, v_to.id, v_variant.id);
    update public.stock_balances_variant set reserved = reserved + v_reserved where id = v_bal_id;
    v_location := coalesce(v_location, v_to.id);
  elsif v_reserved < 0 then
    select id, reserved into v_bal_id, v_reserved_now from public.stock_balances_variant
     where org_id = v_org and branch_id = v_branch and location_id = v_from.id and variant_id = v_variant.id
     for update;
    if not found or v_reserved_now + v_reserved < 0 then
      raise exception 'Cannot release more than the reserved quantity' using errcode = '23514';
    end if;
    update public.stock_balances_variant set reserved = reserved + v_reserved where id = v_bal_id;
    v_location := coalesce(v_location, v_from.id);
  end if;

  insert into public.variant_movements
    (org_id, branch_id, variant_id, product_id, from_location_id, to_location_id, location_id,
     delta, reserved_delta, reason, source_document, source_document_id, note, actor, display_placement_id)
  values
    (v_org, v_branch, v_variant.id, v_variant.product_id, v_from.id, v_to.id, v_location,
     v_delta, v_reserved, v_reason, nullif(p->>'source_document', ''), nullif(p->>'source_document_id', ''),
     nullif(p->>'note', ''), v_actor, nullif(p->>'display_placement_id', '')::uuid)
  returning id into v_id;

  -- Keep the legacy parent-product stock number in lockstep. The mirror path
  -- (old stock_movements) passes mirror_legacy=false and must not double-count.
  if v_mirror and v_delta <> 0 then
    select qty into v_stock_qty from public.stock
     where branch_id = v_branch and product_id = v_variant.product_id for update;
    if v_stock_qty is null then
      if v_delta < 0 then raise exception 'No parent stock row to decrement'; end if;
      insert into public.stock (org_id, branch_id, product_id, qty, reorder_level)
      values (v_org, v_branch, v_variant.product_id, v_delta, 0);
    else
      if v_stock_qty + v_delta < 0 then
        raise exception 'Parent product stock would become negative' using errcode = '23514';
      end if;
      update public.stock set qty = qty + v_delta
       where branch_id = v_branch and product_id = v_variant.product_id;
    end if;
  end if;

  return v_id;
end $$;

-- Public, permission-checked entry point. The old JSON flag `internal` was
-- caller-controlled: an authenticated user could set it (or a
-- stock_movement:% source document) to bypass stock_adjust and branch scope.
-- This wrapper forces the tenant and actor, then calls the trusted primitive.
create or replace function public.variant_move(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_branch uuid := (p->>'branch_id')::uuid;
begin
  if v_org is null then raise exception 'Only approved staff can move stock' using errcode = '42501'; end if;
  if v_branch is null then raise exception 'Choose a branch before moving stock'; end if;
  if not public.has_perm('stock_adjust') then raise exception 'You do not have permission to move stock' using errcode = '42501'; end if;
  if auth.uid() is not null and not public.can_access_branch(v_branch) then
    raise exception 'Not authorised for this branch' using errcode = '42501';
  end if;
  return public.variant_move_internal(
    p || jsonb_build_object('internal', true, 'org_id', v_org, 'actor', auth.uid())
  );
end $$;

-- A sale/damage/adjustment consumed from a DISPLAY location closes the matching
-- active slot placement(s). Backroom sales leave the display untouched.
create or replace function public.variant_close_placements() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_left integer;
  v_action text;
  r record;
begin
  if new.delta >= 0
     or new.reason not in ('sale', 'adjustment', 'damage', 'transfer_out', 'return', 'repair_consumption', 'cancellation') then
    return null;
  end if;
  if not exists (select 1 from public.stock_locations l
                  where l.id = new.from_location_id and l.kind = 'display') then
    return null;
  end if;
  v_left := -new.delta;
  v_action := case when new.reason = 'sale' then 'sale_close' else 'remove' end;
  for r in
    select p.id, p.slot_id, p.variant_id
      from public.display_placements p
     where p.org_id = new.org_id and p.branch_id = new.branch_id
       and p.removed_at is null
       and (case when new.display_placement_id is not null
                 then p.id = new.display_placement_id
                 else p.variant_id = new.variant_id end)
     order by case when p.id = new.display_placement_id then 0 else 1 end, p.placed_at
     limit v_left
  loop
    update public.display_placements
       set removed_at = now(), removed_by = coalesce(new.actor, auth.uid()),
           removal_reason = new.reason, source_movement_id = new.id
     where id = r.id;
    insert into public.display_audits
      (org_id, branch_id, placement_id, variant_id, from_slot_id, action, actor, details)
    values
      (new.org_id, new.branch_id, r.id, r.variant_id, r.slot_id, v_action,
       coalesce(new.actor, auth.uid()), jsonb_build_object('movement_id', new.id, 'reason', new.reason));
  end loop;
  return null;
end $$;
create trigger trg_variant_close_placements after insert on public.variant_movements
  for each row execute function public.variant_close_placements();

-- Legacy stock_movements -> variant ledger. Consumes backroom first, then
-- display, so a POS sale of a displayed frame closes its slot accurately.
create or replace function public.mirror_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := new.org_id;
  v_variant uuid;
  v_backroom uuid;
  v_display uuid;
  v_reason text;
  v_need integer;
  v_taken integer;
  r record;
begin
  select id into v_variant from public.product_variants
   where org_id = v_org and product_id = new.product_id order by created_at limit 1;
  if v_variant is null then return null; end if;

  select id into v_backroom from public.stock_locations
   where org_id = v_org and branch_id = new.branch_id and code = 'BACKROOM' and is_active limit 1;
  select id into v_display from public.stock_locations
   where org_id = v_org and branch_id = new.branch_id and code = 'DISPLAY' and is_active limit 1;
  if v_backroom is null or v_display is null then
    raise exception 'Stock locations are not provisioned for branch %', new.branch_id;
  end if;

  v_reason := case new.reason
    when 'opening' then 'opening' when 'purchase' then 'purchase' when 'return' then 'return'
    when 'sale' then 'sale' when 'damage' then 'damage' when 'transfer_in' then 'transfer_in'
    when 'transfer_out' then 'transfer_out' else 'adjustment' end;

  if new.delta > 0 then
    perform public.variant_move_internal(jsonb_build_object(
      'org_id', v_org, 'internal', true, 'mirror_legacy', false,
      'branch_id', new.branch_id, 'variant_id', v_variant, 'delta', new.delta,
      'to_location_id', v_backroom, 'reason', v_reason,
      'source_document', 'stock_movement:' || new.id::text,
      'actor', coalesce(new.created_by, auth.uid()), 'note', new.note));
  elsif new.delta < 0 then
    v_need := -new.delta;
    for r in
      select id, on_hand from public.stock_balances_variant
       where org_id = v_org and branch_id = new.branch_id and variant_id = v_variant
         and location_id in (v_backroom, v_display) and on_hand > 0
       order by (location_id = v_backroom) desc, updated_at
    loop
      v_taken := least(v_need, r.on_hand);
      perform public.variant_move_internal(jsonb_build_object(
        'org_id', v_org, 'internal', true, 'mirror_legacy', false,
        'branch_id', new.branch_id, 'variant_id', v_variant, 'delta', -v_taken,
        'from_location_id', r.id, 'reason', v_reason,
        'source_document', 'stock_movement:' || new.id::text,
        'actor', coalesce(new.created_by, auth.uid()), 'note', new.note));
      v_need := v_need - v_taken;
      exit when v_need = 0;
    end loop;
    if v_need > 0 then
      raise exception 'Variant balances cannot cover legacy movement %', new.id using errcode = '23514';
    end if;
  end if;
  return null;
end $$;
create trigger trg_mirror_stock_movement after insert on public.stock_movements
  for each row execute function public.mirror_stock_movement();

-- ── Display RPCs ──────────────────────────────────────────────────────────────
create or replace function public.display_create_node(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_branch uuid := (p->>'branch_id')::uuid;
  v_id uuid;
begin
  if v_org is null then raise exception 'Only approved staff can configure displays' using errcode = '42501'; end if;
  if not public.has_perm('catalogue_edit') then raise exception 'You do not have permission to configure displays' using errcode = '42501'; end if;
  if not public.can_access_branch(v_branch) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  insert into public.display_hierarchy
    (org_id, branch_id, level, parent_id, code, label, display_type, capacity,
     width_mm, height_mm, depth_mm, qr_token, position)
  values
    (v_org, v_branch, (p->>'level')::public.display_level, nullif(p->>'parent_id', '')::uuid,
     upper(btrim(p->>'code')), btrim(p->>'label'),
     coalesce((p->>'display_type')::public.display_type, 'mixed'),
     nullif(p->>'capacity', '')::int, nullif(p->>'width_mm', '')::int,
     nullif(p->>'height_mm', '')::int, nullif(p->>'depth_mm', '')::int,
     nullif(p->>'qr_token', ''), coalesce((p->>'position')::int, 0))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.display_update_slot(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.current_org(); v_slot public.display_slots%rowtype;
begin
  if v_org is null or not public.has_perm('catalogue_edit') then
    raise exception 'You do not have permission to configure displays' using errcode = '42501';
  end if;
  select * into v_slot from public.display_slots where id = (p->>'slot_id')::uuid and org_id = v_org;
  if not found or not public.can_access_branch(v_slot.branch_id) then raise exception 'Slot not found'; end if;
  update public.display_slots
     set capacity = coalesce((p->>'capacity')::int, capacity),
         width_mm = coalesce((p->>'width_mm')::int, width_mm),
         height_mm = coalesce((p->>'height_mm')::int, height_mm),
         depth_mm = coalesce((p->>'depth_mm')::int, depth_mm),
         qr_token = coalesce(nullif(p->>'qr_token', ''), qr_token),
         is_active = coalesce((p->>'is_active')::boolean, is_active)
   where id = v_slot.id;
  insert into public.display_audits (org_id, branch_id, to_slot_id, action, actor, details)
  values (v_org, v_slot.branch_id, v_slot.id, 'slot_update', auth.uid(), p);
end $$;

-- p jsonb: branch_id, slot_id, variant_id?, physical_unit_ref?, note?
create or replace function public.display_place(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_branch uuid := (p->>'branch_id')::uuid;
  v_slot public.display_slots%rowtype;
  v_variant public.product_variants%rowtype;
  v_ref text := upper(btrim(coalesce(p->>'physical_unit_ref', '')));
  v_backroom uuid;
  v_display uuid;
  v_backroom_qty integer := 0;
  v_display_qty integer := 0;
  v_active_display integer := 0;
  v_movement bigint;
  v_placement uuid;
begin
  if v_org is null then raise exception 'Only approved staff can manage displays' using errcode = '42501'; end if;
  if not public.has_perm('stock_adjust') then raise exception 'You do not have permission to move display stock' using errcode = '42501'; end if;
  if not public.can_access_branch(v_branch) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  if v_ref = '' then raise exception 'Scan or enter the frame barcode'; end if;

  select * into v_slot from public.display_slots
   where id = (p->>'slot_id')::uuid and org_id = v_org and branch_id = v_branch and is_active for update;
  if not found then raise exception 'Slot not found or inactive'; end if;

  if nullif(p->>'variant_id', '') is not null then
    select * into v_variant from public.product_variants
     where id = (p->>'variant_id')::uuid and org_id = v_org and status = 'active';
  else
    select * into v_variant from public.product_variants
     where org_id = v_org and status = 'active'
       and (upper(sku) = v_ref or upper(barcode) = v_ref or upper(gtin) = v_ref)
     order by created_at limit 1;
  end if;
  if not found then raise exception 'Variant not found for that code'; end if;

  if exists (select 1 from public.display_placements
              where org_id = v_org and physical_unit_ref = v_ref and removed_at is null) then
    raise exception 'That physical unit is already on display';
  end if;

  v_backroom := public.variant_location_id(v_branch, 'BACKROOM');
  v_display := public.variant_location_id(v_branch, 'DISPLAY');
  if v_backroom is null or v_display is null then raise exception 'Stock locations are not provisioned for this branch'; end if;

  -- Serialise placements for this variant/branch so two slots cannot consume
  -- the same unplaced display unit when the backroom is empty.
  perform 1 from public.stock_balances_variant
   where org_id = v_org and branch_id = v_branch and variant_id = v_variant.id
   for update;

  select coalesce(sum(on_hand), 0) into v_backroom_qty from public.stock_balances_variant
   where org_id = v_org and branch_id = v_branch and variant_id = v_variant.id and location_id = v_backroom;
  select coalesce(sum(on_hand), 0) into v_display_qty from public.stock_balances_variant
   where org_id = v_org and branch_id = v_branch and variant_id = v_variant.id and location_id = v_display;
  select count(*) into v_active_display from public.display_placements
   where org_id = v_org and branch_id = v_branch and variant_id = v_variant.id and removed_at is null;

  -- DISP-005: the unit is already part of branch on_hand. This is a location
  -- transfer with zero delta, never an extra receipt.
  if v_backroom_qty > 0 then
    v_movement := public.variant_move(jsonb_build_object(
      'branch_id', v_branch, 'variant_id', v_variant.id, 'delta', 0,
      'from_location_id', v_backroom, 'to_location_id', v_display,
      'reason', 'display_place', 'source_document', 'display_placement',
      'note', nullif(p->>'note', '')));
  elsif v_display_qty > v_active_display then
    v_movement := null;
  else
    raise exception 'No available unit of this variant in backroom or display stock';
  end if;

  insert into public.display_placements
    (org_id, branch_id, slot_id, variant_id, physical_unit_ref, placed_by, source_movement_id, audit_note)
  values
    (v_org, v_branch, v_slot.id, v_variant.id, v_ref, auth.uid(), v_movement, nullif(p->>'note', ''))
  returning id into v_placement;

  insert into public.display_audits
    (org_id, branch_id, placement_id, variant_id, to_slot_id, action, actor, details)
  values
    (v_org, v_branch, v_placement, v_variant.id, v_slot.id, 'place', auth.uid(),
     jsonb_build_object('physical_unit_ref', v_ref, 'movement_id', v_movement));
  return v_placement;
end $$;

create or replace function public.display_move(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_branch uuid := (p->>'branch_id')::uuid;
  v_old public.display_placements%rowtype;
  v_slot public.display_slots%rowtype;
  v_new uuid;
begin
  if v_org is null or not public.has_perm('stock_adjust') then
    raise exception 'You do not have permission to move display stock' using errcode = '42501';
  end if;
  if not public.can_access_branch(v_branch) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;

  select * into v_old from public.display_placements
   where id = (p->>'placement_id')::uuid and org_id = v_org and branch_id = v_branch and removed_at is null;
  if not found then raise exception 'Placement not found or already removed'; end if;
  select * into v_slot from public.display_slots
   where id = (p->>'target_slot_id')::uuid and org_id = v_org and branch_id = v_branch and is_active for update;
  if not found then raise exception 'Target slot not found or inactive'; end if;
  if v_slot.id = v_old.slot_id then raise exception 'Choose a different target slot'; end if;

  update public.display_placements
     set removed_at = now(), removed_by = auth.uid(), removal_reason = 'move'
   where id = v_old.id;
  insert into public.display_placements
    (org_id, branch_id, slot_id, variant_id, physical_unit_ref, placed_by, audit_note)
  values
    (v_org, v_branch, v_slot.id, v_old.variant_id, v_old.physical_unit_ref, auth.uid(), nullif(p->>'note', ''))
  returning id into v_new;

  insert into public.display_audits
    (org_id, branch_id, placement_id, variant_id, from_slot_id, to_slot_id, action, actor, details)
  values
    (v_org, v_branch, v_new, v_old.variant_id, v_old.slot_id, v_slot.id, 'move', auth.uid(),
     jsonb_build_object('old_placement_id', v_old.id, 'physical_unit_ref', v_old.physical_unit_ref));
  return v_new;
end $$;

-- p jsonb: branch_id, placement_id, disposition ('backroom'|'sale'|'damage'),
-- source_document?, note?
create or replace function public.display_remove(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_branch uuid := (p->>'branch_id')::uuid;
  v_place public.display_placements%rowtype;
  v_disposition text := coalesce(p->>'disposition', 'backroom');
  v_from uuid;
  v_to uuid;
  v_delta integer := 0;
  v_reason text;
begin
  if v_org is null or not public.has_perm('stock_adjust') then
    raise exception 'You do not have permission to move display stock' using errcode = '42501';
  end if;
  if not public.can_access_branch(v_branch) then raise exception 'Not authorised for this branch' using errcode = '42501'; end if;
  if v_disposition not in ('backroom', 'sale', 'damage') then raise exception 'Unknown removal disposition'; end if;

  select * into v_place from public.display_placements
   where id = (p->>'placement_id')::uuid and org_id = v_org and branch_id = v_branch and removed_at is null;
  if not found then raise exception 'Placement not found or already removed'; end if;

  v_from := public.variant_location_id(v_branch, 'DISPLAY');
  if v_from is null then raise exception 'Display location is not provisioned'; end if;
  if v_disposition = 'backroom' then
    v_to := public.variant_location_id(v_branch, 'BACKROOM');
    v_reason := 'display_remove';
  elsif v_disposition = 'damage' then
    v_to := public.variant_location_id(v_branch, 'DAMAGED');
    v_reason := 'damage';
  else
    v_reason := 'sale';
    v_delta := -1;
  end if;
  if v_to is null and v_delta = 0 then raise exception 'Destination location is not provisioned'; end if;

  -- Close first so the ledger trigger cannot close a different unit of the
  -- same variant when this is a sale.
  update public.display_placements
     set removed_at = now(), removed_by = auth.uid(), removal_reason = v_disposition
   where id = v_place.id;

  perform public.variant_move(jsonb_build_object(
    'branch_id', v_branch, 'variant_id', v_place.variant_id, 'delta', v_delta,
    'from_location_id', v_from, 'to_location_id', v_to, 'reason', v_reason,
    'source_document', coalesce(nullif(p->>'source_document', ''), 'display_removal'),
    'note', nullif(p->>'note', ''), 'display_placement_id', v_place.id));

  insert into public.display_audits
    (org_id, branch_id, placement_id, variant_id, from_slot_id, action, actor, details)
  values
    (v_org, v_branch, v_place.id, v_place.variant_id, v_place.slot_id, 'remove', auth.uid(),
     jsonb_build_object('disposition', v_disposition, 'physical_unit_ref', v_place.physical_unit_ref));
end $$;

create or replace function public.display_scan(p_code text, p_source text default 'manual', p_branch uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org();
  v_code text := upper(btrim(p_code));
  v_source text := coalesce(p_source, 'manual');
  v_branch uuid := p_branch;
  v_variant uuid;
  v_slot uuid;
  v_placement uuid;
  v_placement_branch uuid;
  v_type text := 'unknown';
  v_scan_id bigint;
begin
  if v_org is null then raise exception 'Only approved staff can scan displays' using errcode = '42501'; end if;
  if v_source not in ('camera', 'barcode', 'manual') then raise exception 'Unknown scan source'; end if;

  if v_branch is null then
    v_branch := coalesce(
      nullif(current_setting('pe.scan_branch', true), '')::uuid,
      (select branch_id from public.profiles where id = auth.uid()));
  elsif not public.can_access_branch(v_branch) then
    raise exception 'Not authorised for this branch' using errcode = '42501';
  end if;

  select id into v_slot from public.display_slots
   where org_id = v_org and is_active
     and (v_branch is null or branch_id = v_branch)
     and (upper(code) = v_code or upper(qr_token) = v_code)
   order by updated_at desc limit 1;
  if v_slot is not null then
    v_type := 'slot';
    if v_branch is null then
      select branch_id into v_branch from public.display_slots where id = v_slot;
    end if;
  end if;

  if v_slot is null then
    select dp.id, dp.variant_id, dp.branch_id
      into v_placement, v_variant, v_placement_branch
      from public.display_placements dp
     where dp.org_id = v_org and dp.physical_unit_ref = v_code and dp.removed_at is null
       and (v_branch is null or dp.branch_id = v_branch)
     limit 1;
    if v_placement is not null then
      v_type := 'frame';
      v_branch := coalesce(v_branch, v_placement_branch);
    end if;
  end if;
  if v_slot is null and v_variant is null then
    select id into v_variant from public.product_variants
     where org_id = v_org and status = 'active'
       and (upper(sku) = v_code or upper(barcode) = v_code or upper(gtin) = v_code)
     order by created_at limit 1;
    if v_variant is not null then
      v_type := 'frame';
      if v_branch is null then
        select branch_id into v_branch from public.stock_balances_variant
         where org_id = v_org and variant_id = v_variant
         order by updated_at desc limit 1;
      end if;
    end if;
  end if;

  if v_branch is null then
    raise exception 'Choose a branch before scanning an unknown code';
  end if;

  insert into public.display_scans
    (org_id, branch_id, scanned_code, scan_type, variant_id, slot_id, scan_source, scanned_by, result)
  values (v_org, v_branch, v_code, v_type, v_variant, v_slot, v_source, auth.uid(),
          jsonb_build_object('variant_id', v_variant, 'slot_id', v_slot, 'placement_id', v_placement))
  returning id into v_scan_id;

  insert into public.display_audits (org_id, branch_id, variant_id, to_slot_id, action, actor, details)
  values (v_org, v_branch, v_variant, v_slot, 'scan', auth.uid(),
          jsonb_build_object('code', v_code, 'source', v_source));

  return jsonb_build_object(
    'kind', v_type, 'variant_id', v_variant, 'slot_id', v_slot,
    'placement_id', v_placement, 'code', v_code, 'scan_id', v_scan_id);
end $$;

-- Quick-fill/batch move helpers (DISP-006). Each unit still goes through
-- display_place, so location, capacity and uniqueness guards all apply.
create or replace function public.display_batch_place(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_placed integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_code text;
begin
  for v_code in
    select value from jsonb_array_elements_text(
      case when jsonb_typeof(p->'codes') = 'array' then p->'codes' else '[]'::jsonb end)
  loop
    begin
      perform public.display_place(jsonb_build_object(
        'branch_id', p->>'branch_id', 'slot_id', p->>'slot_id',
        'variant_id', p->>'variant_id', 'physical_unit_ref', v_code,
        'note', coalesce(p->>'note', 'batch move')));
      v_placed := v_placed + 1;
    exception when others then
      v_errors := v_errors || jsonb_build_array(v_code || ': ' || sqlerrm);
    end;
  end loop;
  return jsonb_build_object('placed', v_placed, 'errors', v_errors);
end $$;

create or replace function public.display_quick_fill(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_count integer := least(greatest(coalesce((p->>'count')::int, 1), 1), 100);
  v_prefix text;
  v_placed integer := 0;
  v_errors jsonb := '[]'::jsonb;
  i integer;
begin
  select 'AUTO-' || coalesce(v.sku, v.id::text) || '-' || to_char(now(), 'YYYYMMDDHH24MISS')
    into v_prefix from public.product_variants v
   where v.id = (p->>'variant_id')::uuid and v.org_id = public.current_org();
  if v_prefix is null then raise exception 'Variant not found'; end if;

  for i in 1..v_count loop
    begin
      perform public.display_place(jsonb_build_object(
        'branch_id', p->>'branch_id', 'slot_id', p->>'slot_id',
        'variant_id', p->>'variant_id', 'physical_unit_ref', v_prefix || '-' || lpad(i::text, 3, '0'),
        'note', coalesce(p->>'note', 'quick fill')));
      v_placed := v_placed + 1;
    exception when others then
      v_errors := v_errors || jsonb_build_array(i::text || ': ' || sqlerrm);
    end;
  end loop;
  return jsonb_build_object('placed', v_placed, 'errors', v_errors, 'prefix', v_prefix);
end $$;

-- ── Provision locations + backfill current data ───────────────────────────────
insert into public.stock_locations (org_id, branch_id, code, kind, label)
select b.org_id, b.id, x.code, x.kind::public.stock_location_kind, x.label
  from public.branches b
 cross join (values
   ('BACKROOM', 'backroom', 'Backroom'),
   ('DISPLAY', 'display', 'Display floor'),
   ('RESERVED', 'reserved', 'Reserved'),
   ('IN_TRANSIT', 'in_transit', 'In transit'),
   ('DAMAGED', 'damaged', 'Damaged'),
   ('QUARANTINE', 'quarantine', 'Quarantine')) as x(code, kind, label)
on conflict (org_id, branch_id, code) do nothing;

-- DISP-009: example layout only; each branch can change its own JSON.
insert into public.display_layout_settings (org_id, branch_id, layout)
select b.org_id, b.id, jsonb_build_object(
  'men_women', jsonb_build_object('columns', 10, 'trays', 18, 'frames_per_tray', 8),
  'sunglasses', jsonb_build_object('columns', 4, 'trays', 6, 'frames_per_tray', 8),
  'note', 'Reference layout; configure per branch')
  from public.branches b
on conflict (org_id, branch_id) do nothing;

-- One default variant per existing product keeps every old SKU/barcode valid.
insert into public.product_variants
  (org_id, product_id, brand_id, brand, model, color, color_code, size, sku, barcode,
   image, attributes, status, created_by)
select p.org_id, p.id, p.brand_id, br.name, p.model,
       nullif(p.attrs->>'color', ''), nullif(p.attrs->>'color_code', ''), nullif(p.attrs->>'size', ''),
       coalesce(nullif(p.sku, ''), public.next_code(p.org_id, 'variant_backfill', 'VAR-')),
       nullif(p.barcode, ''), p.images[1], coalesce(p.attrs, '{}'::jsonb), p.status, null
  from public.products p
  left join public.brands br on br.id = p.brand_id
on conflict (org_id, sku) do nothing;

-- Existing stock becomes backroom on_hand for the default variant only.
insert into public.stock_balances_variant
  (org_id, branch_id, location_id, variant_id, on_hand, reserved, available)
select s.org_id, s.branch_id, l.id, v.id, greatest(s.qty, 0), 0, greatest(s.qty, 0)
  from public.stock s
  join public.stock_locations l on l.org_id = s.org_id and l.branch_id = s.branch_id and l.code = 'BACKROOM'
  join public.product_variants v on v.org_id = s.org_id and v.product_id = s.product_id
 where s.qty > 0
on conflict (org_id, branch_id, location_id, variant_id)
  do update set on_hand = greatest(public.stock_balances_variant.on_hand, excluded.on_hand);

-- ── RLS ───────────────────────────────────────────────────────────────────────
alter table public.product_variants enable row level security;
alter table public.stock_locations enable row level security;
alter table public.stock_balances_variant enable row level security;
alter table public.variant_movements enable row level security;
alter table public.display_hierarchy enable row level security;
alter table public.display_slots enable row level security;
alter table public.display_placements enable row level security;
alter table public.display_scans enable row level security;
alter table public.display_audits enable row level security;
alter table public.display_layout_settings enable row level security;

create policy variant_staff_read on public.product_variants for select to authenticated
  using (org_id = public.current_org());
create policy variant_staff_write on public.product_variants for all to authenticated
  using (org_id = public.current_org() and public.has_perm('catalogue_edit'))
  with check (org_id = public.current_org() and public.has_perm('catalogue_edit'));

create policy stock_location_read on public.stock_locations for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy stock_location_write on public.stock_locations for all to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id) and public.has_perm('catalogue_edit'))
  with check (org_id = public.current_org() and public.can_access_branch(branch_id) and public.has_perm('catalogue_edit'));

create policy variant_balance_read on public.stock_balances_variant for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));

create policy variant_movement_read on public.variant_movements for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));

create policy display_hierarchy_read on public.display_hierarchy for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy display_slot_read on public.display_slots for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy display_placement_read on public.display_placements for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy display_scan_read on public.display_scans for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy display_audit_read on public.display_audits for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));

create policy display_layout_read on public.display_layout_settings for select to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id));
create policy display_layout_write on public.display_layout_settings for all to authenticated
  using (org_id = public.current_org() and public.can_access_branch(branch_id) and public.has_perm('catalogue_edit'))
  with check (org_id = public.current_org() and public.can_access_branch(branch_id) and public.has_perm('catalogue_edit'));

-- Explicit grants: browser clients can read everything but may only write
-- variants/locations/layouts. Stock and display changes are RPC-only.
revoke all on public.product_variants, public.stock_locations, public.display_layout_settings from anon, authenticated;
grant select, insert, update on public.product_variants, public.stock_locations, public.display_layout_settings to authenticated;

revoke all on public.stock_balances_variant, public.variant_movements,
  public.display_hierarchy, public.display_slots, public.display_placements,
  public.display_scans, public.display_audits from anon, authenticated;
grant select on public.stock_balances_variant, public.variant_movements,
  public.display_hierarchy, public.display_slots, public.display_placements,
  public.display_scans, public.display_audits to authenticated;

revoke all on function public.variant_ensure_balance(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.variant_location_id(uuid, text) from public, anon, authenticated;
revoke all on function public.variant_move(jsonb) from public, anon, authenticated;
revoke all on function public.variant_move_internal(jsonb) from public, anon, authenticated;
revoke all on function public.display_create_node(jsonb) from public, anon, authenticated;
revoke all on function public.display_update_slot(jsonb) from public, anon, authenticated;
revoke all on function public.display_place(jsonb) from public, anon, authenticated;
revoke all on function public.display_move(jsonb) from public, anon, authenticated;
revoke all on function public.display_remove(jsonb) from public, anon, authenticated;
revoke all on function public.display_scan(text, text, uuid) from public, anon, authenticated;
revoke all on function public.display_batch_place(jsonb) from public, anon, authenticated;
revoke all on function public.display_quick_fill(jsonb) from public, anon, authenticated;

grant execute on function public.variant_move(jsonb) to authenticated;
grant execute on function public.variant_move_internal(jsonb) to service_role;
grant execute on function public.display_create_node(jsonb) to authenticated;
grant execute on function public.display_update_slot(jsonb) to authenticated;
grant execute on function public.display_place(jsonb) to authenticated;
grant execute on function public.display_move(jsonb) to authenticated;
grant execute on function public.display_remove(jsonb) to authenticated;
grant execute on function public.display_scan(text, text, uuid) to authenticated;
grant execute on function public.display_batch_place(jsonb) to authenticated;
grant execute on function public.display_quick_fill(jsonb) to authenticated;
