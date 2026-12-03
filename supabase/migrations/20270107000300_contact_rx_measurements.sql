-- P0 clinical: contact-lens prescriptions (separate from spectacle Rx) and optical measurements.
create table if not exists public.contact_lens_rx (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  customer_id uuid not null references customers(id),
  issue_date date not null default current_date, review_due date, valid_till date,
  brand text, material text, modality text check (modality in ('daily','biweekly','monthly','yearly','other')),
  od_sph numeric(4,2), od_cyl numeric(4,2), od_axis int check (od_axis between 1 and 180), od_add text, od_bc numeric(3,1) check (od_bc between 7 and 10), od_dia numeric(3,1) check (od_dia between 11 and 17),
  os_sph numeric(4,2), os_cyl numeric(4,2), os_axis int check (os_axis between 1 and 180), os_add text, os_bc numeric(3,1) check (os_bc between 7 and 10), os_dia numeric(3,1) check (os_dia between 11 and 17),
  fit_assessed boolean not null default false, fit_notes text,
  review_status text not null default 'pending' check (review_status in ('pending','approved','rejected')),
  approved_by uuid, approved_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (od_cyl is null or od_cyl = 0 or od_axis is not null),
  check (os_cyl is null or os_cyl = 0 or os_axis is not null)
);
create index if not exists contact_rx_customer_idx on public.contact_lens_rx (org_id, customer_id);

create or replace function public.guard_contact_rx() returns trigger language plpgsql set search_path = public as $$
declare v_trusted boolean := current_user not in ('anon','authenticated','public');
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if not v_trusted and (new.review_status <> 'pending' or new.approved_by is not null) then raise exception 'Use set_contact_rx_review() to approve' using errcode = '42501'; end if;
    return new;
  end if;
  if (old.od_sph,old.od_cyl,old.od_axis,old.od_add,old.od_bc,old.od_dia,old.os_sph,old.os_cyl,old.os_axis,old.os_add,old.os_bc,old.os_dia,old.brand,old.material,old.modality)
     is distinct from (new.od_sph,new.od_cyl,new.od_axis,new.od_add,new.od_bc,new.od_dia,new.os_sph,new.os_cyl,new.os_axis,new.os_add,new.os_bc,new.os_dia,new.brand,new.material,new.modality) then
    if old.review_status = 'approved' and not v_trusted then raise exception 'An approved contact-lens Rx is immutable — create a new version' using errcode = '42501'; end if;
    new.review_status := 'pending'; new.approved_by := null; new.approved_at := null;
  elsif not v_trusted and (new.review_status is distinct from old.review_status or new.approved_by is distinct from old.approved_by) then
    raise exception 'Use set_contact_rx_review() to change approval' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_contact_rx on public.contact_lens_rx;
create trigger trg_guard_contact_rx before insert or update on public.contact_lens_rx for each row execute function public.guard_contact_rx();

create or replace function public.set_contact_rx_review(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text; r contact_lens_rx%rowtype;
begin
  if p_status not in ('approved','rejected') then raise exception 'Invalid status'; end if;
  select * into r from contact_lens_rx where id = p_id and org_id = public.current_org();
  if not found then raise exception 'Prescription not available'; end if;
  select role_key into v_role from profiles where id = auth.uid() and org_id = r.org_id and is_approved and coalesce(deactivated,false) = false;
  if coalesce(v_role,'') not in ('owner','admin','optometrist') then raise exception 'Only an optometrist, admin or owner can review' using errcode = '42501'; end if;
  if p_status = 'approved' and not r.fit_assessed then raise exception 'Record the fit assessment before approving'; end if;
  update contact_lens_rx set review_status = p_status, approved_by = case when p_status = 'approved' then auth.uid() end,
    approved_at = case when p_status = 'approved' then now() end where id = p_id;
end $$;
revoke execute on function public.set_contact_rx_review(uuid,text) from public, anon;
grant execute on function public.set_contact_rx_review(uuid,text) to authenticated;

create table if not exists public.optical_measurements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  customer_id uuid not null references customers(id),
  sale_id uuid references sales(id),
  measured_at timestamptz not null default now(), measured_by uuid default auth.uid(),
  pd_far_total numeric(4,1), pd_far_od numeric(4,1), pd_far_os numeric(4,1), pd_near numeric(4,1),
  seg_height_od numeric(4,1), seg_height_os numeric(4,1), fit_height_od numeric(4,1), fit_height_os numeric(4,1),
  vertex_distance numeric(4,1), pantoscopic_tilt numeric(4,1), wrap_angle numeric(4,1),
  frame_a numeric(4,1), frame_b numeric(4,1), frame_dbl numeric(4,1), notes text,
  locked boolean not null default false,
  created_at timestamptz not null default now(),
  check (pd_far_total is null or pd_far_od is null or pd_far_os is null or abs(pd_far_total - (pd_far_od + pd_far_os)) <= 1.0),
  check (coalesce(pd_far_total,60) between 40 and 90), check (coalesce(pd_near,60) between 35 and 85)
);
create index if not exists optical_meas_customer_idx on public.optical_measurements (org_id, customer_id, measured_at desc);
-- measurements already attached to a dispatched job cannot be silently changed
create or replace function public.guard_measurement() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.locked or old.sale_id is not null then raise exception 'Measurements linked to an order cannot be deleted' using errcode = '42501'; end if;
    return old;
  end if;
  if old.locked then raise exception 'Measurements sent to the lab are locked — record a new measurement' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists trg_guard_measurement on public.optical_measurements;
create trigger trg_guard_measurement before update or delete on public.optical_measurements for each row execute function public.guard_measurement();

do $$ declare t text; begin
  foreach t in array array['contact_lens_rx','optical_measurements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_sel', t);
    execute format('drop policy if exists %I on public.%I', t||'_ins', t);
    execute format('drop policy if exists %I on public.%I', t||'_upd', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = public.current_org() and (branch_id is null or public.can_access_branch(branch_id)))', t||'_sel', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (org_id = public.current_org() and (branch_id is null or public.can_access_branch(branch_id)))', t||'_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (org_id = public.current_org() and (branch_id is null or public.can_access_branch(branch_id))) with check (org_id = public.current_org() and (branch_id is null or public.can_access_branch(branch_id)))', t||'_upd', t);
  end loop;
end $$;
