-- Payment method vaulting and recurring renewal support.
--
-- The browser never reads provider tokens or customer ids directly. All vault
-- access goes through service-role-only RPCs. This migration seeds no tenant
-- rows: it only creates schema and functions.

-- ERP settings expects this table; the live database did not have it because
-- the old platform migration predated the current schema baseline.
create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  method text not null check (method in ('cash', 'card', 'upi', 'bank_transfer', 'cheque', 'wallet')),
  is_enabled boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, method)
);

alter table public.payment_methods enable row level security;
drop policy if exists payment_methods_member on public.payment_methods;
create policy payment_methods_member on public.payment_methods
  for all to authenticated
  using (
    exists (
      select 1 from public.organization_members om
      where om.org_id = public.payment_methods.org_id
        and om.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.organization_members om
      where om.org_id = public.payment_methods.org_id
        and om.user_id = auth.uid()
    )
  );

revoke all on public.payment_methods from anon, authenticated;
grant select, insert, update, delete on public.payment_methods to authenticated;
grant all on public.payment_methods to service_role;

-- Razorpay customer id is kept on the organisation so it exists before the
-- first subscription row. It is an identifier, not a secret.
alter table public.organizations add column if not exists razorpay_customer_id text;
create unique index if not exists organizations_razorpay_customer_id_key
  on public.organizations(razorpay_customer_id)
  where razorpay_customer_id is not null;

-- Vaulted tokens/mandates. Only IDs and display metadata are stored: no PAN,
-- CVV, UPI PIN or other cardholder data ever reaches the database.
create table if not exists public.vaulted_payment_methods (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null default 'razorpay' check (provider = 'razorpay'),
  provider_customer_id text not null,
  provider_token_id text not null,
  provider_mandate_id text,
  method text not null check (method in ('card', 'upi', 'bank_transfer', 'wallet', 'emi', 'other')),
  brand text,
  last4 text check (last4 is null or last4 ~ '^[0-9]{4}$'),
  expiry_month smallint check (expiry_month is null or (expiry_month between 1 and 12)),
  expiry_year smallint check (expiry_year is null or (expiry_year between 2000 and 2100)),
  is_recurring boolean not null default false,
  is_default boolean not null default false,
  status text not null default 'active' check (status in ('active', 'inactive', 'expired')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_token_id)
);

create unique index if not exists vaulted_payment_methods_one_default
  on public.vaulted_payment_methods(org_id)
  where is_default and status = 'active';

create index if not exists vaulted_payment_methods_org_idx
  on public.vaulted_payment_methods(org_id, status, created_at desc);

alter table public.vaulted_payment_methods enable row level security;
revoke all on public.vaulted_payment_methods from anon, authenticated;
grant all on public.vaulted_payment_methods to service_role;

create or replace function public.billing_set_provider_customer(
  p_org_id uuid,
  p_customer_id text
)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_org_id is null or p_customer_id is null or length(trim(p_customer_id)) = 0 then
    return false;
  end if;
  update public.organizations
     set razorpay_customer_id = trim(p_customer_id)
   where id = p_org_id;
  return found;
end $$;

create or replace function public.billing_vault_payment_method(
  p_org_id uuid,
  p_customer_id text,
  p_token_id text,
  p_mandate_id text,
  p_method text,
  p_brand text,
  p_last4 text,
  p_expiry_month integer,
  p_expiry_year integer,
  p_is_recurring boolean,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_method text;
  v_last4 text;
  v_is_default boolean;
  v_row public.vaulted_payment_methods%rowtype;
begin
  if p_org_id is null or p_customer_id is null or p_token_id is null then
    raise exception 'Organisation, customer and token are required';
  end if;

  v_method := case
    when p_method in ('card','upi','bank_transfer','wallet','emi','other') then p_method
    else 'other'
  end;
  v_last4 := case
    when p_last4 ~ '^[0-9]{4}$' then p_last4
    when p_last4 ~ '[0-9]{4}$' then right(p_last4, 4)
    else null
  end;
  v_is_default := not exists (
    select 1 from public.vaulted_payment_methods
     where org_id = p_org_id and status = 'active' and is_default
  );

  insert into public.vaulted_payment_methods as vpm
    (org_id, provider, provider_customer_id, provider_token_id, provider_mandate_id,
     method, brand, last4, expiry_month, expiry_year, is_recurring,
     is_default, status, expires_at, updated_at)
  values
    (p_org_id, 'razorpay', trim(p_customer_id), trim(p_token_id),
     nullif(trim(coalesce(p_mandate_id, '')), ''),
     v_method, nullif(trim(coalesce(p_brand, '')), ''), v_last4,
     p_expiry_month, p_expiry_year, coalesce(p_is_recurring, false),
     v_is_default, 'active', p_expires_at, now())
  on conflict (provider, provider_token_id) do update
     set provider_customer_id = excluded.provider_customer_id,
         provider_mandate_id = coalesce(excluded.provider_mandate_id, vpm.provider_mandate_id),
         method = excluded.method,
         brand = coalesce(excluded.brand, vpm.brand),
         last4 = coalesce(excluded.last4, vpm.last4),
         expiry_month = coalesce(excluded.expiry_month, vpm.expiry_month),
         expiry_year = coalesce(excluded.expiry_year, vpm.expiry_year),
         is_recurring = coalesce(excluded.is_recurring, vpm.is_recurring),
         is_default = case when vpm.is_default then true else v_is_default end,
         status = 'active',
         expires_at = coalesce(excluded.expires_at, vpm.expires_at),
         updated_at = now()
  returning * into v_row;

  -- Keep the organisation customer id in sync with the first vaulted token.
  perform public.billing_set_provider_customer(p_org_id, p_customer_id);

  return jsonb_build_object(
    'id', v_row.id,
    'method', v_row.method,
    'brand', v_row.brand,
    'last4', v_row.last4,
    'is_default', v_row.is_default,
    'is_recurring', v_row.is_recurring
  );
end $$;

create or replace function public.billing_list_payment_methods(p_org_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'id', id,
               'method', method,
               'brand', brand,
               'last4', last4,
               'expiry_month', expiry_month,
               'expiry_year', expiry_year,
               'is_recurring', is_recurring,
               'is_default', is_default,
               'status', status,
               'created_at', created_at
             )
             order by is_default desc, created_at desc
           )
      from public.vaulted_payment_methods
     where org_id = p_org_id
       and status <> 'expired'
  ), '[]'::jsonb);
end $$;

create or replace function public.billing_set_default_payment_method(
  p_org_id uuid,
  p_method_id uuid
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_updated integer;
begin
  if not exists (
    select 1 from public.vaulted_payment_methods
     where id = p_method_id and org_id = p_org_id and status = 'active'
  ) then
    return false;
  end if;

  update public.vaulted_payment_methods
     set is_default = false, updated_at = now()
   where org_id = p_org_id and id <> p_method_id and is_default;

  update public.vaulted_payment_methods
     set is_default = true, updated_at = now()
   where id = p_method_id and org_id = p_org_id and status = 'active';
  get diagnostics v_updated := row_count;
  return v_updated = 1;
end $$;

create or replace function public.billing_delete_payment_method(
  p_org_id uuid,
  p_method_id uuid
)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_is_default boolean;
begin
  select is_default into v_is_default
    from public.vaulted_payment_methods
   where id = p_method_id and org_id = p_org_id;
  if not found then
    return false;
  end if;

  delete from public.vaulted_payment_methods
   where id = p_method_id and org_id = p_org_id;

  if v_is_default then
    update public.vaulted_payment_methods
       set is_default = true, updated_at = now()
     where id = (
       select id from public.vaulted_payment_methods
        where org_id = p_org_id and status = 'active'
        order by created_at desc limit 1
     );
  end if;
  return true;
end $$;

create or replace function public.billing_get_default_payment_method(p_org_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_result jsonb;
begin
  select jsonb_build_object(
           'id', id,
           'provider_customer_id', provider_customer_id,
           'provider_token_id', provider_token_id,
           'provider_mandate_id', provider_mandate_id,
           'method', method,
           'is_recurring', is_recurring
         )
    into v_result
    from public.vaulted_payment_methods
   where org_id = p_org_id
     and status = 'active'
     and is_default
     and is_recurring
     and (expires_at is null or expires_at > now())
   order by created_at desc
   limit 1;
  return coalesce(v_result, '{}'::jsonb);
end $$;

revoke all on function public.billing_set_provider_customer(uuid, text) from public, anon, authenticated;
revoke all on function public.billing_vault_payment_method(uuid, text, text, text, text, text, text, integer, integer, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.billing_list_payment_methods(uuid) from public, anon, authenticated;
revoke all on function public.billing_set_default_payment_method(uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_delete_payment_method(uuid, uuid) from public, anon, authenticated;
revoke all on function public.billing_get_default_payment_method(uuid) from public, anon, authenticated;

grant execute on function public.billing_set_provider_customer(uuid, text) to service_role;
grant execute on function public.billing_vault_payment_method(uuid, text, text, text, text, text, text, integer, integer, boolean, timestamptz) to service_role;
grant execute on function public.billing_list_payment_methods(uuid) to service_role;
grant execute on function public.billing_set_default_payment_method(uuid, uuid) to service_role;
grant execute on function public.billing_delete_payment_method(uuid, uuid) to service_role;
grant execute on function public.billing_get_default_payment_method(uuid) to service_role;

comment on table public.vaulted_payment_methods is 'Razorpay token/mandate identifiers and display metadata only; no cardholder data.';
comment on function public.billing_get_default_payment_method(uuid) is 'Returns the default recurring token for service-role renewal scheduling.';
