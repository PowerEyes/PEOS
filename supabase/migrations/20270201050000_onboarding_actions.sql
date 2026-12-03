-- Onboarding actions that need an explicit organisation scope. The website has
-- a service-role session but no tenant JWT claim, so it cannot call the
-- current-org-based invite_staff()/catalogue UI paths directly.
-- No seed data is inserted; the catalogue import only runs when a user asks.

drop function if exists public.invite_org_staff(uuid, text, text, uuid, uuid);
create or replace function public.invite_org_staff(
  p_org_id uuid,
  p_email text,
  p_role text,
  p_branch_id uuid default null,
  p_invited_by uuid default null
)
returns table (id uuid, email text, role_key text, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(p_email));
  v_id uuid;
  v_expires timestamptz;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'A valid email is required';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org_id) then
    raise exception 'Organisation not found';
  end if;
  if coalesce(p_role, '') = '' or not (p_role = any (array[
    'admin','branch_manager','staff','optometrist','sales_executive',
    'cashier','inventory_manager','lab_technician','accountant','receptionist'
  ])) then
    raise exception 'Invalid staff role';
  end if;
  if p_branch_id is not null and not exists (
    select 1 from public.branches b where b.id = p_branch_id and b.org_id = p_org_id
  ) then
    raise exception 'Branch does not belong to this organisation';
  end if;

  -- One live invitation per email and organisation.
  update public.staff_invitations si
     set revoked_at = now()
   where si.org_id = p_org_id and lower(si.email) = v_email
     and si.accepted_at is null and si.revoked_at is null;

  insert into public.staff_invitations as si
    (org_id, email, role_key, branch_id, invited_by, expires_at)
  values
    (p_org_id, v_email, p_role, p_branch_id, p_invited_by, now() + interval '14 days')
  returning si.id, si.expires_at into v_id, v_expires;

  return query select v_id, v_email, p_role, v_expires;
end $$;

drop function if exists public.link_staff_portal_membership(uuid, text);
create or replace function public.link_staff_portal_membership(p_user uuid, p_email text)
returns table (linked_org_id uuid, linked_role text)
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_role text;
begin
  select si.org_id, si.role_key into v_org, v_role
    from public.staff_invitations si
   where lower(si.email) = lower(btrim(p_email))
     and (si.accepted_at is null or si.accepted_user_id = p_user)
     and si.revoked_at is null and si.expires_at > now()
   order by si.created_at desc
   limit 1;

  if v_org is null then
    raise exception 'No open staff invitation for this email';
  end if;

  insert into public.organization_members (org_id, user_id, role)
  values (v_org, p_user, coalesce(v_role, 'staff'))
  on conflict (org_id, user_id) do update set role = excluded.role, updated_at = now();

  return query select v_org, coalesce(v_role, 'staff');
end $$;

drop function if exists public.import_starter_catalogue(uuid);
create or replace function public.import_starter_catalogue(p_org_id uuid)
returns table (imported int, skipped boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_existing int;
  v_imported int := 0;
begin
  if not exists (select 1 from public.organizations o where o.id = p_org_id) then
    raise exception 'Organisation not found';
  end if;

  select count(*) into v_existing
    from public.products
   where org_id = p_org_id and sku like 'STARTER-%';

  if v_existing > 0 then
    return query select 0, true;
    return;
  end if;

  insert into public.products
    (org_id, kind, sku, model, gender, mrp, selling_price, tax_pct,
     power_eligible, status, visible_on_website, short_desc, hsn,
     price_mode, display_section, display_order)
  values
    (p_org_id, 'frame',         'STARTER-FRAME-01',   'Everyday Acetate Frame',       'unisex', 1499,  999,  5,  true,  'active', false, 'Starter catalogue · acetate frame',        '9004', 'inclusive', 'shelf', 1),
    (p_org_id, 'frame',         'STARTER-FRAME-02',   'Lightweight Metal Frame',      'unisex', 2199, 1499,  5,  true,  'active', false, 'Starter catalogue · metal frame',          '9004', 'inclusive', 'shelf', 2),
    (p_org_id, 'sunglass',      'STARTER-SUNGLASS-01','UV400 Wayfarer Sunglasses',     'unisex', 1899, 1299,  5,  false, 'active', false, 'Starter catalogue · UV400 sunglasses',     '9004', 'inclusive', 'shelf', 3),
    (p_org_id, 'contact_lens',  'STARTER-CL-01',      'Daily Disposable Lenses (30)', 'unisex', 1299,  999, 12,  false, 'active', false, 'Starter catalogue · daily lenses',         '9018', 'inclusive', 'shelf', 4),
    (p_org_id, 'contact_lens',  'STARTER-CL-02',      'Monthly Disposable Lenses (6)','unisex', 1799, 1499, 12,  false, 'active', false, 'Starter catalogue · monthly lenses',       '9018', 'inclusive', 'shelf', 5),
    (p_org_id, 'accessory',     'STARTER-ACC-01',     'Microfibre Cleaning Kit',      'unisex',  299,  199, 18,  false, 'active', false, 'Starter catalogue · cleaning kit',         '9604', 'inclusive', 'shelf', 6),
    (p_org_id, 'accessory',     'STARTER-ACC-02',     'Protective Hard Case',         'unisex',  499,  349, 18,  false, 'active', false, 'Starter catalogue · hard case',            '4202', 'inclusive', 'shelf', 7),
    (p_org_id, 'accessory',     'STARTER-ACC-03',     'Anti-Fog Lens Wipes',          'unisex',  199,  149, 18,  false, 'active', false, 'Starter catalogue · lens wipes',           '9604', 'inclusive', 'shelf', 8);

  get diagnostics v_imported = row_count;
  return query select v_imported, false;
end $$;

revoke all on function public.invite_org_staff(uuid, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_org_staff(uuid, text, text, uuid, uuid) to service_role;

revoke all on function public.link_staff_portal_membership(uuid, text) from public, anon, authenticated;
grant execute on function public.link_staff_portal_membership(uuid, text) to service_role;

revoke all on function public.import_starter_catalogue(uuid) from public, anon, authenticated;
grant execute on function public.import_starter_catalogue(uuid) to service_role;
