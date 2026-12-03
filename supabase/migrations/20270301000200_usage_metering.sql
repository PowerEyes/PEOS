-- Real usage metering (PLAT-013/016).
--
-- org_usage(p_org) previously reported storage_mb as a hardcoded 0 and had no
-- message or order metrics. It now derives storage from storage.objects (the
-- first path segment is the organisation id in every tenant bucket), counts
-- billable WhatsApp messages in the current calendar month, and counts orders
-- created in the current calendar month. The existing metric names and the
-- (metric text, value bigint) return shape are unchanged; messages and orders
-- are additive rows so older consumers keep working.

create or replace function public.org_usage(p_org uuid)
returns table (metric text, value bigint)
language sql stable security definer set search_path = public as $$
  with storage_bytes as (
    select coalesce(sum(coalesce((o.metadata->>'size')::bigint, 0)), 0)::bigint as bytes
      from storage.objects o
     where (storage.foldername(o.name))[1] = p_org::text
  ),
  month_messages as (
    select count(*)::bigint as n
      from public.whatsapp_log w
     where w.org_id = p_org
       and w.sent_at >= date_trunc('month', now())
       and coalesce(w.status, 'sent') <> 'failed'
  ),
  month_orders as (
    select count(*)::bigint as n
      from public.sales s
     where s.org_id = p_org
       and s.kind = 'order'
       and s.created_at >= date_trunc('month', now())
  )
  select 'branches'::text, count(*)::bigint
    from public.branches where org_id = p_org and is_active
  union all
  select 'employees'::text, count(*)::bigint
    from public.profiles where org_id = p_org and is_approved and coalesce(deactivated, false) = false
  union all
  select 'customers'::text, count(*)::bigint
    from public.customers where org_id = p_org
  union all
  select 'storage_mb'::text, ((s.bytes + 1048575) / 1048576)::bigint
    from storage_bytes s
  union all
  select 'messages'::text, m.n from month_messages m
  union all
  select 'orders'::text, o.n from month_orders o
$$;

-- Service role / definer wrappers only. Tenant sessions must use my_org_usage(),
-- which resolves the caller's own organisation server-side.
revoke all on function public.org_usage(uuid) from public, anon, authenticated;
grant execute on function public.org_usage(uuid) to service_role;

comment on function public.org_usage(uuid) is
  'Live org usage: active branches/seats/customers, storage MB from storage.objects, current-month WhatsApp messages and orders.';
