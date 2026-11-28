-- Customer order timelines were empty for sales created before the
-- sale_events trigger existed. Backfill a minimal, idempotent history so the
-- "View timeline" page has something real to show. Existing trigger-written
-- events are never duplicated.

-- 1. Initial "order placed" event for sales with no history at all.
insert into public.sale_events (org_id, sale_id, from_status, to_status, note, at)
select s.org_id,
       s.id,
       null,
       'draft',
       case when s.kind = 'quotation' then 'Quotation created' else 'Order placed' end,
       s.created_at
from public.sales s
where s.status is not null
  and not exists (
    select 1 from public.sale_events e where e.sale_id = s.id
  );

-- 2. Current-status transition for orders that advanced before the trigger
--    was installed (terminal states are handled separately below).
insert into public.sale_events (org_id, sale_id, from_status, to_status, note, at)
select s.org_id,
       s.id,
       'draft',
       s.status,
       null,
       coalesce(s.updated_at, s.created_at)
from public.sales s
where s.status is not null
  and s.status not in ('draft', 'cancelled', 'rejected')
  and not exists (
    select 1 from public.sale_events e
    where e.sale_id = s.id and e.to_status = s.status
  );

-- 3. Terminal transition, linked from the last known status.
insert into public.sale_events (org_id, sale_id, from_status, to_status, note, at)
select s.org_id,
       s.id,
       (
         select e.to_status
         from public.sale_events e
         where e.sale_id = s.id
         order by e.at desc, e.id desc
         limit 1
       ),
       s.status,
       null,
       coalesce(s.updated_at, s.created_at)
from public.sales s
where s.status in ('cancelled', 'rejected')
  and not exists (
    select 1 from public.sale_events e
    where e.sale_id = s.id and e.to_status = s.status
  );
