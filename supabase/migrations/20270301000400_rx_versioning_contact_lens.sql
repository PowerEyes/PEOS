-- 20270301000400_rx_versioning_contact_lens.sql
-- Clinical Rx gap closure: spectacle prescription versioning, normalized eyes,
-- contact lens prescriptions, configurable validation bounds, and clinical
-- validation case records. Additive only; no live application.
--
-- IMPORTANT: clinical_validation_cases rows are seeded as pending_clinician_signoff.
-- Do not fabricate optometrist/clinician approval.

begin;

-- ── Spectacle prescription versions (immutable snapshots) ─────────────────────
create table if not exists public.spectacle_prescription_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.customers(id) on delete restrict,
  original_prescription_id uuid not null references public.prescriptions(id) on delete restrict,
  version_no integer not null check (version_no > 0),
  source text not null default 'manual' check (source in ('manual', 'ocr', 'external', 'exam', 'migration')),
  status text not null default 'draft'
    check (status in ('draft', 'awaiting_verification', 'verified', 'rejected', 'superseded')),
  -- OD snapshot
  od_sph numeric(4,2),
  od_cyl numeric(4,2),
  od_axis integer check (od_axis between 0 and 180),
  od_add numeric(4,2),
  od_prism numeric(4,2),
  od_base text check (od_base in ('BU','BD','BI','BO')),
  od_va_dist text,
  od_va_near text,
  -- OS snapshot
  os_sph numeric(4,2),
  os_cyl numeric(4,2),
  os_axis integer check (os_axis between 0 and 180),
  os_add numeric(4,2),
  os_prism numeric(4,2),
  os_base text check (os_base in ('BU','BD','BI','BO')),
  os_va_dist text,
  os_va_near text,
  -- PD / fitting
  pd_far numeric(4,1),
  pd_near numeric(4,1),
  monocular_pd_far numeric(4,1),
  monocular_pd_near numeric(4,1),
  segment_height numeric(4,1),
  fitting_height numeric(4,1),
  -- Evidence / verification
  evidence_image_path text,
  evidence_meta jsonb not null default '{}'::jsonb,
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  verifier_credentials text,
  verification_reason text,
  rejection_reason text,
  supersedes_version_id uuid references public.spectacle_prescription_versions(id),
  rx_date date,
  valid_till date,
  examined_by text,
  remarks text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, original_prescription_id, version_no)
);

create index if not exists idx_spv_org_patient_created
  on public.spectacle_prescription_versions (org_id, patient_id, created_at desc);
create index if not exists idx_spv_original
  on public.spectacle_prescription_versions (original_prescription_id, version_no desc);
create index if not exists idx_spv_status
  on public.spectacle_prescription_versions (org_id, status, created_at desc);

comment on table public.spectacle_prescription_versions is
  'Immutable spectacle Rx snapshots. Verified versions are never edited/deleted in place.';

-- Keep updated_at for non-verified drafts only; verified guard below blocks updates.
create or replace function public.spv_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_spv_touch_updated_at on public.spectacle_prescription_versions;
create trigger trg_spv_touch_updated_at
  before update on public.spectacle_prescription_versions
  for each row execute function public.spv_touch_updated_at();

-- ── Normalized spectacle Rx eyes ─────────────────────────────────────────────
create table if not exists public.spectacle_rx_eyes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  version_id uuid not null references public.spectacle_prescription_versions(id) on delete cascade,
  eye text not null check (eye in ('OD', 'OS')),
  sph numeric(4,2),
  cyl numeric(4,2),
  axis integer check (axis between 0 and 180),
  add numeric(4,2),
  prism_amount numeric(4,2),
  prism_base text check (prism_base in ('BU','BD','BI','BO')),
  prism_unit text default 'prism_diopter' check (prism_unit in ('prism_diopter')),
  prism_component text check (prism_component in ('horizontal', 'vertical', 'compound', 'unspecified')),
  va_dist text,
  va_near text,
  notes text,
  created_at timestamptz not null default now(),
  unique (version_id, eye)
);

create index if not exists idx_sre_version on public.spectacle_rx_eyes (version_id);
create index if not exists idx_sre_org on public.spectacle_rx_eyes (org_id, version_id);

comment on table public.spectacle_rx_eyes is
  'Normalized per-eye spectacle Rx values for a version snapshot.';

-- ── Contact lens prescriptions ───────────────────────────────────────────────
create table if not exists public.contact_lens_prescriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  patient_id uuid not null references public.customers(id) on delete restrict,
  branch_id uuid references public.branches(id),
  original_prescription_id uuid references public.prescriptions(id) on delete set null,
  rx_code text,
  source text not null default 'manual' check (source in ('manual', 'ocr', 'external', 'exam')),
  status text not null default 'draft'
    check (status in ('draft', 'awaiting_verification', 'verified', 'rejected', 'superseded')),
  practitioner text,
  examined_by text,
  rx_date date not null default current_date,
  valid_till date,
  review_date date,
  fit_status text check (fit_status in ('trial', 'fit_confirmed', 'review_required', 'not_fit', 'unknown')),
  modality text,
  remarks text,
  evidence_image_path text,
  evidence_meta jsonb not null default '{}'::jsonb,
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  verifier_credentials text,
  verification_reason text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, rx_code)
);

create index if not exists idx_clp_org_patient on public.contact_lens_prescriptions (org_id, patient_id, rx_date desc);
create index if not exists idx_clp_status on public.contact_lens_prescriptions (org_id, status, rx_date desc);

create table if not exists public.contact_lens_rx_eyes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  contact_lens_prescription_id uuid not null references public.contact_lens_prescriptions(id) on delete cascade,
  eye text not null check (eye in ('OD', 'OS')),
  sph numeric(4,2),
  cyl numeric(4,2),
  axis integer check (axis between 0 and 180),
  brand text,
  design text,
  material text,
  bc numeric(4,2),
  dia numeric(4,2),
  modality text,
  fit_status text check (fit_status in ('trial', 'fit_confirmed', 'review_required', 'not_fit', 'unknown')),
  valid_till date,
  review_date date,
  practitioner text,
  notes text,
  created_at timestamptz not null default now(),
  unique (contact_lens_prescription_id, eye)
);

create index if not exists idx_clre_org on public.contact_lens_rx_eyes (org_id, contact_lens_prescription_id);

-- ── Rx validation config (clinician-approved configurable bounds) ─────────────
create table if not exists public.rx_validation_config (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  sph_min numeric(5,2) not null default -20.00,
  sph_max numeric(5,2) not null default 20.00,
  sph_step numeric(4,2) not null default 0.25 check (sph_step > 0),
  cyl_min numeric(5,2) not null default -8.00,
  cyl_max numeric(5,2) not null default 8.00,
  cyl_step numeric(4,2) not null default 0.25 check (cyl_step > 0),
  add_min numeric(5,2) not null default 0.25,
  add_max numeric(5,2) not null default 4.00,
  add_step numeric(4,2) not null default 0.25 check (add_step > 0),
  axis_min integer not null default 0 check (axis_min >= 0),
  axis_max integer not null default 180 check (axis_max <= 180),
  add_age_warning_age integer not null default 37 check (add_age_warning_age between 0 and 120),
  expiry_warn_days integer not null default 30 check (expiry_warn_days >= 0),
  expiry_expired_days integer not null default 365 check (expiry_expired_days >= 0),
  clinician_approved_by uuid references public.profiles(id),
  clinician_approved_at timestamptz,
  approval_status text not null default 'draft' check (approval_status in ('draft', 'pending_clinician_signoff', 'clinician_approved')),
  effective_from timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sph_min <= sph_max),
  check (cyl_min <= cyl_max),
  check (add_min <= add_max),
  check (axis_min <= axis_max)
);

create index if not exists idx_rx_validation_config_org_effective
  on public.rx_validation_config (org_id, effective_from desc);
create index if not exists idx_rx_validation_config_org_latest
  on public.rx_validation_config (org_id, created_at desc);

comment on table public.rx_validation_config is
  'Clinician-configurable Rx bounds. Defaults are seed values; clinical approval is tracked separately and must not be fabricated.';

-- ── Clinical validation cases (sign-off required) ────────────────────────────
create table if not exists public.clinical_validation_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references public.organizations(id) on delete cascade,
  case_key text not null check (case_key in ('high_power', 'astigmatic', 'progressive', 'prism', 'pediatric', 'contact_lens')),
  title text not null,
  description text not null,
  status text not null default 'pending_clinician_signoff'
    check (status in ('pending_clinician_signoff', 'clinician_signed_off', 'waived_with_reason')),
  clinician_signed_off_by uuid references public.profiles(id),
  clinician_signed_off_at timestamptz,
  signoff_notes text,
  evidence_refs jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, case_key)
);

create index if not exists idx_clinical_validation_cases_org_status
  on public.clinical_validation_cases (org_id, status);

comment on table public.clinical_validation_cases is
  'CLN-030 validation pack. Seeded as pending_clinician_signoff; no fabricated sign-off.';

-- Seed default validation cases for every org (idempotent).
insert into public.clinical_validation_cases (org_id, case_key, title, description, status)
select o.id, c.case_key, c.title, c.description, 'pending_clinician_signoff'
from public.organizations o
cross join (values
  ('high_power', 'High power', 'Validate high plus/minus powers, warnings, and dispensing review.'),
  ('astigmatic', 'Astigmatic', 'Validate cylinder/axis handling, transposition display, and axis warnings.'),
  ('progressive', 'Progressive', 'Validate ADD, fitting heights, corridor/compatibility checks, and review warnings.'),
  ('prism', 'Prism', 'Validate prism amount/base/unit/component capture and manual review routing.'),
  ('pediatric', 'Pediatric', 'Validate pediatric dispensing/review constraints and age-appropriate warnings.'),
  ('contact_lens', 'Contact lens', 'Validate CL-specific parameters, fitting validity, and reorder restrictions.')
) as c(case_key, title, description)
on conflict (org_id, case_key) do nothing;

-- Seed a default rx_validation_config row per org if none exists (idempotent).
insert into public.rx_validation_config (org_id, approval_status, effective_from)
select o.id, 'pending_clinician_signoff', now()
from public.organizations o
where not exists (
  select 1 from public.rx_validation_config c where c.org_id = o.id
);

-- ── Sales: allow order snapshots to reference a spectacle version ───────────
alter table public.sales
  add column if not exists prescription_version_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sales_prescription_version_id_fkey'
      and conrelid = 'public.sales'::regclass
  ) then
    alter table public.sales
      add constraint sales_prescription_version_id_fkey
      foreign key (prescription_version_id)
      references public.spectacle_prescription_versions(id)
      on delete set null;
  end if;
end $$;

create index if not exists idx_sales_prescription_version_id
  on public.sales (prescription_version_id);

comment on column public.sales.prescription_version_id is
  'Optional reference to immutable spectacle prescription version used for the order snapshot.';

-- ── Immutability / verification guards ───────────────────────────────────────
create or replace function public.spv_guard_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_role text;
  v_uid uuid := auth.uid();
begin
  if tg_op <> 'DELETE' then
    if not exists (
      select 1 from public.customers c
       where c.id = new.patient_id and c.org_id = new.org_id
    ) then
      raise exception 'Patient does not belong to this organisation' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.prescriptions r
       where r.id = new.original_prescription_id and r.org_id = new.org_id
    ) then
      raise exception 'Source prescription does not belong to this organisation' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' then
    -- A version must be created with its eyes, then verified in a separate
    -- update. This prevents a direct insert from claiming verified status.
    if new.status = 'verified' then
      raise exception 'Create the version first, add its eyes, then verify it'
        using errcode = '42501';
    end if;
    new.verified_by := null;
    new.verified_at := null;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'verified' then
      raise exception 'Verified spectacle prescription versions are immutable and cannot be deleted'
        using errcode = '42501';
    end if;
    return old;
  end if;

  -- UPDATE
  if old.status = 'verified' then
    raise exception 'Verified spectacle prescription versions are immutable and cannot be updated'
      using errcode = '42501';
  end if;

  -- Require clinician role for verify transition.
  if new.status = 'verified' and old.status is distinct from 'verified' then
    select p.role_key into v_role
      from public.profiles p
     where p.id = v_uid
       and p.org_id = new.org_id
       and coalesce(p.is_approved, false) = true
       and coalesce(p.deactivated, false) = false;

    if coalesce(v_role, '') not in ('owner', 'admin', 'optometrist') then
      raise exception 'Only an approved owner/admin/optometrist can verify a spectacle prescription version'
        using errcode = '42501';
    end if;

    -- The verifier is the authenticated clinician, never a caller-supplied id.
    new.verified_by := v_uid;
    if new.verified_at is null then new.verified_at := now(); end if;
    if coalesce(btrim(new.verifier_credentials), '') = '' then
      raise exception 'Verifier credentials are required when verifying a spectacle prescription version';
    end if;
  end if;

  -- Non-verified rows cannot claim verification metadata.
  if new.status <> 'verified' then
    if new.status not in ('rejected', 'superseded') then
      new.verified_at := null;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_spv_guard_immutable on public.spectacle_prescription_versions;
create trigger trg_spv_guard_immutable
  before insert or update or delete on public.spectacle_prescription_versions
  for each row execute function public.spv_guard_immutable();

-- Normalized eyes follow parent version immutability.
create or replace function public.sre_guard_parent_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
  v_parent_org uuid;
  v_version_id uuid;
begin
  v_version_id := coalesce(new.version_id, old.version_id);
  select status, org_id into v_status, v_parent_org
    from public.spectacle_prescription_versions where id = v_version_id;
  if not found then
    if tg_op = 'DELETE' then return old; end if;
    raise exception 'Spectacle prescription version not found';
  end if;
  if tg_op <> 'DELETE' and new.org_id is distinct from v_parent_org then
    raise exception 'Eye data must belong to the same organisation as its prescription version'
      using errcode = '42501';
  end if;
  if v_status = 'verified' then
    raise exception 'Eyes for a verified spectacle prescription version are immutable'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists trg_sre_guard_parent_immutable on public.spectacle_rx_eyes;
create trigger trg_sre_guard_parent_immutable
  before insert or update or delete on public.spectacle_rx_eyes
  for each row execute function public.sre_guard_parent_immutable();

-- Contact lens verification guard (clinician role) and basic immutability after verification.
create or replace function public.clp_guard_verify()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_role text;
  v_uid uuid := auth.uid();
begin
  if tg_op <> 'DELETE' then
    if not exists (
      select 1 from public.customers c
       where c.id = new.patient_id and c.org_id = new.org_id
    ) then
      raise exception 'Patient does not belong to this organisation' using errcode = '42501';
    end if;
    if new.original_prescription_id is not null and not exists (
      select 1 from public.prescriptions r
       where r.id = new.original_prescription_id and r.org_id = new.org_id
    ) then
      raise exception 'Source prescription does not belong to this organisation' using errcode = '42501';
    end if;
    if new.branch_id is not null and not exists (
      select 1 from public.branches b
       where b.id = new.branch_id and b.org_id = new.org_id
    ) then
      raise exception 'Branch does not belong to this organisation' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'verified' then
      raise exception 'Create the contact lens prescription first, add its eyes, then verify it'
        using errcode = '42501';
    end if;
    new.verified_by := null;
    new.verified_at := null;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'verified' then
      raise exception 'Verified contact lens prescriptions are immutable and cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;

  if old.status = 'verified' then
    raise exception 'Verified contact lens prescriptions are immutable and cannot be updated' using errcode = '42501';
  end if;

  if new.status = 'verified' and old.status is distinct from 'verified' then
    select p.role_key into v_role
      from public.profiles p
     where p.id = v_uid
       and p.org_id = new.org_id
       and coalesce(p.is_approved, false) = true
       and coalesce(p.deactivated, false) = false;
    if coalesce(v_role, '') not in ('owner', 'admin', 'optometrist') then
      raise exception 'Only an approved owner/admin/optometrist can verify a contact lens prescription' using errcode = '42501';
    end if;
    new.verified_by := v_uid;
    if new.verified_at is null then new.verified_at := now(); end if;
    if coalesce(btrim(new.verifier_credentials), '') = '' then
      raise exception 'Verifier credentials are required when verifying a contact lens prescription';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_clp_guard_verify on public.contact_lens_prescriptions;
create trigger trg_clp_guard_verify
  before insert or update or delete on public.contact_lens_prescriptions
  for each row execute function public.clp_guard_verify();

create or replace function public.clre_guard_parent_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
declare v_status text; v_parent_org uuid; v_id uuid;
begin
  v_id := coalesce(new.contact_lens_prescription_id, old.contact_lens_prescription_id);
  select status, org_id into v_status, v_parent_org
    from public.contact_lens_prescriptions where id = v_id;
  if not found then
    if tg_op = 'DELETE' then return old; end if;
    raise exception 'Contact lens prescription not found';
  end if;
  if tg_op <> 'DELETE' and new.org_id is distinct from v_parent_org then
    raise exception 'Eye data must belong to the same organisation as its contact lens prescription'
      using errcode = '42501';
  end if;
  if v_status = 'verified' then
    raise exception 'Eyes for a verified contact lens prescription are immutable' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists trg_clre_guard_parent_immutable on public.contact_lens_rx_eyes;
create trigger trg_clre_guard_parent_immutable
  before insert or update or delete on public.contact_lens_rx_eyes
  for each row execute function public.clre_guard_parent_immutable();

-- Validation config is pending unless an explicitly privileged clinician
-- workflow records approval. Direct browser writes cannot fabricate it, and a
-- later bound change automatically invalidates any prior approval.
create or replace function public.rx_validation_config_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.approval_status := 'pending_clinician_signoff';
    new.clinician_approved_by := null;
    new.clinician_approved_at := null;
    new.updated_at := now();
    return new;
  end if;

  if new.approval_status = 'clinician_approved'
     and old.approval_status is distinct from 'clinician_approved'
     and current_user in ('anon', 'authenticated') then
    raise exception 'Clinical approval requires a separate clinician sign-off workflow; direct approval is not allowed'
      using errcode = '42501';
  end if;

  if new.approval_status = 'clinician_approved'
     and (to_jsonb(new) - ARRAY['approval_status','clinician_approved_by','clinician_approved_at','updated_at'])
         <> (to_jsonb(old) - ARRAY['approval_status','clinician_approved_by','clinician_approved_at','updated_at']) then
    new.approval_status := 'pending_clinician_signoff';
    new.clinician_approved_by := null;
    new.clinician_approved_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_rx_validation_config_guard on public.rx_validation_config;
create trigger trg_rx_validation_config_guard
  before insert or update on public.rx_validation_config
  for each row execute function public.rx_validation_config_guard();

-- Prevent fabricated clinical sign-off via direct table writes.
create or replace function public.clinical_validation_cases_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'pending_clinician_signoff' then
      new.status := 'pending_clinician_signoff';
      new.clinician_signed_off_by := null;
      new.clinician_signed_off_at := null;
      new.signoff_notes := coalesce(new.signoff_notes, '') || case when coalesce(new.signoff_notes,'')='' then '' else E'\n' end
        || '[system] Sign-off cannot be fabricated by direct insert; status reset to pending_clinician_signoff.';
    end if;
  elsif tg_op = 'UPDATE' then
    -- Allow metadata updates, but do not allow direct sign-off fabrication.
    if new.status in ('clinician_signed_off', 'waived_with_reason')
       and old.status is distinct from new.status
       and current_user in ('anon', 'authenticated') then
      raise exception 'Clinical validation sign-off requires an authorized clinician workflow; direct sign-off is not allowed'
        using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_clinical_validation_cases_guard on public.clinical_validation_cases;
create trigger trg_clinical_validation_cases_guard
  before insert or update on public.clinical_validation_cases
  for each row execute function public.clinical_validation_cases_guard();

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.spectacle_prescription_versions enable row level security;
alter table public.spectacle_rx_eyes enable row level security;
alter table public.contact_lens_prescriptions enable row level security;
alter table public.contact_lens_rx_eyes enable row level security;
alter table public.rx_validation_config enable row level security;
alter table public.clinical_validation_cases enable row level security;

-- Spectacle versions: org read; clinical staff manage; updates/deletes still blocked by trigger when verified.
drop policy if exists spv_select on public.spectacle_prescription_versions;
create policy spv_select on public.spectacle_prescription_versions
  for select using (org_id = public.current_org());

drop policy if exists spv_insert on public.spectacle_prescription_versions;
create policy spv_insert on public.spectacle_prescription_versions
  for insert with check (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  );

drop policy if exists spv_update on public.spectacle_prescription_versions;
create policy spv_update on public.spectacle_prescription_versions
  for update using (org_id = public.current_org())
  with check (org_id = public.current_org());

drop policy if exists spv_delete on public.spectacle_prescription_versions;
create policy spv_delete on public.spectacle_prescription_versions
  for delete using (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin','optometrist')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  );

-- Normalized eyes inherit org access via version; keep direct org checks.
drop policy if exists sre_select on public.spectacle_rx_eyes;
create policy sre_select on public.spectacle_rx_eyes
  for select using (org_id = public.current_org());
drop policy if exists sre_insert on public.spectacle_rx_eyes;
create policy sre_insert on public.spectacle_rx_eyes
  for insert with check (org_id = public.current_org());
drop policy if exists sre_update on public.spectacle_rx_eyes;
create policy sre_update on public.spectacle_rx_eyes
  for update using (org_id = public.current_org()) with check (org_id = public.current_org());
drop policy if exists sre_delete on public.spectacle_rx_eyes;
create policy sre_delete on public.spectacle_rx_eyes
  for delete using (org_id = public.current_org());

-- Contact lens
drop policy if exists clp_select on public.contact_lens_prescriptions;
create policy clp_select on public.contact_lens_prescriptions
  for select using (org_id = public.current_org());
drop policy if exists clp_insert on public.contact_lens_prescriptions;
create policy clp_insert on public.contact_lens_prescriptions
  for insert with check (org_id = public.current_org());
drop policy if exists clp_update on public.contact_lens_prescriptions;
create policy clp_update on public.contact_lens_prescriptions
  for update using (org_id = public.current_org()) with check (org_id = public.current_org());
drop policy if exists clp_delete on public.contact_lens_prescriptions;
create policy clp_delete on public.contact_lens_prescriptions
  for delete using (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin','optometrist')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  );

drop policy if exists clre_select on public.contact_lens_rx_eyes;
create policy clre_select on public.contact_lens_rx_eyes for select using (org_id = public.current_org());
drop policy if exists clre_insert on public.contact_lens_rx_eyes;
create policy clre_insert on public.contact_lens_rx_eyes for insert with check (org_id = public.current_org());
drop policy if exists clre_update on public.contact_lens_rx_eyes;
create policy clre_update on public.contact_lens_rx_eyes for update using (org_id = public.current_org()) with check (org_id = public.current_org());
drop policy if exists clre_delete on public.contact_lens_rx_eyes;
create policy clre_delete on public.contact_lens_rx_eyes for delete using (org_id = public.current_org());

-- Validation config: readable by org; writable by owner/admin.
drop policy if exists rxvc_select on public.rx_validation_config;
create policy rxvc_select on public.rx_validation_config
  for select using (org_id = public.current_org());
drop policy if exists rxvc_insert on public.rx_validation_config;
create policy rxvc_insert on public.rx_validation_config
  for insert with check (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  );
drop policy if exists rxvc_update on public.rx_validation_config;
create policy rxvc_update on public.rx_validation_config
  for update using (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  ) with check (org_id = public.current_org());
drop policy if exists rxvc_delete on public.rx_validation_config;
create policy rxvc_delete on public.rx_validation_config
  for delete using (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  );

-- Clinical validation cases: readable by org; owner/admin can manage metadata but cannot fabricate sign-off due to trigger.
drop policy if exists cvc_select on public.clinical_validation_cases;
create policy cvc_select on public.clinical_validation_cases
  for select using (org_id = public.current_org());
drop policy if exists cvc_insert on public.clinical_validation_cases;
create policy cvc_insert on public.clinical_validation_cases
  for insert with check (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin','optometrist')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  );
drop policy if exists cvc_update on public.clinical_validation_cases;
create policy cvc_update on public.clinical_validation_cases
  for update using (
    org_id = public.current_org()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.org_id = public.current_org()
        and p.role_key in ('owner','admin','optometrist')
        and coalesce(p.is_approved,false)=true and coalesce(p.deactivated,false)=false
    )
  ) with check (org_id = public.current_org());

-- Private evidence access: evidence lives in private 'prescriptions' bucket.
-- Add storage policies for versioned evidence paths under <org_id>/rx-versions/*
-- Existing bucket policies already scope to org folder; these are additive/idempotent.
insert into storage.buckets (id, name, public)
values ('prescriptions', 'prescriptions', false)
on conflict do nothing;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'rx_versions_files_read'
  ) then
    create policy rx_versions_files_read on storage.objects
      for select using (
        bucket_id = 'prescriptions'
        and (storage.foldername(name))[1] = public.current_org()::text
      );
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'rx_versions_files_write'
  ) then
    create policy rx_versions_files_write on storage.objects
      for insert with check (
        bucket_id = 'prescriptions'
        and (storage.foldername(name))[1] = public.current_org()::text
      );
  end if;
end $$;

-- Explicit client privileges: RLS still decides every row. Service role keeps
-- full access for controlled clinical/import workflows.
revoke all on public.spectacle_prescription_versions, public.spectacle_rx_eyes,
  public.contact_lens_prescriptions, public.contact_lens_rx_eyes,
  public.rx_validation_config, public.clinical_validation_cases
  from anon, authenticated;
grant select, insert, update, delete on public.spectacle_prescription_versions,
  public.spectacle_rx_eyes, public.contact_lens_prescriptions,
  public.contact_lens_rx_eyes, public.rx_validation_config,
  public.clinical_validation_cases
  to authenticated;
grant all on public.spectacle_prescription_versions, public.spectacle_rx_eyes,
  public.contact_lens_prescriptions, public.contact_lens_rx_eyes,
  public.rx_validation_config, public.clinical_validation_cases
  to service_role;

commit;
