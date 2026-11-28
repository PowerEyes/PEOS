-- PowerOS module 01_core_erp: Organisations, branches, profiles, customers, prescriptions, inventory, sales, lab, GST, repairs, appointments, staff
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 0001_foundation.sql, 0002_prescriptions.sql, 0003_inventory.sql, 0004_sales.sql, 0005_lab_gst.sql, 0006_finance_gst.sql, 0007_fixes.sql, 0008_repairs_appointments_staff.sql

-- >>> 0001_foundation.sql
-- PowerOS foundation: tenancy, branches, approved staff, customers, audit
create table organizations (id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz default now());
create table branches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  code text not null, name text not null, address text, phone text, is_active boolean default true,
  unique (org_id, code));
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  org_id uuid references organizations(id),
  full_name text, role_key text not null default 'staff',
  is_approved boolean not null default false,   -- a valid login is NOT enough; staff must be approved
  created_at timestamptz default now());
create table counters (org_id uuid, key text, value int not null default 0, primary key (org_id, key));

create function public.current_org() returns uuid language sql stable security definer set search_path = public as
$$ select org_id from profiles where id = auth.uid() and is_approved $$;

create function public.next_code(p_org uuid, p_key text, p_prefix text) returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into counters(org_id,key,value) values (p_org,p_key,1)
  on conflict (org_id,key) do update set value = counters.value + 1 returning value into n;
  return p_prefix || lpad(n::text, 4, '0');
end $$;

create table customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  customer_code text, vision_id text,           -- permanent, assigned once by trigger
  full_name text not null, phone text not null, whatsapp text, email text,
  referred_by_doctor text, gender text check (gender in ('male','female')), dob date,
  address_line1 text, address_line2 text, landmark text, city text, state text, pincode text,
  notes text check (char_length(notes) <= 500), tags text[] default '{}',
  status text not null default 'active', created_at timestamptz default now(),
  unique (org_id, customer_code), unique (org_id, vision_id));
create index on customers (org_id, full_name);
create index on customers (org_id, phone);

create function customers_assign_codes() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.customer_code := public.next_code(new.org_id,'customer','CUS-');
  new.vision_id     := public.next_code(new.org_id,'vision','VIS-');
  return new;
end $$;
create trigger trg_customers_codes before insert on customers for each row execute function customers_assign_codes();

create table audit_log (
  id bigserial primary key, org_id uuid, user_id uuid default auth.uid(),
  table_name text, row_id uuid, action text, old_data jsonb, new_data jsonb, at timestamptz default now());
create function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(org_id,table_name,row_id,action,old_data,new_data)
  values (coalesce(new.org_id,old.org_id), tg_table_name, coalesce(new.id,old.id), tg_op,
          case when tg_op<>'INSERT' then to_jsonb(old) end, case when tg_op<>'DELETE' then to_jsonb(new) end);
  return coalesce(new,old);
end $$;
create trigger trg_customers_audit after insert or update or delete on customers for each row execute function audit_row();

-- RLS: everything scoped to the approved user's organization
alter table organizations enable row level security;
alter table branches enable row level security;
alter table profiles enable row level security;
alter table customers enable row level security;
alter table audit_log enable row level security;
alter table counters enable row level security;

create policy org_read on organizations for select using (id = public.current_org());
create policy branch_read on branches for select using (org_id = public.current_org());
create policy profile_self on profiles for select using (id = auth.uid() or org_id = public.current_org());
create policy cust_select on customers for select using (org_id = public.current_org());
create policy cust_insert on customers for insert with check (org_id = public.current_org());
create policy cust_update on customers for update using (org_id = public.current_org()) with check (org_id = public.current_org());
create policy audit_read on audit_log for select using (org_id = public.current_org() and exists (select 1 from profiles where id=auth.uid() and role_key in ('owner','admin')));

-- every new login gets an UNAPPROVED profile
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into profiles(id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email)); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Demo tenant: every seeded row in the migrations below belongs to this fixed
-- organisation, so it has to exist before them. Idempotent — a database that
-- already has it (the live deployment) is untouched.
insert into organizations (id, name) values ('00000000-0000-0000-0000-000000000001', 'Power Eyes Opticals')
on conflict (id) do nothing;
insert into branches (org_id, code, name) values ('00000000-0000-0000-0000-000000000001', 'MAIN', 'Mogappair East')
on conflict (org_id, code) do nothing;

-- >>> 0002_prescriptions.sql
alter table branches add column if not exists email text, add column if not exists udyam_no text;

create table prescriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  customer_id uuid not null references customers(id),
  rx_code text, rx_date timestamptz not null default now(), valid_till date, examined_by text,
  rx_type text not null default 'Spectacle', purpose text not null default 'Distance',
  od_sph numeric(4,2), od_cyl numeric(4,2), od_axis int check (od_axis between 0 and 180), od_add numeric(4,2), od_va_dist text, od_va_near text,
  os_sph numeric(4,2), os_cyl numeric(4,2), os_axis int check (os_axis between 0 and 180), os_add numeric(4,2), os_va_dist text, os_va_near text,
  pd_far numeric(4,1), pd_near numeric(4,1), remarks text,
  source text not null default 'manual' check (source in ('manual','ocr')), image_path text,
  status text not null default 'active', created_by uuid default auth.uid(), created_at timestamptz default now(),
  unique (org_id, rx_code));
create index on prescriptions (org_id, customer_id, rx_date desc);

create function prescriptions_assign_code() returns trigger language plpgsql security definer set search_path = public as $$
begin new.rx_code := public.next_code(new.org_id,'rx','RX-'); return new; end $$;
create trigger trg_rx_code before insert on prescriptions for each row execute function prescriptions_assign_code();
create trigger trg_rx_audit after insert or update or delete on prescriptions for each row execute function audit_row();

alter table prescriptions enable row level security;
create policy rx_select on prescriptions for select using (org_id = public.current_org());
create policy rx_insert on prescriptions for insert with check (org_id = public.current_org());
create policy rx_update on prescriptions for update using (org_id = public.current_org()) with check (org_id = public.current_org());

-- private bucket; files live under <org_id>/...
insert into storage.buckets (id, name, public) values ('prescriptions','prescriptions',false) on conflict do nothing;
create policy rx_files_read on storage.objects for select using (bucket_id='prescriptions' and (storage.foldername(name))[1] = public.current_org()::text);
create policy rx_files_write on storage.objects for insert with check (bucket_id='prescriptions' and (storage.foldername(name))[1] = public.current_org()::text);

-- >>> 0003_inventory.sql
create table brands (id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  name text not null, unique (org_id, name));

create table products (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  kind text not null check (kind in ('frame','sunglass','contact_lens','accessory')),
  sku text, barcode text, brand_id uuid references brands(id), model text not null, collection text,
  gender text not null default 'unisex' check (gender in ('men','women','unisex','kids')),
  cost_price numeric(10,2), mrp numeric(10,2), selling_price numeric(10,2) not null, tax_pct numeric(4,1) not null default 5,
  power_eligible boolean not null default false,   -- true => "Choose Lens"; false => "Add to Bag"
  status text not null default 'active' check (status in ('active','draft','inactive')),
  visible_on_website boolean not null default false, featured boolean not null default false,
  new_arrival boolean not null default false, bestseller boolean not null default false,
  short_desc text, description text, images text[] not null default '{}', attrs jsonb not null default '{}',
  created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (org_id, sku), unique (org_id, barcode),
  check (not power_eligible or kind in ('frame','sunglass')));
create index on products (org_id, kind, status);

create function products_before() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.sku := public.next_code(new.org_id, 'sku_' || new.kind,
      case new.kind when 'frame' then 'FRM-' when 'sunglass' then 'SUN-' when 'contact_lens' then 'CL-' else 'ACC-' end);
    new.barcode := coalesce(nullif(new.barcode, ''), new.sku);
  else new.sku := old.sku; new.updated_at := now(); end if;
  return new;
end $$;
create trigger trg_products_before before insert or update on products for each row execute function products_before();
create trigger trg_products_audit after insert or update or delete on products for each row execute function audit_row();

create table stock (
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id), product_id uuid not null references products(id) on delete cascade,
  qty int not null default 0 constraint stock_qty_check check (qty >= 0), reorder_level int not null default 0,
  primary key (branch_id, product_id));
create table stock_movements (
  id bigserial primary key, org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id), product_id uuid not null references products(id),
  delta int not null check (delta <> 0),
  reason text not null check (reason in ('opening','purchase','sale','return','adjustment','damage','transfer_in','transfer_out')),
  note text, created_by uuid default auth.uid(), created_at timestamptz default now());
create function apply_movement() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into stock(org_id, branch_id, product_id, qty) values (new.org_id, new.branch_id, new.product_id, new.delta)
  on conflict (branch_id, product_id) do update set qty = stock.qty + new.delta;
  return new;
end $$;
create trigger trg_apply_movement after insert on stock_movements for each row execute function apply_movement();

create table lens_packages (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  code text not null, name text not null,
  design text not null check (design in ('single_vision','progressive','bifocal','reading','non_prescription')),
  segment text, short_desc text, base_price numeric(10,2) not null, mrp numeric(10,2), tax_pct numeric(4,1) not null default 5,
  features text[] not null default '{}', indexes text[] not null default '{}', coatings text[] not null default '{}',
  sph_min numeric(4,2), sph_max numeric(4,2), cyl_max numeric(4,2),
  status text not null default 'active' check (status in ('active','draft','inactive')), display_order int not null default 0,
  created_at timestamptz default now(), unique (org_id, code));
create trigger trg_lens_audit after insert or update or delete on lens_packages for each row execute function audit_row();

do $$ declare t text; begin
  foreach t in array array['brands','products','stock','stock_movements','lens_packages'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (org_id = public.current_org())', t||'_s', t);
    execute format('create policy %I on %I for insert with check (org_id = public.current_org())', t||'_i', t);
  end loop;
  foreach t in array array['products','stock','lens_packages'] loop
    execute format('create policy %I on %I for update using (org_id = public.current_org()) with check (org_id = public.current_org())', t||'_u', t);
  end loop;
end $$;

-- The website reads ONLY this controlled view
create view public_catalog as
select p.id, p.org_id, p.kind, p.sku, b.name as brand, p.model, p.collection, p.gender, p.selling_price, p.mrp,
  p.power_eligible, p.featured, p.new_arrival, p.bestseller, p.short_desc, p.description, p.images, p.attrs,
  coalesce((select sum(s.qty) from stock s where s.product_id = p.id), 0) > 0 as in_stock
from products p left join brands b on b.id = p.brand_id where p.visible_on_website and p.status = 'active';
grant select on public_catalog to anon, authenticated;

insert into storage.buckets (id, name, public) values ('product-images','product-images', true) on conflict do nothing;
create policy pimg_read on storage.objects for select using (bucket_id='product-images');
create policy pimg_write on storage.objects for insert with check (bucket_id='product-images' and (storage.foldername(name))[1] = public.current_org()::text);
create policy pimg_del on storage.objects for delete using (bucket_id='product-images' and (storage.foldername(name))[1] = public.current_org()::text);

-- >>> 0004_sales.sql
create function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and is_approved and role_key in ('owner','admin')) $$;

create table org_settings (org_id uuid not null default public.current_org() references organizations(id), key text not null, value jsonb not null, primary key (org_id, key));
alter table org_settings enable row level security;
create policy org_settings_s on org_settings for select using (org_id = public.current_org());
create policy org_settings_i on org_settings for insert with check (org_id = public.current_org() and public.is_admin());
create policy org_settings_u on org_settings for update using (org_id = public.current_org() and public.is_admin());

-- Lens index and add-ons, editable in PowerOS, read by the POS and (later) the website lens wizard
create table lens_options (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  grp text not null check (grp in ('index','addon')), code text not null, name text not null, description text,
  price numeric(10,2) not null default 0, tax_pct numeric(4,1) not null default 5, badge text,
  designs text[] not null default '{}',  -- empty = applies to every lens design
  status text not null default 'active' check (status in ('active','draft','inactive')), display_order int not null default 0,
  unique (org_id, code));
create trigger trg_lens_options_audit after insert or update or delete on lens_options for each row execute function audit_row();

create table sales (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id), kind text not null check (kind in ('quotation','order')), code text,
  customer_id uuid not null references customers(id), prescription_id uuid references prescriptions(id), rx_snapshot jsonb,
  source_quotation_id uuid references sales(id),
  status text not null check (status in ('draft','sent','converted','rejected','lab_pending','in_workshop','qc','ready','delivered','cancelled')),
  subtotal numeric(12,2) not null default 0, discount_total numeric(12,2) not null default 0, tax_included numeric(12,2) not null default 0,
  grand_total numeric(12,2) not null default 0, paid_total numeric(12,2) not null default 0,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','partial','paid')),
  needs_lab boolean not null default false, valid_until date, notes text, salesperson uuid default auth.uid(),
  created_at timestamptz default now(), updated_at timestamptz default now(), unique (org_id, code));
create index on sales (org_id, kind, created_at desc); create index on sales (org_id, customer_id);
create table sale_lines (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  sale_id uuid not null references sales(id) on delete cascade, line_no int not null,
  line_type text not null check (line_type in ('product','accessory','lens','service')),
  product_id uuid references products(id), lens_package_id uuid references lens_packages(id), option_ids uuid[] not null default '{}',
  description text not null, details text, qty int not null check (qty > 0), unit_price numeric(12,2) not null,
  discount_pct numeric(5,2) not null default 0, tax_pct numeric(4,1) not null default 0, line_total numeric(12,2) not null);
create table payments (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  sale_id uuid not null references sales(id), amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash','upi','card','bank','razorpay')), reference text,
  created_by uuid default auth.uid(), created_at timestamptz default now());

create function sales_before() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.code := public.next_code(new.org_id, 'sale_' || new.kind, case new.kind when 'quotation' then 'Q-' else 'ORD-' end);
  else new.code := old.code; new.updated_at := now(); end if;
  return new;
end $$;
create trigger trg_sales_before before insert or update on sales for each row execute function sales_before();
create trigger trg_sales_audit after insert or update on sales for each row execute function audit_row();
create trigger trg_payments_audit after insert on payments for each row execute function audit_row();

create function payments_apply() returns trigger language plpgsql security definer set search_path = public as $$
declare s sales%rowtype;
begin
  select * into s from sales where id = new.sale_id for update;
  if s.kind <> 'order' then raise exception 'Payments can only be taken on orders'; end if;
  if s.status = 'cancelled' then raise exception 'This order is cancelled'; end if;
  if s.paid_total + new.amount > s.grand_total then raise exception 'That is more than the balance due'; end if;
  update sales set paid_total = s.paid_total + new.amount,
    payment_status = case when s.paid_total + new.amount >= s.grand_total then 'paid' else 'partial' end where id = s.id;
  return new;
end $$;
create trigger trg_payments_apply after insert on payments for each row execute function payments_apply();

do $$ declare t text; begin
  foreach t in array array['lens_options','sales','sale_lines','payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (org_id = public.current_org())', t||'_s', t);
    execute format('create policy %I on %I for insert with check (org_id = public.current_org())', t||'_i', t);
  end loop;
  foreach t in array array['lens_options','sales'] loop
    execute format('create policy %I on %I for update using (org_id = public.current_org()) with check (org_id = public.current_org())', t||'_u', t);
  end loop;
end $$;

-- One atomic call: header + lines + stock + first payment. Prices come from the database, never the browser.
create function place_sale(p jsonb) returns jsonb language plpgsql as $$
declare
  v_org uuid := public.current_org(); v_kind text := p->>'kind'; v_cust uuid := (p->>'customer_id')::uuid; v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := (p->>'prescription_id')::uuid; v_qid uuid := (p->>'quotation_id')::uuid; v_rx jsonb; v_role text; v_maxdisc numeric;
  v_id uuid; v_code text; l jsonb; n int := 0; v_type text; v_qty int; v_disc numeric; v_unit numeric; v_tax numeric; v_desc text; v_det text; v_tot numeric;
  v_sub numeric := 0; v_dsc numeric := 0; v_taxinc numeric := 0; v_grand numeric := 0; v_lab boolean := false;
  v_pid uuid; v_have int; v_pkg lens_packages%rowtype; v_opts uuid[]; v_optsum numeric; v_optnames text;
  v_pay numeric := coalesce((p->'payment'->>'amount')::numeric, 0);
begin
  if v_org is null then raise exception 'Only approved staff can create sales'; end if;
  if v_kind not in ('quotation','order') then raise exception 'Unknown sale type'; end if;
  select role_key into v_role from profiles where id = auth.uid();
  v_maxdisc := coalesce((select (value #>> '{}')::numeric from org_settings where org_id = v_org and key = 'max_staff_discount_pct'), 10);
  if not exists (select 1 from customers where id = v_cust) then raise exception 'Choose a customer'; end if;
  if not exists (select 1 from branches where id = v_branch) then raise exception 'Choose a branch'; end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r where r.id = v_rx_id and r.customer_id = v_cust;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  end if;
  if v_qid is not null and not exists (select 1 from sales where id = v_qid and kind = 'quotation' and status in ('draft','sent')) then
    raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  insert into sales (branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id, status, notes, valid_until)
  values (v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, case when v_kind = 'quotation' then 'draft' else 'ready' end, nullif(p->>'notes',''),
    case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date,
      current_date + coalesce((select (value #>> '{}')::int from org_settings where org_id = v_org and key = 'quotation_valid_days'), 14)) end)
  returning id, code into v_id, v_code;

  for l in select * from jsonb_array_elements(p->'lines') loop
    n := n + 1; v_type := l->>'line_type'; v_pid := null; v_det := null; v_opts := '{}';
    v_qty := greatest(1, coalesce((l->>'qty')::int, 1)); v_disc := coalesce((l->>'discount_pct')::numeric, 0);
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount must be between 0 and 100'; end if;
    if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin') then
      raise exception 'Discounts above % percent need an owner or admin', v_maxdisc; end if;
    if v_type = 'lens' then
      select * into v_pkg from lens_packages where id = (l->>'lens_package_id')::uuid and status = 'active';
      if not found then raise exception 'Choose a lens package'; end if;
      v_opts := array(select jsonb_array_elements_text(coalesce(l->'option_ids','[]'::jsonb))::uuid);
      select coalesce(sum(price),0), string_agg(name, ', ' order by display_order) into v_optsum, v_optnames from lens_options where id = any(v_opts) and status = 'active';
      v_unit := v_pkg.base_price + v_optsum; v_tax := v_pkg.tax_pct; v_desc := v_pkg.name || ' lenses'; v_det := v_optnames; v_lab := true;
    elsif v_type in ('product','accessory') then
      v_pid := (l->>'product_id')::uuid;
      select p2.selling_price, p2.tax_pct, trim(coalesce(b.name,'') || ' ' || p2.model) into v_unit, v_tax, v_desc
        from products p2 left join brands b on b.id = p2.brand_id where p2.id = v_pid and p2.status = 'active';
      if v_unit is null then raise exception 'An item in the bag is no longer available'; end if;
      if v_kind = 'order' then
        select qty into v_have from stock where branch_id = v_branch and product_id = v_pid; v_have := coalesce(v_have, 0);
        if v_have < v_qty then raise exception 'Not enough stock for % (only % here)', v_desc, v_have; end if;
      end if;
    elsif v_type = 'service' then
      v_unit := (l->>'unit_price')::numeric; v_tax := coalesce((l->>'tax_pct')::numeric, 18); v_desc := nullif(trim(l->>'description'), '');
      if v_desc is null or v_unit is null or v_unit < 0 then raise exception 'Service items need a name and a price'; end if;
    else raise exception 'Unknown item type'; end if;

    v_tot := round(v_qty * v_unit * (1 - v_disc / 100), 2);
    v_sub := v_sub + v_qty * v_unit; v_dsc := v_dsc + (v_qty * v_unit - v_tot); v_grand := v_grand + v_tot;
    v_taxinc := v_taxinc + (v_tot - round(v_tot / (1 + v_tax / 100), 2));
    insert into sale_lines (sale_id, line_no, line_type, product_id, lens_package_id, option_ids, description, details, qty, unit_price, discount_pct, tax_pct, line_total)
    values (v_id, n, v_type, v_pid, case when v_type = 'lens' then v_pkg.id end, v_opts, v_desc, v_det, v_qty, v_unit, v_disc, v_tax, v_tot);
    if v_kind = 'order' and v_pid is not null then
      insert into stock_movements (branch_id, product_id, delta, reason, note) values (v_branch, v_pid, -v_qty, 'sale', v_code); end if;
  end loop;

  if v_kind = 'order' and v_lab and v_rx is null then raise exception 'Lens orders need a prescription. Choose one, or add a new prescription first.'; end if;
  update sales set subtotal = v_sub, discount_total = v_dsc, tax_included = v_taxinc, grand_total = v_grand, needs_lab = v_lab,
    status = case when v_kind = 'quotation' then 'draft' when v_lab then 'lab_pending' else 'ready' end where id = v_id;
  if v_qid is not null then update sales set status = 'converted' where id = v_qid; end if;
  if v_kind = 'order' and v_pay > 0 then
    insert into payments (sale_id, amount, method, reference) values (v_id, v_pay, coalesce(p->'payment'->>'method','cash'), nullif(p->'payment'->>'reference','')); end if;
  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

create function cancel_order(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; r record;
begin
  select * into s from sales where id = p_id and org_id = public.current_org() and kind = 'order' for update;
  if not found then raise exception 'Order not found'; end if;
  if s.status not in ('lab_pending','ready') then raise exception 'This order is already in production, delivered or cancelled'; end if;
  if s.paid_total > 0 then raise exception 'Refund the payments before cancelling (refunds arrive with Finance)'; end if;
  for r in select product_id, qty from sale_lines where sale_id = p_id and product_id is not null loop
    insert into stock_movements (org_id, branch_id, product_id, delta, reason, note) values (s.org_id, s.branch_id, r.product_id, r.qty, 'return', s.code || ' cancelled'); end loop;
  update sales set status = 'cancelled' where id = p_id;
end $$;

create function deliver_order(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare s sales%rowtype;
begin
  select * into s from sales where id = p_id and org_id = public.current_org() and kind = 'order' for update;
  if not found then raise exception 'Order not found'; end if;
  if s.status <> 'ready' then raise exception 'Only orders marked ready can be delivered'; end if;
  if s.paid_total < s.grand_total then raise exception 'Collect the balance of % first', s.grand_total - s.paid_total; end if;
  update sales set status = 'delivered' where id = p_id;
end $$;

-- >>> 0005_lab_gst.sql
alter table sales add column if not exists gst_applied boolean not null default true;

create table lab_orders (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id), sale_id uuid not null references sales(id), sale_line_id uuid references sale_lines(id),
  customer_id uuid not null references customers(id), code text,
  status text not null default 'to_buy' check (status in ('to_buy','ordered','received','edging','fitting','qc','ready','delivered','cancelled')),
  lens_package_id uuid references lens_packages(id), lens_desc text not null, lens_details text, frame_desc text, frame_product_id uuid references products(id),
  rx_code text, od_sph numeric(4,2), od_cyl numeric(4,2), od_axis int, od_add numeric(4,2), os_sph numeric(4,2), os_cyl numeric(4,2), os_axis int, os_add numeric(4,2),
  pd_far numeric(4,1), pd_near numeric(4,1),
  supplier_name text, ordered_at timestamptz, received_at timestamptz, due_date date, priority text not null default 'normal' check (priority in ('normal','urgent')),
  assigned_to text, qc_note text, created_at timestamptz default now(), updated_at timestamptz default now(), unique (org_id, code));
create index on lab_orders (org_id, status); create index on lab_orders (sale_id);
create table lab_events (
  id bigserial primary key, org_id uuid not null default public.current_org() references organizations(id), lab_order_id uuid not null references lab_orders(id) on delete cascade,
  from_status text, to_status text not null, note text, by_user uuid default auth.uid(), at timestamptz default now());
create function lab_before() returns trigger language plpgsql security definer set search_path = public as $$
begin if tg_op = 'INSERT' then new.code := public.next_code(new.org_id, 'lab', 'LAB-'); else new.code := old.code; new.updated_at := now(); end if; return new; end $$;
create trigger trg_lab_before before insert or update on lab_orders for each row execute function lab_before();
create trigger trg_lab_audit after insert or update on lab_orders for each row execute function audit_row();
do $$ declare t text; begin
  foreach t in array array['lab_orders','lab_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (org_id = public.current_org())', t||'_s', t);
    execute format('create policy %I on %I for insert with check (org_id = public.current_org())', t||'_i', t);
  end loop;
  create policy lab_orders_u on lab_orders for update using (org_id = public.current_org()) with check (org_id = public.current_org());
end $$;

create or replace function place_sale(p jsonb) returns jsonb language plpgsql as $$
declare
  v_org uuid := public.current_org(); v_kind text := p->>'kind'; v_cust uuid := (p->>'customer_id')::uuid; v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := (p->>'prescription_id')::uuid; v_qid uuid := (p->>'quotation_id')::uuid; v_rx jsonb; v_role text; v_maxdisc numeric;
  v_gst boolean := coalesce((select (value #>> '{}')::boolean from org_settings where org_id = public.current_org() and key = 'gst_enabled'), true);
  v_lead int := coalesce((select (value #>> '{}')::int from org_settings where org_id = public.current_org() and key = 'lab_lead_days'), 5);
  v_id uuid; v_code text; v_lid uuid; l jsonb; n int := 0; v_type text; v_qty int; v_disc numeric; v_unit numeric; v_tax numeric; v_desc text; v_det text; v_tot numeric;
  v_sub numeric := 0; v_dsc numeric := 0; v_taxinc numeric := 0; v_grand numeric := 0; v_lab boolean := false; v_pkind text;
  v_fdesc text; v_fpid uuid; v_pid uuid; v_have int; v_pkg lens_packages%rowtype; v_opts uuid[]; v_optsum numeric; v_optnames text;
  v_pay numeric := coalesce((p->'payment'->>'amount')::numeric, 0);
begin
  if v_org is null then raise exception 'Only approved staff can create sales'; end if;
  if v_kind not in ('quotation','order') then raise exception 'Unknown sale type'; end if;
  select role_key into v_role from profiles where id = auth.uid();
  v_maxdisc := coalesce((select (value #>> '{}')::numeric from org_settings where org_id = v_org and key = 'max_staff_discount_pct'), 10);
  if not exists (select 1 from customers where id = v_cust) then raise exception 'Choose a customer'; end if;
  if not exists (select 1 from branches where id = v_branch) then raise exception 'Choose a branch'; end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r where r.id = v_rx_id and r.customer_id = v_cust;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  end if;
  if v_qid is not null and not exists (select 1 from sales where id = v_qid and kind = 'quotation' and status in ('draft','sent')) then
    raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  insert into sales (branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id, status, notes, gst_applied, valid_until)
  values (v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, case when v_kind = 'quotation' then 'draft' else 'ready' end, nullif(p->>'notes',''), v_gst,
    case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date,
      current_date + coalesce((select (value #>> '{}')::int from org_settings where org_id = v_org and key = 'quotation_valid_days'), 14)) end)
  returning id, code into v_id, v_code;

  for l in select * from jsonb_array_elements(p->'lines') loop
    n := n + 1; v_type := l->>'line_type'; v_pid := null; v_det := null; v_opts := '{}';
    v_qty := greatest(1, coalesce((l->>'qty')::int, 1)); v_disc := coalesce((l->>'discount_pct')::numeric, 0);
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount must be between 0 and 100'; end if;
    if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin') then
      raise exception 'Discounts above % percent need an owner or admin', v_maxdisc; end if;
    if v_type = 'lens' then
      select * into v_pkg from lens_packages where id = (l->>'lens_package_id')::uuid and status = 'active';
      if not found then raise exception 'Choose a lens package'; end if;
      v_opts := array(select jsonb_array_elements_text(coalesce(l->'option_ids','[]'::jsonb))::uuid);
      select coalesce(sum(price),0), string_agg(name, ', ' order by display_order) into v_optsum, v_optnames from lens_options where id = any(v_opts) and status = 'active';
      v_unit := v_pkg.base_price + v_optsum; v_tax := v_pkg.tax_pct; v_desc := v_pkg.name || ' lenses'; v_det := v_optnames; v_lab := true;
    elsif v_type in ('product','accessory') then
      v_pid := (l->>'product_id')::uuid;
      select p2.selling_price, p2.tax_pct, trim(coalesce(b.name,'') || ' ' || p2.model), p2.kind into v_unit, v_tax, v_desc, v_pkind
        from products p2 left join brands b on b.id = p2.brand_id where p2.id = v_pid and p2.status = 'active';
      if v_unit is null then raise exception 'An item in the bag is no longer available'; end if;
      if v_pkind in ('frame','sunglass') then v_fdesc := v_desc; v_fpid := v_pid; end if;
      if v_kind = 'order' then
        select qty into v_have from stock where branch_id = v_branch and product_id = v_pid; v_have := coalesce(v_have, 0);
        if v_have < v_qty then raise exception 'Not enough stock for % (only % here)', v_desc, v_have; end if;
      end if;
    elsif v_type = 'service' then
      v_unit := (l->>'unit_price')::numeric; v_tax := coalesce((l->>'tax_pct')::numeric, 18); v_desc := nullif(trim(l->>'description'), '');
      if v_desc is null or v_unit is null or v_unit < 0 then raise exception 'Service items need a name and a price'; end if;
    else raise exception 'Unknown item type'; end if;
    if not v_gst then v_tax := 0; end if;   -- global GST switch is off: no tax on this document

    v_tot := round(v_qty * v_unit * (1 - v_disc / 100), 2);
    v_sub := v_sub + v_qty * v_unit; v_dsc := v_dsc + (v_qty * v_unit - v_tot); v_grand := v_grand + v_tot;
    v_taxinc := v_taxinc + (v_tot - round(v_tot / (1 + v_tax / 100), 2));
    insert into sale_lines (sale_id, line_no, line_type, product_id, lens_package_id, option_ids, description, details, qty, unit_price, discount_pct, tax_pct, line_total)
    values (v_id, n, v_type, v_pid, case when v_type = 'lens' then v_pkg.id end, v_opts, v_desc, v_det, v_qty, v_unit, v_disc, v_tax, v_tot) returning id into v_lid;
    if v_kind = 'order' and v_pid is not null then
      insert into stock_movements (branch_id, product_id, delta, reason, note) values (v_branch, v_pid, -v_qty, 'sale', v_code); end if;
    if v_kind = 'order' and v_type = 'lens' then   -- every lens line becomes a lab order carrying the customer's power
      insert into lab_orders (branch_id, sale_id, sale_line_id, customer_id, lens_package_id, lens_desc, lens_details, frame_desc, frame_product_id, rx_code,
        od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add, pd_far, pd_near, due_date)
      values (v_branch, v_id, v_lid, v_cust, v_pkg.id, v_desc, v_det, v_fdesc, v_fpid, v_rx->>'rx_code',
        (v_rx->>'od_sph')::numeric, (v_rx->>'od_cyl')::numeric, (v_rx->>'od_axis')::int, (v_rx->>'od_add')::numeric,
        (v_rx->>'os_sph')::numeric, (v_rx->>'os_cyl')::numeric, (v_rx->>'os_axis')::int, (v_rx->>'os_add')::numeric,
        (v_rx->>'pd_far')::numeric, (v_rx->>'pd_near')::numeric, current_date + v_lead);
    end if;
  end loop;

  if v_kind = 'order' and v_lab and v_rx is null then raise exception 'Lens orders need a prescription. Choose one, or add a new prescription first.'; end if;
  update sales set subtotal = v_sub, discount_total = v_dsc, tax_included = v_taxinc, grand_total = v_grand, needs_lab = v_lab,
    status = case when v_kind = 'quotation' then 'draft' when v_lab then 'lab_pending' else 'ready' end where id = v_id;
  if v_qid is not null then update sales set status = 'converted' where id = v_qid; end if;
  if v_kind = 'order' and v_pay > 0 then
    insert into payments (sale_id, amount, method, reference) values (v_id, v_pay, coalesce(p->'payment'->>'method','cash'), nullif(p->'payment'->>'reference','')); end if;
  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

create or replace function cancel_order(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; r record;
begin
  select * into s from sales where id = p_id and org_id = public.current_org() and kind = 'order' for update;
  if not found then raise exception 'Order not found'; end if;
  if s.status not in ('lab_pending','ready') then raise exception 'This order is already in production, delivered or cancelled'; end if;
  if exists (select 1 from lab_orders where sale_id = p_id and status not in ('to_buy','cancelled')) then raise exception 'Lenses were already bought for this order, so it cannot be cancelled'; end if;
  if s.paid_total > 0 then raise exception 'Refund the payments before cancelling (refunds arrive with Finance)'; end if;
  for r in select product_id, qty from sale_lines where sale_id = p_id and product_id is not null loop
    insert into stock_movements (org_id, branch_id, product_id, delta, reason, note) values (s.org_id, s.branch_id, r.product_id, r.qty, 'return', s.code || ' cancelled'); end loop;
  update lab_orders set status = 'cancelled' where sale_id = p_id;
  update sales set status = 'cancelled' where id = p_id;
end $$;

create or replace function deliver_order(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare s sales%rowtype;
begin
  select * into s from sales where id = p_id and org_id = public.current_org() and kind = 'order' for update;
  if not found then raise exception 'Order not found'; end if;
  if s.status <> 'ready' then raise exception 'Only orders marked ready can be delivered'; end if;
  if s.paid_total < s.grand_total then raise exception 'Collect the balance of % first', s.grand_total - s.paid_total; end if;
  update lab_orders set status = 'delivered' where sale_id = p_id and status = 'ready';
  update sales set status = 'delivered' where id = p_id;
end $$;

-- Moves one or many lab orders one legal step; keeps the order status in sync and writes the timeline.
create function advance_lab_orders(p_ids uuid[], p_to text, p_note text default null, p_supplier text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r lab_orders%rowtype; m int;
begin
  if public.current_org() is null then raise exception 'Only approved staff can update lab orders'; end if;
  for r in select * from lab_orders where id = any(p_ids) and org_id = public.current_org() for update loop
    if not ((r.status, p_to) in (('to_buy','ordered'),('ordered','received'),('received','edging'),('edging','fitting'),('fitting','qc'),('qc','ready'),('qc','fitting'))) then
      raise exception '% cannot move from % to %', r.code, r.status, p_to; end if;
    if p_to = 'ordered' and coalesce(nullif(trim(p_supplier),''), r.supplier_name) is null then raise exception 'Enter the supplier name'; end if;
    if r.status = 'qc' and p_to = 'fitting' and coalesce(trim(p_note),'') = '' then raise exception 'Describe what needs rework'; end if;
    update lab_orders set status = p_to,
      supplier_name = case when p_to = 'ordered' then coalesce(nullif(trim(p_supplier),''), supplier_name) else supplier_name end,
      ordered_at = case when p_to = 'ordered' then now() else ordered_at end, received_at = case when p_to = 'received' then now() else received_at end,
      qc_note = case when r.status = 'qc' and p_to = 'fitting' then p_note else qc_note end where id = r.id;
    insert into lab_events (org_id, lab_order_id, from_status, to_status, note) values (r.org_id, r.id, r.status, p_to, nullif(trim(p_note),''));
    select min(case status when 'to_buy' then 1 when 'ordered' then 2 when 'received' then 3 when 'edging' then 4 when 'fitting' then 5 when 'qc' then 6 else 7 end)
      into m from lab_orders where sale_id = r.sale_id and status not in ('cancelled','delivered');
    update sales set status = case when m = 7 then 'ready' when m = 6 then 'qc' when m >= 4 then 'in_workshop' else 'lab_pending' end
      where id = r.sale_id and status in ('lab_pending','in_workshop','qc','ready');
  end loop;
end $$;

-- >>> 0006_finance_gst.sql
-- ─── 1. Product-level GST fields ───────────────────────────────────────────
alter table products
  add column if not exists hsn text,
  add column if not exists price_mode text not null default 'inclusive' check (price_mode in ('inclusive','exclusive'));

-- ─── 2. Sale-line GST snapshot (so old invoices are never altered) ──────────
alter table sale_lines
  add column if not exists hsn text,
  add column if not exists price_mode text not null default 'inclusive',
  add column if not exists taxable_value numeric(12,2) not null default 0,
  add column if not exists cgst_pct numeric(5,2) not null default 0,
  add column if not exists cgst_amt numeric(12,2) not null default 0,
  add column if not exists sgst_pct numeric(5,2) not null default 0,
  add column if not exists sgst_amt numeric(12,2) not null default 0,
  add column if not exists igst_pct numeric(5,2) not null default 0,
  add column if not exists igst_amt numeric(12,2) not null default 0;

-- ─── 3. Sale-header GST totals ──────────────────────────────────────────────
alter table sales
  add column if not exists supply_type text not null default 'intrastate' check (supply_type in ('intrastate','interstate')),
  add column if not exists state_of_supply text not null default 'Tamil Nadu',
  add column if not exists recipient_gstin text,
  add column if not exists taxable_total numeric(12,2) not null default 0,
  add column if not exists cgst_total numeric(12,2) not null default 0,
  add column if not exists sgst_total numeric(12,2) not null default 0,
  add column if not exists igst_total numeric(12,2) not null default 0;

-- ─── 4. Suppliers ───────────────────────────────────────────────────────────
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  name text not null, gstin text, phone text, email text, address text,
  state text not null default 'Tamil Nadu',
  status text not null default 'active' check (status in ('active','inactive')),
  created_at timestamptz default now(), unique (org_id, name));

-- ─── 5. Purchase invoices (for ITC tracking) ────────────────────────────────
create table purchase_invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  supplier_id uuid references suppliers(id),
  supplier_name text not null, supplier_gstin text,
  invoice_no text not null, invoice_date date not null,
  supply_type text not null default 'intrastate' check (supply_type in ('intrastate','interstate')),
  subtotal numeric(12,2) not null default 0, tax_total numeric(12,2) not null default 0, grand_total numeric(12,2) not null default 0,
  cgst_total numeric(12,2) not null default 0, sgst_total numeric(12,2) not null default 0, igst_total numeric(12,2) not null default 0,
  status text not null default 'unpaid' check (status in ('unpaid','paid')), paid_on date,
  notes text, created_at timestamptz default now(), unique (org_id, supplier_id, invoice_no));

create table purchase_items (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  purchase_id uuid not null references purchase_invoices(id) on delete cascade,
  description text not null, hsn text, qty int not null default 1, unit_price numeric(12,2) not null,
  tax_pct numeric(4,1) not null default 18, taxable_value numeric(12,2) not null default 0,
  cgst_amt numeric(12,2) not null default 0, sgst_amt numeric(12,2) not null default 0, igst_amt numeric(12,2) not null default 0, line_total numeric(12,2) not null);

-- ─── 6. Expenses ────────────────────────────────────────────────────────────
create table expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  category text not null, description text not null, amount numeric(12,2) not null check (amount > 0),
  expense_date date not null default current_date, payment_method text not null default 'cash' check (payment_method in ('cash','upi','card','bank')),
  reference text, receipt_path text, approved_by uuid, created_by uuid default auth.uid(), created_at timestamptz default now());
create index on expenses (org_id, expense_date desc);

-- ─── 7. Credit notes (returns, reversals) ──────────────────────────────────
create table credit_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  code text, original_sale_id uuid not null references sales(id),
  customer_id uuid not null references customers(id),
  reason text not null, refund_method text check (refund_method in ('cash','upi','card','bank','store_credit')),
  subtotal numeric(12,2) not null default 0, cgst_total numeric(12,2) not null default 0,
  sgst_total numeric(12,2) not null default 0, igst_total numeric(12,2) not null default 0,
  grand_total numeric(12,2) not null default 0, status text not null default 'issued' check (status in ('issued','refunded')),
  created_by uuid default auth.uid(), created_at timestamptz default now(), unique (org_id, code));
create table credit_note_lines (
  id uuid primary key default gen_random_uuid(), org_id uuid not null default public.current_org() references organizations(id),
  credit_note_id uuid not null references credit_notes(id) on delete cascade,
  original_line_id uuid references sale_lines(id),
  description text not null, qty int not null check (qty > 0), unit_price numeric(12,2) not null,
  taxable_value numeric(12,2) not null default 0, cgst_pct numeric(5,2) not null default 0,
  cgst_amt numeric(12,2) not null default 0, sgst_pct numeric(5,2) not null default 0,
  sgst_amt numeric(12,2) not null default 0, igst_pct numeric(5,2) not null default 0,
  igst_amt numeric(12,2) not null default 0, line_total numeric(12,2) not null);

create function credit_notes_before() returns trigger language plpgsql security definer set search_path = public as $$
begin new.code := public.next_code(new.org_id,'credit_note','CN-'); return new; end $$;
create trigger trg_cn_before before insert on credit_notes for each row execute function credit_notes_before();

-- ─── 8. Day closings ────────────────────────────────────────────────────────
create table day_closings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  closing_date date not null, opening_cash numeric(12,2) not null default 0,
  actual_cash numeric(12,2) not null, expected_cash numeric(12,2) not null default 0,
  cash_difference numeric(12,2) not null default 0,
  cash_sales numeric(12,2) not null default 0, upi_sales numeric(12,2) not null default 0,
  card_sales numeric(12,2) not null default 0, bank_sales numeric(12,2) not null default 0,
  total_sales numeric(12,2) not null default 0, order_count int not null default 0,
  notes text, closed_by uuid default auth.uid(), created_at timestamptz default now(),
  unique (org_id, branch_id, closing_date));

-- ─── 9. GST periods ─────────────────────────────────────────────────────────
create table gst_periods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  period_year int not null, period_month int not null check (period_month between 1 and 12),
  status text not null default 'open' check (status in ('open','closed')),
  output_cgst numeric(12,2), output_sgst numeric(12,2), output_igst numeric(12,2),
  input_cgst numeric(12,2), input_sgst numeric(12,2), input_igst numeric(12,2),
  net_liability numeric(12,2), closed_by uuid, closed_at timestamptz, created_at timestamptz default now(),
  unique (org_id, period_year, period_month));

-- ─── 10. RLS ────────────────────────────────────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['suppliers','purchase_invoices','purchase_items','expenses','credit_notes','credit_note_lines','day_closings','gst_periods'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (org_id = public.current_org())', t||'_s', t);
    execute format('create policy %I on %I for insert with check (org_id = public.current_org())', t||'_i', t);
  end loop;
  foreach t in array array['purchase_invoices','expenses','credit_notes','day_closings'] loop
    execute format('create policy %I on %I for update using (org_id = public.current_org())', t||'_u', t);
  end loop;
end $$;

-- ─── 11. Rewrite place_sale with proper GST split ───────────────────────────
create or replace function place_sale(p jsonb) returns jsonb language plpgsql as $$
declare
  v_org uuid := public.current_org(); v_kind text := p->>'kind'; v_cust uuid := (p->>'customer_id')::uuid; v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := (p->>'prescription_id')::uuid; v_qid uuid := (p->>'quotation_id')::uuid; v_rx jsonb; v_role text; v_maxdisc numeric;
  v_gst boolean := coalesce((select (value #>> '{}')::boolean from org_settings where org_id = public.current_org() and key = 'gst_enabled'), true);
  v_gstin text := coalesce((select (value #>> '{}') from org_settings where org_id = public.current_org() and key = 'gstin'), '');
  v_lead int := coalesce((select (value #>> '{}')::int from org_settings where org_id = public.current_org() and key = 'lab_lead_days'), 5);
  v_supply_type text := coalesce(nullif(p->>'supply_type',''), 'intrastate');
  v_state_of_supply text := coalesce(nullif(p->>'state_of_supply',''), 'Tamil Nadu');
  v_recipient_gstin text := nullif(trim(coalesce(p->>'recipient_gstin','')), '');
  v_id uuid; v_code text; v_lid uuid; l jsonb; n int := 0;
  v_type text; v_qty int; v_disc numeric; v_unit numeric; v_tax numeric; v_desc text; v_det text;
  v_hsn text; v_pmode text;
  v_taxable numeric; v_tax_amt numeric; v_cgst_p numeric; v_sgst_p numeric; v_igst_p numeric;
  v_cgst_a numeric; v_sgst_a numeric; v_igst_a numeric; v_tot numeric;
  v_sub numeric := 0; v_dsc numeric := 0; v_taxable_tot numeric := 0;
  v_cgst_tot numeric := 0; v_sgst_tot numeric := 0; v_igst_tot numeric := 0; v_grand numeric := 0;
  v_lab boolean := false; v_pkind text; v_fdesc text; v_fpid uuid;
  v_pid uuid; v_have int; v_pkg lens_packages%rowtype; v_opts uuid[]; v_optsum numeric; v_optnames text;
  v_pay numeric := coalesce((p->'payment'->>'amount')::numeric, 0);
begin
  if v_org is null then raise exception 'Only approved staff can create sales'; end if;
  if v_kind not in ('quotation','order') then raise exception 'Unknown sale type'; end if;
  select role_key into v_role from profiles where id = auth.uid();
  v_maxdisc := coalesce((select (value #>> '{}')::numeric from org_settings where org_id = v_org and key = 'max_staff_discount_pct'), 10);
  if not exists (select 1 from customers where id = v_cust) then raise exception 'Choose a customer'; end if;
  if not exists (select 1 from branches where id = v_branch) then raise exception 'Choose a branch'; end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r where r.id = v_rx_id and r.customer_id = v_cust;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  end if;
  if v_qid is not null and not exists (select 1 from sales where id = v_qid and kind = 'quotation' and status in ('draft','sent')) then
    raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  insert into sales (branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id, status, notes, gst_applied, supply_type, state_of_supply, recipient_gstin, valid_until)
  values (v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, 'draft', nullif(p->>'notes',''), v_gst, v_supply_type, v_state_of_supply, v_recipient_gstin,
    case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date, current_date + coalesce((select (value #>> '{}')::int from org_settings where org_id = v_org and key = 'quotation_valid_days'), 14)) end)
  returning id, code into v_id, v_code;

  for l in select * from jsonb_array_elements(p->'lines') loop
    n := n + 1; v_type := l->>'line_type'; v_pid := null; v_det := null; v_opts := '{}';
    v_hsn := null; v_pmode := 'inclusive';
    v_qty := greatest(1, coalesce((l->>'qty')::int, 1)); v_disc := coalesce((l->>'discount_pct')::numeric, 0);
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount must be between 0 and 100'; end if;
    if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin') then
      raise exception 'Discounts above % percent need an owner or admin', v_maxdisc; end if;

    if v_type = 'lens' then
      select * into v_pkg from lens_packages where id = (l->>'lens_package_id')::uuid and status = 'active';
      if not found then raise exception 'Choose a lens package'; end if;
      v_opts := array(select jsonb_array_elements_text(coalesce(l->'option_ids','[]'::jsonb))::uuid);
      select coalesce(sum(price),0), string_agg(name, ', ' order by display_order) into v_optsum, v_optnames from lens_options where id = any(v_opts) and status = 'active';
      v_unit := v_pkg.base_price + v_optsum; v_tax := v_pkg.tax_pct; v_desc := v_pkg.name || ' lenses'; v_det := v_optnames;
      v_hsn := '900150'; v_pmode := 'inclusive'; v_lab := true;
    elsif v_type in ('product','accessory') then
      v_pid := (l->>'product_id')::uuid;
      select p2.selling_price, p2.tax_pct, trim(coalesce(b.name,'') || ' ' || p2.model), p2.kind, coalesce(p2.hsn,''), p2.price_mode
        into v_unit, v_tax, v_desc, v_pkind, v_hsn, v_pmode
        from products p2 left join brands b on b.id = p2.brand_id where p2.id = v_pid and p2.status = 'active';
      if v_unit is null then raise exception 'An item in the bag is no longer available'; end if;
      if v_pkind in ('frame','sunglass') then v_fdesc := v_desc; v_fpid := v_pid; end if;
      if v_kind = 'order' then
        select qty into v_have from stock where branch_id = v_branch and product_id = v_pid; v_have := coalesce(v_have, 0);
        if v_have < v_qty then raise exception 'Not enough stock for % (only % here)', v_desc, v_have; end if;
      end if;
    elsif v_type = 'service' then
      v_unit := (l->>'unit_price')::numeric; v_tax := coalesce((l->>'tax_pct')::numeric, 18); v_desc := nullif(trim(l->>'description'), '');
      if v_desc is null or v_unit is null or v_unit < 0 then raise exception 'Service items need a name and a price'; end if;
      v_hsn := '999999'; v_pmode := 'exclusive';
    else raise exception 'Unknown item type'; end if;

    if not v_gst then v_tax := 0; end if;

    -- Calculate totals based on price mode
    if v_pmode = 'exclusive' then
      v_taxable := round(v_qty * v_unit * (1 - v_disc/100), 2);
      v_tax_amt := round(v_taxable * v_tax / 100, 2);
      v_tot := v_taxable + v_tax_amt;
    else -- inclusive
      v_tot := round(v_qty * v_unit * (1 - v_disc/100), 2);
      v_taxable := case when v_tax > 0 then round(v_tot / (1 + v_tax/100), 2) else v_tot end;
      v_tax_amt := v_tot - v_taxable;
    end if;

    -- Split CGST/SGST vs IGST
    if v_gst and v_supply_type = 'intrastate' then
      v_cgst_p := v_tax/2; v_sgst_p := v_tax/2; v_igst_p := 0;
      v_cgst_a := round(v_tax_amt/2, 2); v_sgst_a := v_tax_amt - round(v_tax_amt/2, 2); v_igst_a := 0;
    elsif v_gst then
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := v_tax;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := v_tax_amt;
    else
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := 0; v_cgst_a := 0; v_sgst_a := 0; v_igst_a := 0;
    end if;

    v_sub := v_sub + v_qty * v_unit;
    v_dsc := v_dsc + (v_qty * v_unit * (1 - v_disc/100) - v_taxable - v_tax_amt);
    v_taxable_tot := v_taxable_tot + v_taxable;
    v_cgst_tot := v_cgst_tot + v_cgst_a; v_sgst_tot := v_sgst_tot + v_sgst_a; v_igst_tot := v_igst_tot + v_igst_a;
    v_grand := v_grand + v_tot;

    insert into sale_lines (sale_id, line_no, line_type, product_id, lens_package_id, option_ids, description, details, qty, unit_price, discount_pct, tax_pct, line_total,
      hsn, price_mode, taxable_value, cgst_pct, cgst_amt, sgst_pct, sgst_amt, igst_pct, igst_amt)
    values (v_id, n, v_type, v_pid, case when v_type='lens' then v_pkg.id end, v_opts, v_desc, v_det, v_qty, v_unit, v_disc, v_tax, v_tot,
      v_hsn, v_pmode, v_taxable, v_cgst_p, v_cgst_a, v_sgst_p, v_sgst_a, v_igst_p, v_igst_a) returning id into v_lid;

    if v_kind = 'order' and v_pid is not null then
      insert into stock_movements (branch_id, product_id, delta, reason, note) values (v_branch, v_pid, -v_qty, 'sale', v_code); end if;
    if v_kind = 'order' and v_type = 'lens' then
      insert into lab_orders (branch_id, sale_id, sale_line_id, customer_id, lens_package_id, lens_desc, lens_details, frame_desc, frame_product_id, rx_code,
        od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add, pd_far, pd_near, due_date)
      values (v_branch, v_id, v_lid, v_cust, v_pkg.id, v_desc, v_det, v_fdesc, v_fpid, v_rx->>'rx_code',
        (v_rx->>'od_sph')::numeric, (v_rx->>'od_cyl')::numeric, (v_rx->>'od_axis')::int, (v_rx->>'od_add')::numeric,
        (v_rx->>'os_sph')::numeric, (v_rx->>'os_cyl')::numeric, (v_rx->>'os_axis')::int, (v_rx->>'os_add')::numeric,
        (v_rx->>'pd_far')::numeric, (v_rx->>'pd_near')::numeric, current_date + v_lead); end if;
  end loop;

  if v_kind = 'order' and v_lab and v_rx is null then raise exception 'Lens orders need a prescription.'; end if;
  update sales set subtotal = v_sub, discount_total = greatest(0, v_dsc), tax_included = v_cgst_tot + v_sgst_tot + v_igst_tot,
    grand_total = v_grand, taxable_total = v_taxable_tot,
    cgst_total = v_cgst_tot, sgst_total = v_sgst_tot, igst_total = v_igst_tot, needs_lab = v_lab,
    status = case when v_kind='quotation' then 'draft' when v_lab then 'lab_pending' else 'ready' end where id = v_id;
  if v_qid is not null then update sales set status = 'converted' where id = v_qid; end if;
  if v_kind = 'order' and v_pay > 0 then
    insert into payments (sale_id, amount, method, reference) values (v_id, v_pay, coalesce(p->'payment'->>'method','cash'), nullif(p->'payment'->>'reference','')); end if;
  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

-- ─── 12. Create credit note ──────────────────────────────────────────────────
create function create_credit_note(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.current_org(); v_sale sales%rowtype; v_cn_id uuid; v_cn_code text;
  l jsonb; v_orig sale_lines%rowtype;
  v_sub numeric := 0; v_cg numeric := 0; v_sg numeric := 0; v_ig numeric := 0; v_total numeric := 0; v_rqty int;
begin
  if v_org is null then raise exception 'Only approved staff can issue credit notes'; end if;
  select * into v_sale from sales where id = (p->>'sale_id')::uuid and org_id = v_org;
  if not found then raise exception 'Order not found'; end if;
  if v_sale.status in ('cancelled') then raise exception 'Cannot return a cancelled order'; end if;
  insert into credit_notes (branch_id, original_sale_id, customer_id, reason, refund_method)
  values (v_sale.branch_id, v_sale.id, v_sale.customer_id, coalesce(nullif(trim(p->>'reason'),''), 'Customer return'), nullif(p->>'refund_method',''))
  returning id, code into v_cn_id, v_cn_code;
  for l in select * from jsonb_array_elements(p->'lines') loop
    select * into v_orig from sale_lines where id = (l->>'line_id')::uuid and sale_id = v_sale.id;
    if not found then raise exception 'Line not found on this order'; end if;
    v_rqty := least(greatest(1, (l->>'qty')::int), v_orig.qty);
    declare v_taxable numeric := round(v_orig.taxable_value / v_orig.qty * v_rqty, 2);
        v_cg_a numeric := round(v_orig.cgst_amt / v_orig.qty * v_rqty, 2);
        v_sg_a numeric := round(v_orig.sgst_amt / v_orig.qty * v_rqty, 2);
        v_ig_a numeric := round(v_orig.igst_amt / v_orig.qty * v_rqty, 2);
        v_lt numeric := round(v_orig.line_total / v_orig.qty * v_rqty, 2);
    begin
      insert into credit_note_lines (credit_note_id, original_line_id, description, qty, unit_price, taxable_value,
        cgst_pct, cgst_amt, sgst_pct, sgst_amt, igst_pct, igst_amt, line_total)
      values (v_cn_id, v_orig.id, v_orig.description, v_rqty, v_orig.unit_price, v_taxable,
        v_orig.cgst_pct, v_cg_a, v_orig.sgst_pct, v_sg_a, v_orig.igst_pct, v_ig_a, v_lt);
      v_sub := v_sub + v_taxable; v_cg := v_cg + v_cg_a; v_sg := v_sg + v_sg_a; v_ig := v_ig + v_ig_a; v_total := v_total + v_lt;
      if v_orig.product_id is not null then
        insert into stock_movements (branch_id, product_id, delta, reason, note)
        values (v_sale.branch_id, v_orig.product_id, v_rqty, 'return', v_cn_code); end if;
    end;
  end loop;
  update credit_notes set subtotal = v_sub, cgst_total = v_cg, sgst_total = v_sg, igst_total = v_ig, grand_total = v_total where id = v_cn_id;
  return jsonb_build_object('id', v_cn_id, 'code', v_cn_code);
end $$;

-- suppliers_s / suppliers_i are already created by the RLS loop above (§10);
-- suppliers_u is not, so only that one is new. Guard both so a fresh database
-- bootstraps cleanly instead of dying with 42710.
alter table suppliers enable row level security;
drop policy if exists suppliers_s on suppliers;
create policy suppliers_s on suppliers for select using (org_id = public.current_org());
drop policy if exists suppliers_i on suppliers;
create policy suppliers_i on suppliers for insert with check (org_id = public.current_org());
drop policy if exists suppliers_u on suppliers;
create policy suppliers_u on suppliers for update using (org_id = public.current_org());

-- >>> 0007_fixes.sql
-- ── Fix 1: place_sale v_dsc per-line formula was wrong ──────────────────────
-- Old formula gave 0 for inclusive pricing and negative for exclusive.
-- Fix: compute discount_total = subtotal - grand_total at the end, not per line.
create or replace function place_sale(p jsonb) returns jsonb language plpgsql as $$
declare
  v_org uuid := public.current_org(); v_kind text := p->>'kind'; v_cust uuid := (p->>'customer_id')::uuid; v_branch uuid := (p->>'branch_id')::uuid;
  v_rx_id uuid := (p->>'prescription_id')::uuid; v_qid uuid := (p->>'quotation_id')::uuid; v_rx jsonb; v_role text; v_maxdisc numeric;
  v_gst boolean := coalesce((select (value #>> '{}')::boolean from org_settings where org_id = public.current_org() and key = 'gst_enabled'), true);
  v_lead int := coalesce((select (value #>> '{}')::int from org_settings where org_id = public.current_org() and key = 'lab_lead_days'), 5);
  v_supply_type text := coalesce(nullif(p->>'supply_type',''), 'intrastate');
  v_state_of_supply text := coalesce(nullif(p->>'state_of_supply',''), 'Tamil Nadu');
  v_recipient_gstin text := nullif(trim(coalesce(p->>'recipient_gstin','')), '');
  v_id uuid; v_code text; v_lid uuid; l jsonb; n int := 0;
  v_type text; v_qty int; v_disc numeric; v_unit numeric; v_tax numeric; v_desc text; v_det text;
  v_hsn text; v_pmode text;
  v_taxable numeric; v_tax_amt numeric; v_cgst_p numeric; v_sgst_p numeric; v_igst_p numeric;
  v_cgst_a numeric; v_sgst_a numeric; v_igst_a numeric; v_tot numeric;
  -- subtotal = sum of listed prices (before discount), always inclusive-of-tax
  -- grand_total = sum of actual amounts paid
  v_sub numeric := 0; v_grand numeric := 0; v_taxable_tot numeric := 0;
  v_cgst_tot numeric := 0; v_sgst_tot numeric := 0; v_igst_tot numeric := 0;
  v_lab boolean := false; v_pkind text; v_fdesc text; v_fpid uuid;
  v_pid uuid; v_have int; v_pkg lens_packages%rowtype; v_opts uuid[]; v_optsum numeric; v_optnames text;
  v_pay numeric := coalesce((p->'payment'->>'amount')::numeric, 0);
begin
  if v_org is null then raise exception 'Only approved staff can create sales'; end if;
  if v_kind not in ('quotation','order') then raise exception 'Unknown sale type'; end if;
  select role_key into v_role from profiles where id = auth.uid();
  v_maxdisc := coalesce((select (value #>> '{}')::numeric from org_settings where org_id = v_org and key = 'max_staff_discount_pct'), 10);
  if not exists (select 1 from customers where id = v_cust) then raise exception 'Choose a customer'; end if;
  if not exists (select 1 from branches where id = v_branch) then raise exception 'Choose a branch'; end if;
  if v_rx_id is not null then
    select to_jsonb(r) into v_rx from prescriptions r where r.id = v_rx_id and r.customer_id = v_cust;
    if v_rx is null then raise exception 'That prescription does not belong to this customer'; end if;
  end if;
  if v_qid is not null and not exists (select 1 from sales where id = v_qid and kind = 'quotation' and status in ('draft','sent'))
    then raise exception 'That quotation can no longer be converted'; end if;
  if jsonb_array_length(coalesce(p->'lines','[]'::jsonb)) = 0 then raise exception 'Add at least one item'; end if;

  insert into sales (branch_id, kind, customer_id, prescription_id, rx_snapshot, source_quotation_id,
    status, notes, gst_applied, supply_type, state_of_supply, recipient_gstin, valid_until)
  values (v_branch, v_kind, v_cust, v_rx_id, v_rx, v_qid, 'draft', nullif(p->>'notes',''),
    v_gst, v_supply_type, v_state_of_supply, v_recipient_gstin,
    case when v_kind = 'quotation' then coalesce((p->>'valid_until')::date,
      current_date + coalesce((select (value #>> '{}')::int from org_settings where org_id = v_org and key = 'quotation_valid_days'), 14)) end)
  returning id, code into v_id, v_code;

  for l in select * from jsonb_array_elements(p->'lines') loop
    n := n + 1; v_type := l->>'line_type'; v_pid := null; v_det := null; v_opts := '{}';
    v_hsn := null; v_pmode := 'inclusive';
    v_qty := greatest(1, coalesce((l->>'qty')::int, 1));
    v_disc := coalesce((l->>'discount_pct')::numeric, 0);
    if v_disc < 0 or v_disc > 100 then raise exception 'Discount must be 0–100'; end if;
    if v_disc > v_maxdisc and coalesce(v_role,'') not in ('owner','admin')
      then raise exception 'Discounts above % need an owner or admin', concat(v_maxdisc, '%'); end if;

    if v_type = 'lens' then
      select * into v_pkg from lens_packages where id = (l->>'lens_package_id')::uuid and status = 'active';
      if not found then raise exception 'Choose an active lens package'; end if;
      v_opts := array(select jsonb_array_elements_text(coalesce(l->'option_ids','[]'::jsonb))::uuid);
      select coalesce(sum(price),0), string_agg(name, ', ' order by display_order)
        into v_optsum, v_optnames from lens_options where id = any(v_opts) and status = 'active';
      v_unit := v_pkg.base_price + v_optsum; v_tax := v_pkg.tax_pct;
      v_desc := v_pkg.name || ' lenses'; v_det := v_optnames;
      v_hsn := '900150'; v_pmode := 'inclusive'; v_lab := true;

    elsif v_type in ('product','accessory') then
      v_pid := (l->>'product_id')::uuid;
      select p2.selling_price, p2.tax_pct, trim(coalesce(b.name,'') || ' ' || p2.model),
             p2.kind, coalesce(p2.hsn,''), p2.price_mode
        into v_unit, v_tax, v_desc, v_pkind, v_hsn, v_pmode
        from products p2 left join brands b on b.id = p2.brand_id
       where p2.id = v_pid and p2.status = 'active';
      if v_unit is null then raise exception 'An item is no longer available'; end if;
      if v_pkind in ('frame','sunglass') then v_fdesc := v_desc; v_fpid := v_pid; end if;
      if v_kind = 'order' then
        select qty into v_have from stock where branch_id = v_branch and product_id = v_pid;
        v_have := coalesce(v_have, 0);
        if v_have < v_qty then raise exception 'Not enough stock for % (only % here)', v_desc, v_have; end if;
      end if;

    elsif v_type = 'service' then
      v_unit := (l->>'unit_price')::numeric; v_tax := coalesce((l->>'tax_pct')::numeric, 18);
      v_desc := nullif(trim(l->>'description'), '');
      if v_desc is null or v_unit is null or v_unit < 0
        then raise exception 'Service items need a name and a price'; end if;
      v_hsn := '999999'; v_pmode := 'exclusive';
    else raise exception 'Unknown item type: %', v_type;
    end if;

    if not v_gst then v_tax := 0; end if;

    -- ── Price / tax calculation ──────────────────────────────────────────────
    if v_pmode = 'exclusive' then
      v_taxable := round(v_qty * v_unit * (1 - v_disc/100), 2);
      v_tax_amt := round(v_taxable * v_tax / 100, 2);
      v_tot     := v_taxable + v_tax_amt;
      -- Subtotal for exclusive = full price including tax (MRP equivalent)
      v_sub := v_sub + round(v_qty * v_unit * (1 + v_tax/100), 2);
    else -- inclusive (default for Indian retail)
      v_tot     := round(v_qty * v_unit * (1 - v_disc/100), 2);
      v_taxable := case when v_tax > 0 then round(v_tot / (1 + v_tax/100), 2) else v_tot end;
      v_tax_amt := v_tot - v_taxable;
      v_sub := v_sub + v_qty * v_unit;
    end if;

    -- ── CGST/SGST vs IGST split ─────────────────────────────────────────────
    if v_gst and v_supply_type = 'intrastate' then
      v_cgst_p := v_tax/2; v_sgst_p := v_tax/2; v_igst_p := 0;
      v_cgst_a := round(v_tax_amt/2, 2); v_sgst_a := v_tax_amt - round(v_tax_amt/2,2); v_igst_a := 0;
    elsif v_gst then
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := v_tax;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := v_tax_amt;
    else
      v_cgst_p := 0; v_sgst_p := 0; v_igst_p := 0;
      v_cgst_a := 0; v_sgst_a := 0; v_igst_a := 0;
    end if;

    v_grand       := v_grand + v_tot;
    v_taxable_tot := v_taxable_tot + v_taxable;
    v_cgst_tot    := v_cgst_tot + v_cgst_a;
    v_sgst_tot    := v_sgst_tot + v_sgst_a;
    v_igst_tot    := v_igst_tot + v_igst_a;

    insert into sale_lines (sale_id, line_no, line_type, product_id, lens_package_id, option_ids,
      description, details, qty, unit_price, discount_pct, tax_pct, line_total,
      hsn, price_mode, taxable_value, cgst_pct, cgst_amt, sgst_pct, sgst_amt, igst_pct, igst_amt)
    values (v_id, n, v_type, v_pid,
      case when v_type = 'lens' then v_pkg.id end, v_opts,
      v_desc, v_det, v_qty, v_unit, v_disc, v_tax, v_tot,
      v_hsn, v_pmode, v_taxable, v_cgst_p, v_cgst_a, v_sgst_p, v_sgst_a, v_igst_p, v_igst_a)
    returning id into v_lid;

    if v_kind = 'order' and v_pid is not null then
      insert into stock_movements (branch_id, product_id, delta, reason, note)
      values (v_branch, v_pid, -v_qty, 'sale', v_code);
    end if;

    if v_kind = 'order' and v_type = 'lens' then
      insert into lab_orders (branch_id, sale_id, sale_line_id, customer_id,
        lens_package_id, lens_desc, lens_details, frame_desc, frame_product_id,
        rx_code, od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add,
        pd_far, pd_near, due_date)
      values (v_branch, v_id, v_lid, v_cust, v_pkg.id, v_desc, v_det, v_fdesc, v_fpid,
        v_rx->>'rx_code',
        (v_rx->>'od_sph')::numeric, (v_rx->>'od_cyl')::numeric,
        (v_rx->>'od_axis')::int,    (v_rx->>'od_add')::numeric,
        (v_rx->>'os_sph')::numeric, (v_rx->>'os_cyl')::numeric,
        (v_rx->>'os_axis')::int,    (v_rx->>'os_add')::numeric,
        (v_rx->>'pd_far')::numeric, (v_rx->>'pd_near')::numeric,
        current_date + v_lead);
    end if;
  end loop;

  if v_kind = 'order' and v_lab and v_rx is null
    then raise exception 'Lens orders need a prescription. Add one first.'; end if;

  update sales set
    subtotal      = v_sub,
    -- FIX: discount_total = listed price − what customer pays (always ≥ 0)
    discount_total = greatest(0, round(v_sub - v_grand, 2)),
    tax_included   = v_cgst_tot + v_sgst_tot + v_igst_tot,
    grand_total    = v_grand,
    taxable_total  = v_taxable_tot,
    cgst_total     = v_cgst_tot,
    sgst_total     = v_sgst_tot,
    igst_total     = v_igst_tot,
    needs_lab      = v_lab,
    status         = case
      when v_kind = 'quotation' then 'draft'
      when v_lab then 'lab_pending'
      else 'ready'
    end
  where id = v_id;

  if v_qid is not null then update sales set status = 'converted' where id = v_qid; end if;
  if v_kind = 'order' and v_pay > 0 then
    insert into payments (sale_id, amount, method, reference)
    values (v_id, v_pay,
      coalesce(p->'payment'->>'method','cash'),
      nullif(p->'payment'->>'reference',''));
  end if;

  return jsonb_build_object('id', v_id, 'code', v_code);
end $$;

-- ── Fix 2: cancel_order – keep the enhanced version from Build 6 ─────────────
create or replace function cancel_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; r record;
begin
  select * into s from sales
  where id = p_id and org_id = public.current_org() and kind = 'order' for update;
  if not found then raise exception 'Order not found'; end if;
  if s.status not in ('lab_pending','ready')
    then raise exception 'Cannot cancel an order that is in production or already delivered/cancelled'; end if;
  if exists (select 1 from lab_orders where sale_id = p_id and status not in ('to_buy','cancelled'))
    then raise exception 'Lenses were already bought for this order. Contact the owner to cancel.'; end if;
  if s.paid_total > 0
    then raise exception 'Refund all payments before cancelling (Finance → Credit Notes).'; end if;
  for r in select product_id, qty from sale_lines where sale_id = p_id and product_id is not null loop
    insert into stock_movements (org_id, branch_id, product_id, delta, reason, note)
    values (s.org_id, s.branch_id, r.product_id, r.qty, 'return', s.code || ' cancelled');
  end loop;
  update lab_orders set status = 'cancelled' where sale_id = p_id;
  update sales set status = 'cancelled' where id = p_id;
end $$;

-- ── Fix 3: deliver_order — guard for balance ────────────────────────────────
create or replace function deliver_order(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s sales%rowtype;
begin
  select * into s from sales
  where id = p_id and org_id = public.current_org() and kind = 'order' for update;
  if not found then raise exception 'Order not found'; end if;
  if s.status <> 'ready' then raise exception 'Only orders marked ready can be delivered'; end if;
  if s.paid_total < s.grand_total
    then raise exception 'Balance of ₹% is still due. Collect payment first.', (s.grand_total - s.paid_total); end if;
  update lab_orders set status = 'delivered' where sale_id = p_id and status = 'ready';
  update sales set status = 'delivered' where id = p_id;
end $$;

-- ── Fix 4: ensure gst_applied column exists (back-compat if Build 5 was skipped) ──
alter table sales add column if not exists gst_applied boolean not null default true;

-- ── Fix 5: ensure all new columns from Build 6 exist (safe to re-run) ───────
alter table sale_lines
  add column if not exists hsn text,
  add column if not exists price_mode text not null default 'inclusive',
  add column if not exists taxable_value numeric(12,2) not null default 0,
  add column if not exists cgst_pct numeric(5,2) not null default 0,
  add column if not exists cgst_amt numeric(12,2) not null default 0,
  add column if not exists sgst_pct numeric(5,2) not null default 0,
  add column if not exists sgst_amt numeric(12,2) not null default 0,
  add column if not exists igst_pct numeric(5,2) not null default 0,
  add column if not exists igst_amt numeric(12,2) not null default 0;

alter table sales
  add column if not exists supply_type text not null default 'intrastate',
  add column if not exists state_of_supply text not null default 'Tamil Nadu',
  add column if not exists recipient_gstin text,
  add column if not exists taxable_total numeric(12,2) not null default 0,
  add column if not exists cgst_total numeric(12,2) not null default 0,
  add column if not exists sgst_total numeric(12,2) not null default 0,
  add column if not exists igst_total numeric(12,2) not null default 0;

alter table products
  add column if not exists hsn text,
  add column if not exists price_mode text not null default 'inclusive';

-- ── Fix 6: back-fill taxable_value for existing sales lines (no tax snapshot) ──
update sale_lines
set taxable_value = case when tax_pct > 0 then round(line_total / (1 + tax_pct/100), 2) else line_total end
where taxable_value = 0 and line_total > 0;

-- >>> 0008_repairs_appointments_staff.sql
-- ── Repairs ──────────────────────────────────────────────────────────────────
create table repairs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  code text,
  customer_id uuid references customers(id),
  referred_by text,
  item_brand text, item_model text,
  item_type text check (item_type in ('Spectacle Frame','Sunglasses','Contact Lens Pack','Accessory','Other')),
  item_color text, frame_no text,
  problem text not null,
  technician_notes text,
  status text not null default 'pending'
    check (status in ('pending','in_progress','ready','delivered','cancelled')),
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  assigned_to text, due_date date,
  repair_charges numeric(10,2) not null default 0,
  parts_cost numeric(10,2) not null default 0,
  discount numeric(10,2) not null default 0,
  tax_pct numeric(4,1) not null default 0,
  total_amount numeric(10,2) not null default 0,
  paid boolean not null default false, paid_method text,
  sale_id uuid references sales(id),   -- if a repair becomes a paid job it links here
  created_at timestamptz default now(), updated_at timestamptz default now(),
  unique (org_id, code));
create index on repairs (org_id, status);
create index on repairs (org_id, customer_id);

create table repair_events (
  id bigserial primary key,
  org_id uuid not null default public.current_org() references organizations(id),
  repair_id uuid not null references repairs(id) on delete cascade,
  from_status text, to_status text not null,
  note text, by_user uuid default auth.uid(), at timestamptz default now());

create function repairs_before() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.code := public.next_code(new.org_id,'repair','REP-');
  else new.code := old.code; new.updated_at := now(); end if;
  new.total_amount := round((new.repair_charges + new.parts_cost - new.discount) * (1 + new.tax_pct/100), 2);
  return new;
end $$;
create trigger trg_repairs_before before insert or update on repairs for each row execute function repairs_before();
create trigger trg_repairs_audit after insert or update on repairs for each row execute function audit_row();

create function advance_repair(p_id uuid, p_to text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r repairs%rowtype;
begin
  if public.current_org() is null then raise exception 'Only approved staff can update repairs'; end if;
  select * into r from repairs where id = p_id and org_id = public.current_org() for update;
  if not found then raise exception 'Repair not found'; end if;
  if not ((r.status,p_to) in (('pending','in_progress'),('in_progress','ready'),('ready','delivered'),('pending','cancelled'),('in_progress','cancelled'),('ready','cancelled')))
    then raise exception 'Cannot move repair from % to %', r.status, p_to; end if;
  update repairs set status = p_to where id = p_id;
  insert into repair_events (org_id,repair_id,from_status,to_status,note) values (r.org_id,p_id,r.status,p_to,nullif(trim(coalesce(p_note,'')),''));
end $$;

-- ── Appointments ─────────────────────────────────────────────────────────────
create table appointments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid not null references branches(id),
  customer_id uuid not null references customers(id),
  appt_type text not null default 'Eye Test'
    check (appt_type in ('Eye Test','Contact Lens Fitting','Follow Up','Consultation','Other')),
  appt_date date not null, appt_time time not null,
  duration_mins int not null default 30,
  optometrist text, notes text,
  status text not null default 'scheduled'
    check (status in ('scheduled','confirmed','arrived','completed','cancelled','no_show')),
  created_at timestamptz default now(), updated_at timestamptz default now());
create index on appointments (org_id, appt_date, status);
create index on appointments (org_id, customer_id);

-- ── Staff profiles enrichment ─────────────────────────────────────────────────
alter table profiles add column if not exists branch_id uuid references branches(id);
alter table profiles add column if not exists phone text;
alter table profiles add column if not exists deactivated boolean not null default false;

-- RLS
do $$ declare t text; begin
  foreach t in array array['repairs','repair_events','appointments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for select using (org_id = public.current_org())', t||'_s', t);
    execute format('create policy %I on %I for insert with check (org_id = public.current_org())', t||'_i', t);
  end loop;
  foreach t in array array['repairs','appointments'] loop
    execute format('create policy %I on %I for update using (org_id = public.current_org()) with check (org_id = public.current_org())', t||'_u', t);
  end loop;
  create policy repairs_del on repairs for delete using (org_id = public.current_org() and status = 'pending');
end $$;
