-- Activation checklist computed from real data (no flags to forget to tick).
create or replace function public.setup_progress()
returns table (step_key text, title text, done boolean, href text, sort int)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.current_org();
begin
  if v_org is null then return; end if;
  return query
  select 'business'::text, 'Add your business details and GSTIN'::text,
         coalesce((select length(trim(coalesce(o.gstin,''))) > 0 and length(trim(coalesce(o.name,''))) > 0 from organizations o where o.id = v_org), false), '/settings'::text, 1
  union all select 'branch', 'Set up your first branch',
         exists (select 1 from branches where org_id = v_org and is_active), '/settings', 2
  union all select 'staff', 'Invite a team member',
         (select count(*) from profiles where org_id = v_org and is_approved) > 1, '/settings', 3
  union all select 'products', 'Add frames, lenses or accessories',
         exists (select 1 from products where org_id = v_org), '/inventory', 4
  union all select 'stock', 'Record opening stock',
         exists (select 1 from stock where org_id = v_org and qty > 0), '/stock-adjustments', 5
  union all select 'customers', 'Add your first customer',
         exists (select 1 from customers where org_id = v_org), '/customers', 6
  union all select 'first_sale', 'Create your first order',
         exists (select 1 from sales where org_id = v_org), '/sales', 7
  union all select 'cash_session', 'Open a cash session at the counter',
         exists (select 1 from cash_sessions where org_id = v_org), '/cash-sessions', 8
  order by 5;
end $$;
revoke execute on function public.setup_progress() from public, anon;
grant execute on function public.setup_progress() to authenticated;
