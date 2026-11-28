-- PowerOS module 06_finance_purchasing_cms: Payments cashbook, purchase orders, suppliers, product costs, lenses guide CMS, document links, security hardening
-- Verbatim concatenation of the source migrations listed below, in order. No SQL was changed.
-- Sources: 20261120162500_payments_cashbook.sql, 20261120173000_cms_lenses_guide.sql, 20261121000000_security_hardening.sql, 20261121010000_document_links.sql, 20261121030000_purchase_orders.sql, 20261121040000_suppliers_missing_columns.sql

-- >>> 20261120162500_payments_cashbook.sql
-- ─── 30. Payments ledger (cashbook) ─────────────────────────────────────────
-- One append-only ledger for every rupee that moves, so Finance has a single
-- place to see money in / money out no matter where the payment was taken:
--
--   source            direction  written by
--   sale_payment      in         payments          (POS "Add payment", place_sale)
--   online_payment    in         online_payments   (Razorpay receipts with no sale)
--   expense           out        expenses          (Finance > Add expense)
--   purchase_payment  out        purchase_invoices (Purchase Invoices > Record payment)
--   refund            out        credit_notes      (Finance > Issue credit note)
--
-- Deliberate exclusions, so nothing is counted twice or mis-stated:
--   * online_payments rows that carry a sale_id are NOT posted. order-confirm
--     calls place_sale (which writes a `payments` row) and then inserts the
--     online payment in the same request, so posting both would double-count.
--     Only orphan receipts — the webhook firing because the browser never came
--     back — are posted.
--   * Refunds issued in store credit are NOT posted. No cash leaves the till;
--     they still appear under Finance > Credit Notes.
--
-- Ledger rows are written only by the security-definer triggers below. There is
-- no insert/update/delete policy on purpose: staff can read the ledger but
-- cannot author entries into it.

create table cashbook (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  branch_id uuid references branches(id),
  direction text not null check (direction in ('in','out')),
  source text not null check (source in ('sale_payment','online_payment','expense','purchase_payment','refund')),
  source_id uuid not null,
  entry_no int not null default 1,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash','upi','card','bank','razorpay','other')),
  category text,
  party text,
  doc_code text,
  reference text,
  memo text,
  sale_id uuid references sales(id),
  occurred_on date not null,
  occurred_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, source, source_id, entry_no)
);

create index cashbook_day_idx on cashbook (org_id, occurred_on desc);
create index cashbook_method_idx on cashbook (org_id, method, occurred_on desc);
create index cashbook_source_idx on cashbook (org_id, source, source_id);

alter table cashbook enable row level security;
create policy cashbook_s on cashbook for select using (org_id = public.current_org());

-- One vocabulary for methods. Several tables carry their own free-text labels —
-- Purchase Invoices uses "Bank Transfer", "NEFT/RTGS", "Cheque" — so everything
-- is normalised before it reaches the ledger. Pure and side-effect free, so it
-- is safe to expose.
create or replace function public.cashbook_method(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when lower(coalesce(p,'')) = 'cash' then 'cash'
    when lower(coalesce(p,'')) in ('upi','upi/vpa','upi transfer') then 'upi'
    when lower(coalesce(p,'')) in ('card','credit card','debit card','cc','dc') then 'card'
    when lower(coalesce(p,'')) in ('bank','bank transfer','neft/rtgs','neft','rtgs','imps','cheque','check','transfer') then 'bank'
    when lower(coalesce(p,'')) in ('razorpay','online','gateway') then 'razorpay'
    else 'other'
  end $$;

-- ─── Triggers ───────────────────────────────────────────────────────────────
-- These are plpgsql trigger functions, which PostgreSQL refuses to let anyone
-- call directly ("trigger functions can only be called as triggers"), so the
-- security-definer body cannot be reached from PostgREST or from a SQL console
-- as a normal user. `on conflict ... do nothing` keeps every entry idempotent.

create or replace function public.cashbook_from_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_branch uuid; v_code text; v_party text;
begin
  select s.branch_id, s.code, c.full_name into v_branch, v_code, v_party
    from sales s left join customers c on c.id = s.customer_id where s.id = new.sale_id;

  insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                        category, party, doc_code, reference, sale_id, occurred_on, occurred_at, created_by)
  values (new.org_id, v_branch, 'in', 'sale_payment', new.id, new.amount, public.cashbook_method(new.method),
          'Sale payment', v_party, v_code, nullif(new.reference,''), new.sale_id,
          (new.created_at at time zone 'Asia/Kolkata')::date, new.created_at, new.created_by)
  on conflict (org_id, source, source_id, entry_no) do nothing;
  return new;
end $$;
create trigger trg_cashbook_payment after insert on payments
  for each row execute function public.cashbook_from_payment();

create or replace function public.cashbook_from_expense() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                        category, doc_code, reference, memo, occurred_on, occurred_at, created_by)
  values (new.org_id, new.branch_id, 'out', 'expense', new.id, new.amount, public.cashbook_method(new.payment_method),
          new.category, null, nullif(new.reference,''), new.description,
          new.expense_date, timezone('Asia/Kolkata', new.expense_date::timestamp), new.created_by)
  on conflict (org_id, source, source_id, entry_no) do nothing;
  return new;
end $$;
create trigger trg_cashbook_expense after insert on expenses
  for each row execute function public.cashbook_from_expense();

-- paid_amount is a running total, so the ledger posts the delta: paying 100
-- today and 200 tomorrow becomes two entries, not one row for 300.
create or replace function public.cashbook_from_purchase() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_delta numeric; v_no int;
begin
  v_delta := coalesce(new.paid_amount,0) - case when tg_op = 'INSERT' then 0 else coalesce(old.paid_amount,0) end;
  if v_delta <= 0 then return new; end if;

  select coalesce(max(entry_no),0) + 1 into v_no from cashbook
    where org_id = new.org_id and source = 'purchase_payment' and source_id = new.id;

  insert into cashbook (org_id, branch_id, direction, source, source_id, entry_no, amount, method,
                        category, party, doc_code, reference, occurred_on, occurred_at, created_by)
  values (new.org_id, new.branch_id, 'out', 'purchase_payment', new.id, v_no, v_delta,
          public.cashbook_method(new.payment_mode), 'Supplier payment', new.supplier_name, new.invoice_no,
          nullif(new.payment_ref,''),
          coalesce(new.payment_date, (now() at time zone 'Asia/Kolkata')::date), now(), new.created_by)
  on conflict (org_id, source, source_id, entry_no) do nothing;
  return new;
end $$;
create trigger trg_cashbook_purchase after insert or update on purchase_invoices
  for each row execute function public.cashbook_from_purchase();

create or replace function public.cashbook_from_credit_note() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_m text; v_party text;
begin
  -- create_credit_note() inserts the header with grand_total = 0 and fills the
  -- totals in afterwards, so the money only exists on the UPDATE that follows.
  if coalesce(new.grand_total,0) <= 0 then return new; end if;
  v_m := public.cashbook_method(new.refund_method);
  if v_m = 'other' then return new; end if;  -- store credit / unlabelled: no cash moved

  select c.full_name into v_party from customers c where c.id = new.customer_id;

  insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                        category, party, doc_code, reference, memo, sale_id, occurred_on, occurred_at, created_by)
  values (new.org_id, new.branch_id, 'out', 'refund', new.id, new.grand_total, v_m,
          'Refund', v_party, new.code, nullif(new.reason,''), null, new.original_sale_id,
          (new.created_at at time zone 'Asia/Kolkata')::date, new.created_at, new.created_by)
  on conflict (org_id, source, source_id, entry_no) do nothing;
  return new;
end $$;
create trigger trg_cashbook_credit_note after insert or update on credit_notes
  for each row execute function public.cashbook_from_credit_note();

create or replace function public.cashbook_from_online() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_party text;
begin
  if new.sale_id is not null then return new; end if;   -- already posted via `payments`
  if coalesce(new.status,'') <> 'paid' then return new; end if;

  select c.full_name into v_party from customers c where c.id = new.customer_id;

  insert into cashbook (org_id, direction, source, source_id, amount, method,
                        category, party, doc_code, reference, occurred_on, occurred_at)
  values (new.org_id, 'in', 'online_payment', new.id, new.amount, 'razorpay',
          'Online payment', v_party, new.razorpay_order_id, new.razorpay_payment_id,
          (new.created_at at time zone 'Asia/Kolkata')::date, new.created_at)
  on conflict (org_id, source, source_id, entry_no) do nothing;
  return new;
end $$;
create trigger trg_cashbook_online after insert on online_payments
  for each row execute function public.cashbook_from_online();

-- ─── Backfill ───────────────────────────────────────────────────────────────
-- Existing history is posted with the same rules the triggers use, so the
-- ledger is complete from day one. The triggers above do not fire for rows
-- that already existed, and `on conflict ... do nothing` makes a re-run safe.

insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                      category, party, doc_code, reference, sale_id, occurred_on, occurred_at, created_by)
select p.org_id, s.branch_id, 'in', 'sale_payment', p.id, p.amount, public.cashbook_method(p.method),
       'Sale payment', c.full_name, s.code, nullif(p.reference,''), p.sale_id,
       (p.created_at at time zone 'Asia/Kolkata')::date, p.created_at, p.created_by
  from payments p join sales s on s.id = p.sale_id left join customers c on c.id = s.customer_id
on conflict (org_id, source, source_id, entry_no) do nothing;

insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                      category, doc_code, reference, memo, occurred_on, occurred_at, created_by)
select e.org_id, e.branch_id, 'out', 'expense', e.id, e.amount, public.cashbook_method(e.payment_method),
       e.category, null, nullif(e.reference,''), e.description,
       e.expense_date, timezone('Asia/Kolkata', e.expense_date::timestamp), e.created_by
  from expenses e
on conflict (org_id, source, source_id, entry_no) do nothing;

insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                      category, party, doc_code, reference, occurred_on, occurred_at, created_by)
select i.org_id, i.branch_id, 'out', 'purchase_payment', i.id, i.paid_amount, public.cashbook_method(i.payment_mode),
       'Supplier payment', i.supplier_name, i.invoice_no, nullif(i.payment_ref,''),
       coalesce(i.payment_date, (i.created_at at time zone 'Asia/Kolkata')::date), i.created_at, i.created_by
  from purchase_invoices i
 where coalesce(i.paid_amount,0) > 0
on conflict (org_id, source, source_id, entry_no) do nothing;

insert into cashbook (org_id, branch_id, direction, source, source_id, amount, method,
                      category, party, doc_code, reference, memo, sale_id, occurred_on, occurred_at, created_by)
select n.org_id, n.branch_id, 'out', 'refund', n.id, n.grand_total, public.cashbook_method(n.refund_method),
       'Refund', c.full_name, n.code, nullif(n.reason,''), null, n.original_sale_id,
       (n.created_at at time zone 'Asia/Kolkata')::date, n.created_at, n.created_by
  from credit_notes n left join customers c on c.id = n.customer_id
 where coalesce(n.grand_total,0) > 0
   and public.cashbook_method(n.refund_method) <> 'other'
on conflict (org_id, source, source_id, entry_no) do nothing;

insert into cashbook (org_id, direction, source, source_id, amount, method,
                      category, party, doc_code, reference, occurred_on, occurred_at)
select o.org_id, 'in', 'online_payment', o.id, o.amount, 'razorpay',
       'Online payment', c.full_name, o.razorpay_order_id, o.razorpay_payment_id,
       (o.created_at at time zone 'Asia/Kolkata')::date, o.created_at
  from online_payments o left join customers c on c.id = o.customer_id
 where o.sale_id is null and o.status = 'paid'
on conflict (org_id, source, source_id, entry_no) do nothing;

-- >>> 20261120173000_cms_lenses_guide.sql
-- ── CMS polish: Lens Guide content + Cat Eye URL fix ────────────────────────
--
-- 1. Lens Guide. The website had a registry row for `lenses_guide` but no
--    renderer and no content, so the block could never appear. This seeds the
--    seven educational cards; the app reads them straight from
--    website_content, so no copy is hardcoded in the client and every word can
--    be rewritten from the Website Controller.
--    The website_sections row is deliberately left `enabled = false`: review
--    the block in preview first, then flip `enabled` to publish it.
--
-- 2. Cat Eye chip. The shape chip linked to `/eyeglasses?shape=cat eye` — a
--    raw space is not legal in a URL, so the link breaks the moment it is
--    copied, shared or passed through anything that does not encode it. It now
--    uses the hyphenated form; the eyeglasses/sunglasses filters normalise
--    `-`/`_` back to a space before the case-insensitive shape match, so
--    `cat-eye` still resolves to the stored `Cat Eye` value.
--
-- Idempotent: content keys are unique per section (website_content_key_uniq),
-- and the link rewrite only fires while the old value is still present, so an
-- operator who retargets the chip keeps their edit on a re-run.

insert into website_content
  (org_id, section, key, title, subtitle, body, icon, cta_label, cta_link, display_order, is_active)
values
  ('00000000-0000-0000-0000-000000000001','lenses_guide','single_vision',
   'Single Vision','One prescription, one distance',
   'A single lens power runs across the whole lens and corrects one viewing distance - distance, reading or screens. It is the simplest and most affordable way to correct a refraction.',
   '👁️','View packages','/lenses',1,true),

  ('00000000-0000-0000-0000-000000000001','lenses_guide','progressive',
   'Progressive','Near, middle and far in one lens',
   'Three zones blend into each other with no visible line, so you can look up for the road, across for the monitor and down for your phone without switching glasses.',
   '🔬','View packages','/lenses',2,true),

  ('00000000-0000-0000-0000-000000000001','lenses_guide','blue_light',
   'Blue Light','Easier on screen-heavy days',
   'Filters part of the high-energy visible light emitted by monitors and phones. Worth considering if you work at a screen for hours and want less eye strain by the end of the day.',
   '🖥️','View packages','/lenses',3,true),

  ('00000000-0000-0000-0000-000000000001','lenses_guide','photochromic',
   'Photochromic','Darkens outdoors, clears indoors',
   'The lens reacts to sunlight and tints automatically outside, then returns to clear indoors. One pair covers the walk in, the drive and the desk.',
   '🌗','View packages','/lenses',4,true),

  ('00000000-0000-0000-0000-000000000001','lenses_guide','driving',
   'Driving','Contrast that holds up at night',
   'Tuned for road distance, dashboard readouts and oncoming headlights, with glare control that keeps lane markings and signs crisp after dark.',
   '🚗','View packages','/lenses',5,true),

  ('00000000-0000-0000-0000-000000000001','lenses_guide','high_index',
   'High Index','Thinner and lighter lenses',
   'A denser material keeps strong prescriptions slim, so the frame sits flatter against your face instead of magnifying your eyes at the edges.',
   '🪶','View packages','/lenses',6,true),

  ('00000000-0000-0000-0000-000000000001','lenses_guide','kids',
   'Kids Lenses','Tough enough for growing eyes',
   'Flexible, impact-resistant lenses with coatings that shrug off scratches and fingerprints - built for playgrounds, sport and long school days.',
   '🧒','View packages','/lenses',7,true)
on conflict (org_id, section, key) do nothing;

-- Section heading CTA, only while the operator has not set their own.
update website_sections
   set cta_label = 'Get Expert Advice', cta_link = '/help-me-choose'
 where org_id = '00000000-0000-0000-0000-000000000001'
   and key = 'lenses_guide'
   and cta_label is null;

-- Cat Eye chip: raw space -> hyphen. Guarded on the old value so a re-run
-- never clobbers a link the operator has since changed.
update website_content
   set cta_link = '/eyeglasses?shape=cat-eye'
 where org_id = '00000000-0000-0000-0000-000000000001'
   and section = 'shape_chip'
   and key = 'cat_eye'
   and cta_link = '/eyeglasses?shape=cat eye';

-- >>> 20261121000000_security_hardening.sql
-- Anonymous clients could insert arbitrary "paid" rows (which feed the cashbook).
-- All legitimate writes go through server routes using the service role.
drop policy if exists online_payments_insert on online_payments;
create unique index if not exists online_payments_payment_id_uq
  on online_payments (razorpay_payment_id) where razorpay_payment_id is not null;

-- >>> 20261121010000_document_links.sql
-- Secure, expiring, auditable document links for WhatsApp sharing.
-- Tokens are HMAC(id) signed by the app (DOC_LINK_SECRET); only state lives here.
create table if not exists document_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  doc_type text not null check (doc_type in ('sale','rx','repair','lab','credit_note','receipt','appointment')),
  ref_id uuid not null,
  customer_id uuid references customers(id),
  expires_at timestamptz not null,
  max_views int,
  view_count int not null default 0,
  last_viewed_at timestamptz,
  revoked_at timestamptz,
  send_count int not null default 0,
  last_sent_at timestamptz,
  pdf_path text, pdf_generated_at timestamptz, last_error text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists idx_doclinks_ref on document_links (doc_type, ref_id, created_at desc);
create index if not exists idx_doclinks_customer on document_links (customer_id);
alter table document_links enable row level security;
drop policy if exists doclinks_staff_select on document_links;
drop policy if exists doclinks_staff_insert on document_links;
drop policy if exists doclinks_staff_update on document_links;
create policy doclinks_staff_select on document_links for select to authenticated using (org_id = public.current_org());
create policy doclinks_staff_insert on document_links for insert to authenticated with check (org_id = public.current_org());
create policy doclinks_staff_update on document_links for update to authenticated using (org_id = public.current_org()) with check (org_id = public.current_org());
-- Audit creation, revocation and sends (not per-view counter bumps).
drop trigger if exists trg_doclinks_audit on document_links;
create trigger trg_doclinks_audit after insert or update of revoked_at, send_count on document_links
  for each row execute function audit_row();
-- Private bucket for generated PDFs (service role only; no public policies).
insert into storage.buckets (id, name, public) values ('documents', 'documents', false) on conflict (id) do nothing;

-- New template for payment receipts (existing templates are untouched).
insert into message_templates (org_id, key, category, name, body_auto, body_staff, meta_template, variables, sort_order)
select '00000000-0000-0000-0000-000000000001', 'payment_receipt', 'order', 'Payment receipt',
  $$Hi [Name], we received your payment of [Amount] for order [Code]. Thank you! — [Store]$$,
  $$Hi [Name] 👋 Thank you! We have received your payment of *[Amount]* for order *[Code]*. Your receipt is attached below 💙 — *Team Power Eyes Opticals*$$,
  null, array['Name','Amount','Code'], 175
where not exists (select 1 from message_templates where org_id = '00000000-0000-0000-0000-000000000001' and key = 'payment_receipt');

-- >>> 20261121030000_purchase_orders.sql
-- ── Purchase Orders (PO → approve → goods receipt → stock + purchase invoice) ──
-- The PO is the ordering document; the goods receipt (GRN) is what moves stock
-- and books the supplier liability as a purchase invoice.

create table if not exists purchase_orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  po_no text not null,
  branch_id uuid not null references branches(id),
  supplier_id uuid references suppliers(id),
  supplier_name text not null,
  supplier_gstin text,
  order_date date not null default current_date,
  expected_date date,
  supply_type text not null default 'intrastate' check (supply_type in ('intrastate','interstate')),
  -- [{product_id, sku, description, hsn, qty, rate, tax_pct, received_qty}]
  lines jsonb not null default '[]',
  subtotal numeric(12,2) not null default 0,
  taxable_value numeric(12,2) not null default 0,
  cgst_amount numeric(12,2) not null default 0,
  sgst_amount numeric(12,2) not null default 0,
  igst_amount numeric(12,2) not null default 0,
  grand_total numeric(12,2) not null default 0,
  status text not null default 'draft'
    check (status in ('draft','approved','partially_received','received','cancelled')),
  approved_at timestamptz, received_at timestamptz, cancelled_at timestamptz,
  invoice_id uuid references purchase_invoices(id),
  notes text,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, po_no)
);
create index if not exists po_org_status on purchase_orders(org_id, status);
create index if not exists po_org_date on purchase_orders(org_id, order_date desc);
create index if not exists po_org_supplier on purchase_orders(org_id, supplier_id);

comment on column purchase_orders.lines is
  'Array of {product_id, sku, description, hsn, qty, rate, tax_pct, received_qty}. received_qty is the quantity already booked by goods receipts.';

-- PO number, same counter scheme as SKUs / customers / credit notes.
create or replace function public.purchase_orders_no() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.po_no is null or new.po_no = '' then
    new.po_no := public.next_code(new.org_id, 'purchase_order', 'PO-');
  end if;
  return new;
end $$;
drop trigger if exists trg_po_no on purchase_orders;
create trigger trg_po_no before insert on purchase_orders
  for each row execute function public.purchase_orders_no();

create or replace function public.touch_po_updated() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists trg_po_touch on purchase_orders;
create trigger trg_po_touch before update on purchase_orders
  for each row execute function public.touch_po_updated();

create trigger trg_po_audit after insert or update or delete on purchase_orders
  for each row execute function audit_row();

-- ── Goods receipts (the GRN audit trail) ─────────────────────────────────────
create table if not exists purchase_order_receipts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.current_org() references organizations(id),
  po_id uuid not null references purchase_orders(id) on delete cascade,
  branch_id uuid not null references branches(id),
  -- [{product_id, qty, rate}]
  lines jsonb not null default '[]',
  note text,
  received_by uuid default auth.uid(),
  received_at timestamptz not null default now()
);
create index if not exists por_org_po on purchase_order_receipts(org_id, po_id);

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table purchase_orders enable row level security;
alter table purchase_order_receipts enable row level security;
do $$ begin
  if not exists(select 1 from pg_policies where tablename='purchase_orders' and policyname='po_staff') then
    create policy po_staff on purchase_orders for all
      using (org_id = public.current_org()) with check (org_id = public.current_org()); end if;
  if not exists(select 1 from pg_policies where tablename='purchase_order_receipts' and policyname='por_staff') then
    create policy por_staff on purchase_order_receipts for all
      using (org_id = public.current_org()) with check (org_id = public.current_org()); end if;
end $$;

-- Ordered value that has not been received yet (open commitment).
create or replace view public.open_po_value as
  select org_id, branch_id, supplier_id,
    count(*)::int as open_po_count,
    sum(grand_total)::numeric(14,2) as ordered_value
  from purchase_orders
  where status in ('draft','approved','partially_received')
  group by org_id, branch_id, supplier_id;
grant select on public.open_po_value to authenticated;

-- >>> 20261121040000_suppliers_missing_columns.sql
-- suppliers was created by 0006_finance_gst.sql, so 0011's
-- `create table if not exists suppliers (...)` was a no-op and the columns it
-- declared were never added. The ERP's supplier form and list select
-- contact_person (and the table definition in 0011 declares the bank fields),
-- so PostgREST rejected every supplier write with
-- `column "contact_person" of relation "suppliers" does not exist`.

alter table suppliers
  add column if not exists contact_person text,
  add column if not exists bank_name text,
  add column if not exists bank_account text,
  add column if not exists bank_ifsc text;

create index if not exists suppliers_org on suppliers(org_id, status);
