# PowerOS — Master Product Requirements Document

**Commercial Multi-Tenant Optical Retail, Optometry & E-Commerce SaaS**  
**Version:** 1.0 — founder-review draft  
**Date:** 16 November 2026  
**First reference tenant:** Power Eyes Opticals, Mogappair East and Mogappair West, Chennai  
**Market:** India-first; independently operated optical retailers and multi-branch optical businesses  
**Status:** Requirements specification only. It is **not** evidence that code exists, tests passed, or the product is production-ready.

> **Controlling architecture decision:** Every tenant's Vision ID / Customer Portal is an authenticated section **inside that tenant's branded storefront** (`https://tenant-domain/account/*`). It must not be a separately deployed portal or duplicate customer database. ERP, storefront (including the portal), SaaS Super Admin, and SaaS marketing site may be separate applications in one monorepo.

## Document control and approval

| Item | Requirement |
|---|---|
| Sponsor / product owner | PowerOS founder |
| Product archetype | Subscription software serving multiple independent organizations |
| Scope baseline | 28 original build modules; 38 ERP screens; 27 storefront pages; 13 Vision ID account sections; 17 Website Studio controls; SaaS control plane; clinical, finance, security, and integration requirements |
| Launch policy | All agreed features belong to first **full commercial GA** scope. Build order is phased for dependency management, not permission to drop functionality. Controlled pilot may be limited and clearly labeled. |
| Requirements identification | `PLAT`, `AUTH`, `CRM`, `CLN`, `CAT`, `INV`, `DISP`, `SALE`, `ORDER`, `LAB`, `REPAIR`, `PROC`, `FIN`, `PEOPLE`, `COMMS`, `LOYAL`, `REPORT`, `CMS`, `WEB`, `PORT`, `DOC`, `OFF`, `SEC`, `NFR` |
| Implementation status | **Unverified** until code audit, automated tests, browser UAT, clinical review, and release evidence are attached |
| Approval signatories | Founder; engineering/security lead; qualified optometrist for clinical rules; qualified Indian GST/accounting professional for tax, accounting and payroll; legal/privacy adviser |

### Source baseline and precedence

This draft consolidates five founder-provided texts: (A) *PowerOS Complete Revised Build Plan* (28 modules); (B) *Optical Management Software — 38 screens*; (C/D) *Power Eyes Opticals complete website sitemap and integration checklist* (27 pages, 17 studio controls); and (E) *Customer Portal / Vision ID* (13 sections). The newer instruction embedding Vision ID inside the website overrides the older standalone `apps/portal` proposal. Commercial multi-tenancy overrides shop-specific code assumptions. Conflicting clinical/tax details are explicitly marked **Open Decision**, not silently resolved.

---

## 1. Product vision, objectives and boundaries

### 1.1 Product statement

PowerOS allows an optical business to onboard digitally, create branches, manage staff and optometrists, record eye examinations and prescriptions, manage complex frame/lens/contact-lens inventory, sell and dispense eyewear, operate external/internal lab workflows, handle after-sales repairs, maintain accounting and staff operations, and publish a branded optical-and-clinic storefront with an integrated customer Vision ID account. The platform owner manages tenants, subscriptions, entitlements, support and operational reliability.

### 1.2 Intended buyers, actors and outcomes

| Persona | Primary outcome | Critical journey |
|---|---|---|
| Independent shop owner | Reliable inventory, collections and repeat customers | Subscribe → configure store → invite staff → manage sales/reporting |
| Multi-branch owner / manager | Standardized operations with branch accountability | Compare branches → transfer stock → review exceptions |
| Optometrist | Accurate, traceable clinical records | Appointment → eye test → verify Rx → review history |
| Optician / dispenser | Appropriate measurements and release controls | Rx review → choose lens → QC → dispensing sign-off |
| Retail sales / cashier | Fast optical POS with reliable payments | Customer → frame/lens → deposit → print receipt |
| Stock / procurement staff | Accurate variants, locations, ordering | Scan → receive → display → count → reorder |
| Lab / repair worker | Traceable jobs and rework | Receive job → process → QC → hand off |
| Customer / guardian | Self-service with privacy | Storefront login → Vision ID → Rx, family, orders, booking |
| SaaS platform operator | Sustainable, secure, supportable subscription service | Tenant signup → billing → usage → support → renew |

### 1.3 Business goals and measurement

- **Adoption:** proportion of trial tenants completing onboarding, first branch setup, first stock import, and first valid sale.
- **Operational success:** completed optical orders without manual reconciliation; accurate stock; turnaround time; QC failure/remake rate; appointment attendance.
- **Financial success:** subscription conversion, monthly recurring revenue, churn, gross margin after infrastructure/support/payment fees; retailer collection and outstanding aging.
- **Customer value:** verified portal linking, active Vision ID usage, online bookings, repeat sales, opted-in reminders, and support-ticket reduction.
- **Safety:** zero known cross-tenant access, no unverified Rx silently dispensed, no duplicated paid orders from webhook retries, no dispatch before required full payment and QC sign-off.

Targets must be approved after the first controlled pilot; do not fabricate conversion rates, costs or clinical outcomes.

### 1.4 Commercial launch scope versus excluded capabilities

**Included for full GA:** all listed original requirements, even where implementation is scheduled late. English initially and Tamil localization/print completeness as an explicit tracked requirement if promised for GA; final language release policy requires sign-off. Branded storefront and clinic content, full Vision ID, POS, finance, payroll, display, offline/PWA, automations, analytics, print and SaaS billing all remain in the scope registry.

**Not in the current locked release unless re-approved:** virtual try-on, autonomous prescription or clinical decisions, arbitrary nationwide delivery for the reference tenant, claims of in-house edging where the retailer uses an external laboratory, unmanaged medical diagnosis, or unfounded AI-generated clinical advice. Optional integration vendors are selectable per tenant, not prerequisites for every tenant to obtain an account.

### 1.5 Power Eyes reference-tenant defaults (not platform hardcodes)

- Two configured branches: Mogappair East and Mogappair West; each may have its own optometrist, equipment, staff, appointments, inventory and cash sessions; customer identity is shared **within** that tenant.
- External lab receives frames/lenses for edging/finishing. Order production must support dispatch, return, and QC.
- Collect deposits and split payments, but do not release completed eyewear until the total required amount is paid and QC/dispensing requirements pass.
- Initial local delivery area: Chennai; store pickup and click-and-collect supported.
- Staff may use click-to-open WhatsApp composer; actual automated WhatsApp/SMS delivery is a separate licensed provider integration.
- Internal SKU/barcode and 50 × 25 mm frame tags; do **not** represent an arbitrary 13-digit internal code as a globally allocated GS1 GTIN.
- A5 landscape invoices, prescription and workshop forms; A4 procurement/reports; optional thermal receipts; real print-driver testing required.

---

## 2. Product topology and tenant separation

### 2.1 Applications and domains

| App | Illustrative URL | Requirements |
|---|---|---|
| Tenant ERP | `erp.poweros.example` | Tenant-scoped staff application, responsive desktop/tablet/mobile and installable PWA |
| Tenant storefront **with Vision ID** | `shop-owned-domain.example` | Public catalogue, clinic pages, booking, checkout; private `/account/*` portal under same tenant origin/brand |
| SaaS Super Admin | `admin.poweros.example` | Platform-only tenants, plans, metering, support, health and audit; no routine clinical access |
| SaaS marketing and signup | `poweros.example` | Pricing, demo, features, legal pages, signup/onboarding |
| Shared backend | Versioned `/v1` services + PostgreSQL | Authoritative entities and secure storage; no duplicated inventory/order/Rx database |

### 2.2 Tenancy model


- **PLAT-001** Organization creation assigns immutable organization ID, owner identity and stable tenant slug.
- **PLAT-002** Every tenant-owned row, storage path and event must be organization-scoped.
- **PLAT-003** Branch-scoped entities also require branch ID.
- **PLAT-004** Domains/subdomains resolve to a verified organization; host headers alone do not grant access.
- **PLAT-005** Same person may belong to multiple tenants only by separate explicit memberships, with an active-tenant context.
- **PLAT-006** Tenant data export/deletion, account closure and backup-restoration flows must be defined and auditable.
- **PLAT-007** Suspend/restore must preserve data according to policy and block prohibited operations.
- **PLAT-008** Support impersonation requires time-limited tenant authorization, audit, visible indication, and hard restrictions on clinical/financial write access.
- **PLAT-009** Custom domains, theme, tax profile, branch limits, language, consent text and clinic services are configurable per tenant.
- **PLAT-010** A platform service-role credential must remain server-only and must not become a generic bypass for ordinary user requests.

**Hard acceptance:** Create two unrelated sample tenants, attempt cross-tenant reads/writes/deletes/downloads via every user type and raw API path, and verify denial at API and database/storage policy levels. Tenant-switching must not leave stale cached patient records visible.

### 2.3 Account onboarding and billing


- **PLAT-011** Self-service organization signup, verified owner, trial and plan selection.
- **PLAT-012** Guided first branch, staff, tax profile, products, appointment hours, storefront theme, domain verification and checkout configuration.
- **PLAT-013** Meter branches, seats, storage, messages and monthly invoice/order usage as applicable.
- **PLAT-014** Enforce plan entitlements in server operations, not just hidden buttons.
- **PLAT-015** Subscription invoice lifecycle: trialing → active → past_due → suspended/canceled; renewal, proration/upgrade/downgrade policy, invoices, payment retries, dunning, tax.
- **PLAT-016** Metering and billing disputes are audit-friendly and exportable.
- **PLAT-017** Retail customer payments and optical business SaaS subscription payments use separate ledgers, identifiers, webhooks and tax invoices.
- **PLAT-018** Support queue, tenant health, incident communication, release notes, consented remote support and recovery tools.
- **PLAT-019** Tenant-specific configurable feature flags and migrations are versioned and reversible where feasible.
- **PLAT-020** Marketing website has full product information, demo request/signup, legal content, analytics/consent and SEO.

**Monetization decision required:** compare per-branch, per-seat and usage-tier plans, with documented cost of hosting, storage, SMS/WhatsApp, transaction fees, support, gross margin, and limits. Illustrative prices are hypotheses until customer interviews and vendor quotes validate them.

---

## 3. Identity, roles, permissions and audit

### 3.1 Roles and scope

| Role | Default domain | Restrictions |
|---|---|---|
| SaaS Platform Admin | Tenant registry, subscriptions, infrastructure | No default patient/Rx access; controlled support path only |
| Tenant Owner | Tenant-wide administration, analytics, billing | Cannot change platform-level plans or other tenants |
| Tenant Admin | Configured administrative functions | Restricted clinical verification and financial approvals unless explicitly granted |
| Multi-Store Manager | Assigned branches and branch comparison | Must not see unassigned tenants/branches |
| Branch Manager | Assigned branch operations, task and approvals | Explicit discount/refund limit |
| Optometrist | Exams, clinical notes, Rx verification | Clinical signature and authorization required |
| Optician / Dispenser | Measurements, optical fitting, QC, dispensing | Cannot forge clinician verification |
| Sales Staff | CRM (limited), quotation, POS, order tracking | No sensitive clinical edits, payroll or plan control |
| Cashier | Payment, cash sessions, authorized POS | No unauthorized refunds or books adjustments |
| Stock / Procurement | Catalogue, stock, display, GRN, transfers | Cost-price visibility by role |
| Lab / Workshop | Assigned jobs, production, QC | Access minimum necessary Rx/measurements |
| Accountant | Finance, reconciliation, tax, payroll per grant | Read-only or approver privileges configurable |
| Customer | Own storefront account and delegated relatives | Verified identity, purpose-limited record access |

### 3.2 Authentication and authorization requirements


- **AUTH-001** Staff email/password sign-in, verified email, reset/recovery, device/session listings, logout, MFA for privileged access and high-risk reauthentication.
- **AUTH-002** Customer login/register via approved email/password, Google or mobile OTP as configured; no shared staff/customer trust boundary.
- **AUTH-003** Staff self-registration or invitation remains **pending/disabled** until owner/admin approval with role and branch membership; rejected/deactivated users cannot access ERP APIs.
- **AUTH-004** Fine-grained permission decisions for module read/create/update/delete, price/cost visibility, Rx verify, refund approve, discount approve, cash close, export, impersonation and CMS publish.
- **AUTH-005** Server authorization must recheck active organization, branch membership and permissions on every sensitive operation; never trust client role labels or editable JWT user metadata.
- **AUTH-006** Revocation must block sensitive operations promptly; test stale tokens and multiple active sessions.
- **AUTH-007** Password recovery redirects restricted to allowlisted origins; recovery and MFA flows tested across ERP, storefront and custom domains.
- **AUTH-008** Family delegation records owner/delegate, subject customer, permissions, consent evidence, start/revocation/expiry.
- **AUTH-009** Customer identity link requires independent verification of existing store identity; knowledge of Vision ID, phone, or order number by itself is not proof.
- **AUTH-010** Sensitive reads, prescription amendments, staff approval, refunds, merges, exports and support access produce tamper-evident audit entries.

### 3.3 Audit record shape

Every relevant event captures timestamp, tenant, actor, acting role, branch, action, entity type/ID, before/after summary (redacted where sensitive), request/correlation ID, reason, approval reference, and source/device. Retention and access policies apply; audit exports must not leak private files.

---

## 4. Customer, family and Vision ID requirements


- **CRM-001** Create one permanent, immutable per-tenant Vision ID for each person; customizable visible prefix/format (e.g. `PEO-000001`) with concurrency-safe issuance. Never recycle or change due to phone/email update.
- **CRM-002** Customer profile: legal/preferred name, normalized contacts and WhatsApp number (separate), verified status, DOB/derived age, optional gender, address, preferred branch, registration source, referral doctor, tags, notes, consent, created-by metadata.
- **CRM-003** Customer 360 tabs: Overview, Profile, Family, Prescriptions, Orders, Transactions, Items, Repairs, Communications, Notes, with chronological timeline and safe document links.
- **CRM-004** Duplicate detection suggests possible matches; human review merges with redirect, historical ID mapping and immutable financial/clinical provenance.
- **CRM-005** Imports validate mandatory fields, duplicates, opt-in evidence and branch/tenant scope; exports are permissioned and logged.
- **CRM-006** Customer acquisition/source reporting and recall dates.
- **CRM-007** Family ID groups but never merges individual patient records.
- **CRM-008** Parent/guardian minor access follows documented policy; adult sharing requires explicit revocable consent.
- **CRM-009** Distinguish buyer, wearer, payer, appointment patient and delivery recipient.
- **CRM-010** Customer-supplied uploaded Rx remains unverified until clinician action.
- **CRM-011** Customer contact preferences and marketing opt-ins are channel/purpose specific and time-stamped.
- **CRM-012** Account data export, correction requests, deletion/retention workflow and privacy dashboard.

**CRM acceptance:** Same tenant's two branches see permitted common customer identity but branch-specific orders/inventory; an unrelated tenant sees nothing. Duplicate review never merges two family members just because they share a number.

---

## 5. Clinical optometry, exams, prescription and recommendation

### 5.1 Appointments and examinations


- **CLN-001** Branch-specific service catalogue, duration, business hours, holidays, optometrist schedules, equipment/resource capacity and buffer times.
- **CLN-002** Website and ERP share live availability; atomic server-side slot reservation prevents double-booking.
- **CLN-003** Walk-ins, check-in, in-consultation, completed, canceled, no-show, reschedule and follow-up flows.
- **CLN-004** Configurable clinical form templates with versioning, required fields, observations, lifestyle/work/screen/driving history, relevant visual acuity and consultation notes.
- **CLN-005** Optometrist identity, exam date/time, branch, patient consent, clinical signature/approval and immutable finalized exam record.
- **CLN-006** Referral, follow-up and review appointments remain traceable.
- **CLN-007** Website preliminary 'Vision Check' is educational/screening-only with clear disclaimer; never a replacement for a professional exam.

### 5.2 Spectacle prescription record

| Field group | Required schema specification |
|---|---|
| Identity/provenance | Tenant, patient, exam, branch, practitioner, source (manual/upload/OCR/external), captured timestamp, review/expiry date, version and sign-off |
| Right eye (`OD`) | Distance/near SPH, CYL, AXIS, ADD where relevant, prism amount/base, distance/near VA, notes |
| Left eye (`OS`) | Same independent fields as OD; optional copy OD action must show explicit confirmation |
| Binocular/monocular | Distance and near PD (total or per-eye), units mm; reconciliation check if both total and split are supplied |
| Fitting/dispensing | Segment height, fitting height, optical center, frame dimensions/fit, lens type, wearer needs, relevant fitting notes |
| Evidence | Original scanned image/PDF, offline OCR draft, confidence warnings, verifier and reasoned change history |
| Status | `draft`, `awaiting_verification`, `verified`, `rejected`, `superseded`; verified version never edited in place |
| Related records | Contact-lens prescription separate; order line snapshot and lab job snapshot preserve exact issued values |


- **CLN-008** Validate types and units on client **and server**; preserve negative signs and explicit plano/zero values; never infer missing values from blanks.
- **CLN-009** SPH/CYL/ADD numeric ranges and increments are **clinician-approved configurable bounds**, not universal bans.
- **CLN-010** AXIS is normally required for non-zero CYL and must be within 1–180 degrees; conditional cases and atypical prescriptions require clinician handling.
- **CLN-011** Prism includes unit, horizontal/vertical component and base orientation; unsupported online custom orders go to clinician/manual review.
- **CLN-012** Validate PD/VA and fitting dimensions with clinically approved plausible-range warnings, OD/OS completeness and source provenance.
- **CLN-013** Support plus- and minus-cylinder notation and any transposition through explicit recorded conversion; do not silently alter the original prescription.
- **CLN-014** ADD under approximately age 37 triggers a configurable optometrist justification/review warning; do not hard-ban clinically necessary ADD or assume ADD is exclusively for bifocal/progressive lenses.
- **CLN-015** Prescription issue/expiry/review policy per tenant and clinician; reconcile conflicting historical '1 year expired' and '1 year warn / 2 years expired' suggestions before release.
- **CLN-016** Only an authorized optometrist can verify; verification captures credentials, timestamp, remarks, and immutable version.
- **CLN-017** Offline Tesseract OCR may extract **draft fields only**, with source image retained privately and human verification mandatory.
- **CLN-018** On prescription correction create a successor version, preserve prior verification/history and update future eligibility without changing historical order snapshots.
- **CLN-019** Disallow dispensing or custom production against unverified/unsuitable Rx unless a documented approved exception is supported by the clinical policy; never make an unsafe automatic clinical override.

### 5.3 Contact lens prescription


- **CLN-020** Separate contact lens eye-specific values: power SPH/CYL/AXIS as applicable, brand/design/material, base curve (BC), diameter (DIA), modality/replacement frequency, fit/assessment status, valid/review dates, practitioner.
- **CLN-021** Product power grids include the exact SPH × CYL × AXIS × BC × DIA combinations offered; do not substitute spectacle Rx for a verified contact-lens fitting.
- **CLN-022** Batch/lot, pack quantity and expiry tracked in stock and recall workflows.
- **CLN-023** Online reorder requires fitting validity, exact product/parameter match and configured review; uncertain combinations route to staff.

### 5.4 Lens recommendation and LPIMS


- **CLN-024** Collect visual needs, age/prior wear, lifestyle and Rx as inputs, never use them to create an independent diagnosis.
- **CLN-025** Show explainable Good/Better/Best/Premium recommendations with lens design (SV distance/near/intermediate, bifocal, progressive), brand, material/index, coatings/tint, stock, lead time, price, and limitations.
- **CLN-026** Match exact available stock before cross-branch transfer, supplier procurement or external-lab fallback; nearest alternatives require clinician optician review and must not silently change power/fit.
- **CLN-027** Check frame dimensions/fitting height against manufacturer-specific progressive/bifocal criteria, coating/design compatibility, lens power and available range.
- **CLN-028** Estimated visual thickness and index suggestion must be clearly illustrative, not an exact manufacturing guarantee.
- **CLN-029** Save recommendation rationale, overrides, staff/clinician approvals, chosen product and order price snapshot.
- **CLN-030** Require an optometrist-led clinical validation test pack for high-power, astigmatic, progressive, prism, pediatric, and contact lens scenarios before production use.

---

## 6. Products, pricing, inventory and physical display

### 6.1 Product master and variants


- **CAT-001** Product types: prescription frames, sunglasses, contact lenses, spectacle lenses, lens packages, accessories, services, repairs and configurable new categories.
- **CAT-002** Frame model master contains brand, model, collection, gender/fit, shape, material, rim type, manufacturer and care notes.
- **CAT-003** Each sellable variant is a unique brand/model/color code/size combination (eye–bridge–temple); record finish, colour image, independent SKU, optional allocated GTIN, tax code, prices, website visibility, purchase cost and vendor.
- **CAT-004** Auto SKU and internal barcode uniqueness per tenant; scanner can ingest supplier GTIN when legitimately assigned; 50 × 25 mm printable labels.
- **CAT-005** Images, galleries/360 media if provided, availability, specifications, SEO and comparison attributes.
- **CAT-006** Pricing permits branch/channel/customer-tier, tax-inclusive/exclusive, effective dates, offers, owner approvals and historical snapshots.
- **CAT-007** Spectacle lenses/lens packages record design (SV/BF/PROG), brand, material, refractive index, coating/treatment, tint, photochromic/polarized, corridor, available power ranges, minimum fitting dimensions and compatible frames.
- **CAT-008** Lens price matrix combines base lens/brand/design + index + coating + tint/other options + frame and discounts/taxes with deterministic published calculation.
- **CAT-009** Contact lens exact parameter grids, box quantity, modality, batch/expiry, inventory and fit checks.
- **CAT-010** Variant-level stock remains separate from parent model and other colours/sizes.
- **CAT-011** Bulk import/export and duplicate/invalid row validation.
- **CAT-012** Stock/cost visibility and mass price-edit permissions enforced server-side.

### 6.2 Stock and procurement integrity


- **INV-001** Stock positions by tenant, branch, variant and location, including backroom/display/reserved/in-transit/damaged/quarantine; distinguish on-hand, reserved and available-to-promise.
- **INV-002** Immutable movement ledger with source document, actor and reason for receipt, sale, transfer, adjustment, repair consumption, return and cancellation.
- **INV-003** Transactional reservation and decrement to prevent overselling from simultaneous ERP and website orders.
- **INV-004** Transfer lifecycle: requested → approved → dispatched/in-transit → received/reconciled; shortages/damage and cancel rules.
- **INV-005** Stock counts, blind counts, discrepancy resolution with approval, reorder levels and alerts.
- **INV-006** Supplier records, RFQ/PO, purchase request/approval, goods received note (GRN), invoice/credit, supplier return and reconciliation.
- **INV-007** Batch/lot and expiry for relevant contact lens stock; FEFO recommendation where applicable.
- **INV-008** Cross-branch lookup never creates invisible stock movements.
- **INV-009** Website availability is branch/fulfillment aware and server-authoritative.
- **INV-010** Stock value and landed costs use an approved consistent accounting method.
- **INV-011** Cash-only outage mode does not claim real-time reservation against server stock; reconcile before finalizing queued stock changes.

### 6.3 Physical Visual Display Management


- **DISP-001** Configurable hierarchy per branch: floor → zone → wall/cabinet → rack/column → shelf/tray → slot.
- **DISP-002** Configure display type (men/women/kids/sunglasses/mixed), labels, capacity, dimensions and location QR.
- **DISP-003** Assign, move, rotate and remove an individual physical frame unit/variant to a slot with time and staff history.
- **DISP-004** One physical unit cannot occupy multiple slots simultaneously; duplicate placement and capacity overflow blocked.
- **DISP-005** Display inventory is a **location within branch on-hand**, never extra on-hand stock.
- **DISP-006** Scan frame and slot using USB barcode scanner/mobile camera; support quick-fill and batch moves.
- **DISP-007** Show displayed vs backroom vs reserved/repair/quarantine balances, count mismatch and aging.
- **DISP-008** Slot planogram/table and mobile tray view with photos, brand/model, color and alternate colours in stock.
- **DISP-009** Per-branch settings preserve layouts: reference sample men's + women's ten total columns, eighteen trays of eight frames, and a separately configurable sunglasses installation; these are examples, not global limits.
- **DISP-010** Move history, permissions and reconciliation reports with no silent loss of stock.

**Inventory acceptance:** Receiving 5 black and 3 brown units of one frame model yields distinct variant balances. Placing 1 black unit on a display moves its location but does not change total branch on-hand. Selling the displayed unit closes or reassigns its slot accurately.

---

## 7. Optical quotation, POS, orders and payments

### 7.1 Optical POS and quotation


- **SALE-001** Split-screen optical POS: product/variant browser, customer/wearer context, frame–lens–accessories–services tabs, scanner input, cart totals, quick shortcuts including F9 payment.
- **SALE-002** Create/search customer and separate wearer/payer; load only authorized verified Rx; hold/retrieve carts.
- **SALE-003** Frame + optical lens design + index + coating + tint/add-ons + optical measurement are separate composable order-line components with bundled display and traceable pricing.
- **SALE-004** Show advisory tiered lens suggestions without autonomously approving clinical suitability.
- **SALE-005** Quotes have expiry, per-line price/discount/tax, attachments, version/approval, PDF/WhatsApp share and convert-to-order without duplicate booking.
- **SALE-006** Role/configured amount thresholds govern discounts, manual prices, refunds, credit and zero-price items; log approval and reason.
- **SALE-007** Cash, UPI, card, bank, online Razorpay, gift/loyalty if configured, and multiple/split methods on the same order; deposit/advance now and balance later.
- **SALE-008** Support tax-inclusive/exclusive price, coupons/loyalty, item and bill discount, rounding policy and transparent CGST/SGST/IGST.
- **SALE-009** Invoice, advance receipt and payment receipt are distinct legal documents according to accountant-approved rules.
- **SALE-010** Duplicate payment prevention on retry, browser refresh, webhook replay and intermittent network.
- **SALE-011** Cash session open/close, discrepancy approval and payment reconciliation.
- **SALE-012** Offline POS is limited to the approved cash-only mode and locally cached inventory information, with eventual server confirmation and conflict review.
- **SALE-013** Keyboard and touch-optimized interaction; no critical action accessible only by keyboard or only by swipe.

### 7.2 Orders: independently tracked states

| Dimension | Illustrative states | Invariant |
|---|---|---|
| Commercial order | draft → confirmed → in_progress → completed / canceled / returned | Transition permissions and reversal documents defined |
| Payment | unpaid → deposit_received/part_paid → paid → partially_refunded/refunded | Derived from posted settled ledger, not mutable status text alone |
| Production | Rx_pending → lens_sourcing → sent_to_lab → in_process → returned → QC_pending → QC_passed / QC_failed → rework | Each item can have its own state, assignee and timestamps |
| Fulfillment | pending → ready_for_pickup/dispatch → collected/delivered → closed | **Cannot release** until required payment is settled and mandatory QC/dispensing sign-off passed |
| Online checkout | initiated → authorized → confirmed/failed/expired → fulfilled/refunded | Provider verification + signed idempotent webhooks; never browser redirect alone |


- **ORDER-001** Support source `pos`, `online`, `quote`, `manual`, with channel, tenant, branch, address/pickup option, Rx snapshot and originating IDs.
- **ORDER-002** Allocate reservations transactionally with timeouts, cancellation and partial-release rules.
- **ORDER-003** Allow partial line fulfillment where permitted, independent line statuses, exchange/return/remake and warranty linkage.
- **ORDER-004** Online orders arrive in the same ERP order queue with verified payment state, customer identity (guest or linked), Rx and delivery information.
- **ORDER-005** Assign expected delivery date, lab/vendor, priority, promised date, service-level alerts and order timeline.
- **ORDER-006** Enforce payment and QC/dispensing release gate on server even if a cashier manipulates the UI/API.
- **ORDER-007** Cancelation, refund, credit note and stock return form an auditable workflow; do not simply delete orders.
- **ORDER-008** Refund and remake approvals include reason, original payment, inventory movement and cost.
- **ORDER-009** Click-and-collect verifies identity/pickup authorization and assigned branch.
- **ORDER-010** Chennai-local delivery defaults for reference tenant; other tenants configure available postal codes/zones and delivery rules.
- **ORDER-011** Printed and electronic customer documents and communication history survive record status changes.
- **ORDER-012** All order state changes emit deduplicated durable events and update website portal read models.
- **ORDER-013** Financial journal postings reconcile with payment provider settlements and merchant refunds.
- **ORDER-014** Quote/order/checkout price is snapshotted with tax rule version so later catalogue edits do not rewrite history.

### 7.3 Example end-to-end optical sale

1. Staff selects a customer with verified Vision ID or creates a new customer. Choose wearer and purchaser separately when needed.
2. Select specific frame variant, branch stock and display slot; choose verified spectacle Rx or route to an eye test.
3. Choose SV/BF/PROG lens design; check fitting measurements, index, coating and compatible product. Show explicit configuration and exact amount.
4. Create quote or order; reserve eligible stock atomically; attach immutable Rx and price snapshots.
5. Collect deposit/split payment and issue appropriate receipt; record outstanding amount.
6. Create external/internal lab job and documents; track dispatch, process, return, QC and rework.
7. Collect balance, reconcile settled payments, complete QC, obtain dispensing sign-off, then enable release.
8. Customer sees applicable order status, invoice, warranty and future reminders in the website's `/account/orders` section.

**Sale acceptance:** The same sample order passes from POS to external-lab job to QC and pickup; staff cannot deliver before full required payment. A replayed payment webhook does not duplicate payment, order or stock movement.

---

## 8. Workshop, external labs, QC, dispensing and repairs


- **LAB-001** Generate work order from order line with wearer, frame variant/dimensions, approved Rx snapshot, lens design, material, index, coatings, PD, heights, instructions and due date.
- **LAB-002** In-house and external labs are configurable workflow types; the reference tenant uses external edging/finishing.
- **LAB-003** External lab dispatch lists, frame/lens transfer acknowledgments, vendor charges and delivery tracking.
- **LAB-004** Internal stages optionally include frame tracing, blocker/mounting, edging, bevel, grooving/drilling, fitting and cleaning, only when performed by that tenant.
- **LAB-005** Custom QC checklist by tenant/product: inspect frame, lens power/axis/prism, optical center/PD, coatings/surface, fitting, cosmetics, documentation and named approver.
- **LAB-006** QC failure records defect, photo, root cause, responsible stage and mandatory rework/reinspect.
- **LAB-007** Multi-item orders can contain independent jobs and QC status.
- **LAB-008** Dispensing sign-off identifies customer/wearer, fitter, final comfort/fit, handover acknowledgment and final instructions.
- **LAB-009** Order cannot transition to collected/delivered until all applicable QC, payment and sign-off gates pass.
- **LAB-010** Lab sheets, labels, QC reports and work history printable/digital; sensitive Rx visible only to authorized lab recipients.
- **LAB-011** Lab performance, redo rate, turnaround and supplier invoices reportable.


- **REPAIR-001** Customer or staff can open repair intake with wearer/contact, branch, product, issue, mandatory intake photographs, physical condition, accessories handed over and acknowledgment.
- **REPAIR-002** Estimate and customer approval before chargeable work; scope, labor/parts, promised date and change approval.
- **REPAIR-003** Track pending → approved → in_progress → ready → delivered/canceled, with repair/rework and warranty consideration.
- **REPAIR-004** Mandatory proof-of-fix photo before completed status, unless documented approved exception.
- **REPAIR-005** Customer account displays milestones, estimated cost, evidence, payment and notification.
- **REPAIR-006** Optional pickup/return collection can be configured per tenant service area.
- **REPAIR-007** Repair parts, stock, charges, receipts, refund, warranty and supplier records linked.
- **REPAIR-008** Printed intake/estimate/repair delivery forms and photo-based audit.
- **REPAIR-009** Role permissions prevent premature release and unauthorized approval.

---

## 9. Finance, GST, accounting, payroll and staff

### 9.1 Tax and statutory configuration


- **FIN-001** Maintain effective-dated tenant HSN/SAC and GST classifications for frames, prescription spectacles/lenses, sunglasses, contact lenses, accessories, services, repairs and bundles, validated by a qualified accountant.
- **FIN-002** Derive applicable CGST/SGST/UTGST or IGST from seller and place-of-supply facts; handle invoice/credit/debit note calculations and tax-inclusive pricing.
- **FIN-003** Preserve invoice issue date, unique sequence, GSTIN/tax information, tax amounts, customer details where required, place of supply, original invoice references for credits and tax determination version.
- **FIN-004** Invoice numbering configured by tenant, branch/document series and financial year, concurrency-safe, never reused or silently edited after issue.
- **FIN-005** GSTR-1/GSTR-3B-supporting exports and archival subject to accountant review; do not market direct government filing unless actually integrated and tested.
- **FIN-006** TDS/TCS, e-invoicing, reverse charge and exemptions only as applicable under current law and tenant eligibility; configure, do not assume.

> **Tax release rule:** Do not insert fixed tax percentages into code from historical examples. Rates and tax classifications may change; the product must use effective-dated configuration and up-to-date CBIC/GST notifications, with accountant-approved test fixtures. SaaS vendor invoices and retailer sales invoices are separate.

### 9.2 Double-entry books and controls


- **FIN-007** Chart of accounts, balanced journal entries, immutable postings with reversal/correction method, periods and closing controls.
- **FIN-008** Link sales, advances, accounts receivable, settlements, bank/UPI/card fees, supplier payments, refunds, stock value, cost of goods, expenses, GST and payroll to ledgers.
- **FIN-009** Cash drawer/session open-close, actual vs expected, discrepancy reason/approval and branch shift.
- **FIN-010** Bank/provider reconciliation with exception queues and exported statements.
- **FIN-011** Expense request/approval/payment, reimbursement and cost centers.
- **FIN-012** Refund authorization limits and immutable payment trail; accountant read-only role where configured.
- **FIN-013** Supplier balance/aging and overdue customer balance; no edit of financial history to conceal an error.
- **FIN-014** Financial and statutory reports/export with cutoff dates, period locks and tenant/branch filtering.
- **FIN-015** Qualified accountant verifies posting scenarios, tax invoice samples, trial balance, credit notes and payroll calculations before launch.

### 9.3 Staff operations


- **PEOPLE-001** Employee profile, onboarding, documents/private storage, assigned roles/branches and approval;
- **PEOPLE-002** clock in/out, shifts, overtime rules, attendance corrections with approval;
- **PEOPLE-003** leave types, accrual/request/approval, holidays and replacement schedules;
- **PEOPLE-004** daily tasks, checklists, assignee, priority, due dates and completion evidence;
- **PEOPLE-005** staff sales/productivity reports without exposing unnecessary clinical data;
- **PEOPLE-006** configurable salary components/deductions, payroll period approvals and private payslips;
- **PEOPLE-007** attendance/leave linkage to payroll according to documented employer policy;
- **PEOPLE-008** employee tax, statutory contribution and labor compliance calculations subject to accountant/payroll specialist sign-off, not hardcoded generic formulas;
- **PEOPLE-009** owner and manager dashboards for branch staffing and workload.

---

## 10. Communication, recall, loyalty and analytics


- **COMMS-001** Editable templates for welcome, order confirmation, lab progress, ready for pickup, payment due, booking, reminders, repairs, warranty, post-sale, birthdays and eligible replenishment.
- **COMMS-002** Separate transactional/service and marketing consent by channel and purpose, with opt-out/suppression.
- **COMMS-003** Click-to-open WhatsApp/SMS with correctly encoded message and secure attachment link when allowed.
- **COMMS-004** Automated delivery requires approved provider, template approvals where relevant, queue/retries, deduplication, webhook status and cost metering.
- **COMMS-005** Never put sensitive Rx/health details in broad messages or exposed URLs; apply approved minimum-content policy.
- **COMMS-006** Appointment reminders, clinically appropriate eye-test review, contact-lens replenishment, quotes, birthdays and loyalty campaigns scheduled by tenant settings.
- **COMMS-007** Campaign segmentation, quiet hours, bounce/failure history and rate limits.
- **COMMS-008** Notification Studio includes bilingual templates where enabled, approval, opt-outs, escalation, push subscription and analytics.
- **COMMS-009** Automation Center shows triggers, jobs, exceptions, retry/failure, alerts and acknowledgment.
- **COMMS-010** Communication history appears in Customer 360 and Vision ID (customer-visible messages only).


- **LOYAL-001** Points, tiers, configurable earn/redeem, expiry, branch/category exclusions and promotion conflict rules.
- **LOYAL-002** Referrals with unique identity and atomic one-time reward issuance; prevent self-referral/fraud.
- **LOYAL-003** Coupons/offer conditions by date, branch, category, product, minimum spend, customer eligibility and usage cap.
- **LOYAL-004** Reverse proportional rewards on return/refund.
- **LOYAL-005** Digital warranty card, care tips, eligible reorder, birthday benefit, customer retention.
- **LOYAL-006** Owner reporting for campaign performance and liabilities.


- **REPORT-001** Real-time/near-real-time dashboard KPIs with branch/date/role filters and drilldown.
- **REPORT-002** Operational pipeline: pending Rx, lab due, QC failed, ready unpaid, returns, repairs, tasks, no-shows and low stock.
- **REPORT-003** Sales/margin, collections/outstanding, GST, refunds, procurement, aging, valuation, supplier and lab performance.
- **REPORT-004** Customer acquisition, revisit/recall, family, loyalty, cohort and lifetime value with transparent assumptions.
- **REPORT-005** Stock/display movement, transfers, expiry and accuracy reports.
- **REPORT-006** Website conversion, funnel, booking and SEO reporting with consent-aware analytics.
- **REPORT-007** Advanced analytics/forecasting and demand/replenishment suggestions must disclose model assumptions and uncertainty.
- **REPORT-008** Permissioned CSV/XLSX/PDF export and scheduled reports; privacy-safe filters and row limits.
- **REPORT-009** Security Center and read-only Live Testing dashboard show permission/migration/storage/system checks, but do not claim that a passing dashboard proves all security controls.

---

## 11. Tenant storefront, clinic website and Website Studio

### 11.1 Public commerce and clinical journeys


- **WEB-001** One SEO-indexable, fast, brandable, responsive optical storefront per organization, with own verified subdomain/custom domain and unique public content.
- **WEB-002** Category pages for eyeglasses, sunglasses, contact lenses, computer glasses, kids/accessories/lenses where enabled.
- **WEB-003** Search/autocomplete and filters by frame brand/model, colour, size, gender/fit, shape, material, price, stock/branch and lens compatibility.
- **WEB-004** Product detail includes image gallery/360 if media exists, size/fit, options, accurate price, availability, care, warranty, compare, wishlist and related products.
- **WEB-005** Correct UX: spectacle frames can open Choose Lens; non-prescription items add to cart; contact lenses require distinct verified parameter/fitting selection.
- **WEB-006** Eight-step lens configurator: frame → lens type → Rx (saved/upload/manual/eye-test alternative) → package → index/coatings/treatments → estimated thickness illustration → itemized review → cart.
- **WEB-007** Revalidate on server: Rx eligibility, compatibility, price, promotion, inventory and branch pickup/delivery before order confirmation.
- **WEB-008** Guest checkout may create a linked claimable customer profile but never exposes existing records without identity proof.
- **WEB-009** Address, delivery eligibility, click & collect, terms/disclaimer acceptance, Razorpay verification, order creation and invoice/access through account.
- **WEB-010** Public appointment slots and booking flow linked to ERP without double-booking.
- **WEB-011** Clinic content: eye examination services, optometrist profiles and equipment information; preliminary vision check must be accompanied by limitation disclaimer.
- **WEB-012** Laboratory pages must truthfully describe tenant's own vs external-lab workflow.
- **WEB-013** Repairs/adjustment service page and authenticated repair requests.
- **WEB-014** Blog, FAQ, reviews, Google Business/merchant integrations where licensed, support and store branches.
- **WEB-015** SEO, technical redirects, sitemap, structured data, canonical metadata, Search Console and consent-aware analytics as configurable tenant features.
- **WEB-016** PWA, push, modern animations and interactive lens education that respect reduced-motion settings and page performance.
- **WEB-017** No global exposure of prescription PDFs, raw patient identifiers or uploaded evidence through public routes/SEO caches.

### 11.2 The 17 Optical Website Studio controls

The ERP must provide **all** controls below, per tenant, with role-based editor/publisher permission, media rights, preview and publication audit.

| ID | Control | Required outcome |
|---|---|---|
| CMS-01 | Homepage Studio | Rearrange/enable banners and homepage sections; responsive preview |
| CMS-02 | Page Builder | Draft/edit/version/publish tenant content pages |
| CMS-03 | Header & Footer | Menus, logos, links, footer/legal text |
| CMS-04 | Product Manager | Storefront visibility, descriptions, images and featured flags; authoritative ERP price |
| CMS-05 | Category Manager | Categories, taxonomies and filters |
| CMS-06 | Lens Manager | Lens education, package content, compatible options, authoritative price matrix |
| CMS-07 | Brand Manager | Licensed logos, brand descriptions and media |
| CMS-08 | Offers Manager | Publish valid campaigns and coupon content |
| CMS-09 | Store Manager | Branch public pages, hours, addresses, contact and service areas |
| CMS-10 | Appointment Manager | Published services/availability configuration backed by scheduling |
| CMS-11 | Blog Manager | Articles, review status and author/practitioner attribution |
| CMS-12 | Media Library | Secure upload, image crop, rights/alt text, video and retention |
| CMS-13 | SEO Manager | Titles, descriptions, canonical, schema, robots, redirects, sitemap |
| CMS-14 | Theme Manager | Theme tokens, typography, spacing, components and white-label settings |
| CMS-15 | Form Manager | Enquiry and booking forms with consent/privacy controls |
| CMS-16 | Analytics | Consent-aware website and conversion analytics settings |
| CMS-17 | Navigation Manager | Header, footer, breadcrumbs and menus |

**CMS-18** Separate **Clinic Studio** view for eye examination content, practitioner profiles, clinic imagery/equipment, clinical FAQs, preliminary vision-check disclaimers, education and appointment CTAs; operates with shared website CMS primitives but distinct permissions, review workflows and labels. **CMS-19** Draft, preview, scheduled publishing, rollback, change log, accessible alt text and approvals. **CMS-20** Tenant-configured theme changes must not modify another tenant's website. **CMS-21** Do not show empty dynamic sections with placeholder or fabricated products/reviews.

### 11.3 Public website page inventory — all 27 pages

> Paths are recommended logical routes; each page is tenant-aware and may use route aliases. All applicable pages have SEO and mobile acceptance tests. Authenticated `/account/*` subroutes are **inside** Page 15, not additional standalone public websites.

| ID | Page | Suggested route | Acceptance focus |
|---|---|---|---|
| W01 | Home | `/` | CMS sections, theme, performance and CTA |
| W02 | Shop All | `/shop` | Search, filter, sort, pagination, stock |
| W03 | Eyeglasses | `/eyeglasses` | Variant filters and lens eligibility |
| W04 | Sunglasses | `/sunglasses` | Tints, variants and price |
| W05 | Contact Lenses | `/contact-lenses` | Exact fitting/parameter selection |
| W06 | Computer Glasses | `/computer-glasses` | Product claims and eligibility |
| W07 | Product Details | `/products/[slug]` | Variant image/price/availability; compare/wishlist |
| W08 | Lens Configurator | `/choose-lens` or product-linked route | 8 steps, Rx and compatibility validation |
| W09 | Cart & Checkout | `/cart`, `/checkout` | Payment/order idempotency; privacy/terms |
| W10 | Book Eye Test | `/book-eye-test` | Live slot and concurrency control |
| W11 | Store Locator | `/stores` | Tenant branches, directions and hours |
| W12 | About Us | `/about` | Tenant content; not Power Eyes hardcode |
| W13 | Contact Us | `/contact` | Forms, anti-spam and support routing |
| W14 | Login / Register | `/login`, `/register` | Secure identity and account linkage |
| W15 | My Account / Vision ID | `/account/*` | All 13 portal sections securely embedded |
| W16 | Vision Check | `/vision-check` | Preliminary screening disclaimer, no diagnosis |
| W17 | Eye Examination | `/eye-examination` | Services and bookings, clinician content |
| W18 | Precision Lens Edging | `/lens-edging` | Truthful in-house/external lab description |
| W19 | Lens Quality Check | `/quality-check` | Actual QC workflow explanation |
| W20 | Repairs & Adjustments | `/repairs` | Service info, request CTA |
| W21 | Privacy Policy | `/privacy` | Tenant-specific privacy and platform roles |
| W22 | Terms & Conditions | `/terms` | Sales/service terms and notices |
| W23 | Shipping & Delivery | `/shipping` | Tenant areas, pickup and delivery |
| W24 | Returns & Refunds | `/returns` | Product-specific returns/remake policies |
| W25 | Warranty | `/warranty` | Lens/frame warranty terms |
| W26 | FAQ | `/faq` | CMS-driven searchable answers |
| W27 | Prescription Disclaimer | `/prescription-disclaimer` | Rx verification and online-order limitations |

---

## 12. Vision ID: authenticated Customer Portal **inside** the website


- **PORT-001** The website navigation shows Login/Register, then **My Account / Vision ID** for signed-in customers; `/account/*` is tenant-branded, tenant-scoped and requires session authorization.
- **PORT-002** Shared design, navigation, accessibility, language and privacy settings with the public storefront, but personalized customer data must never be statically cached or indexed publicly.
- **PORT-003** Login and linking to existing in-store profiles use independent proof, verified contact and staff-assisted escalation for ambiguities.
- **PORT-004** User can switch between own record and individually permissioned relatives; guardian roles reviewed at age-of-majority and adult sharing revocable.
- **PORT-005** Every portal action writes through the authoritative PowerOS services and respects tenant/order/Rx permissions.
- **PORT-006** No public QR encodes unprotected clinical data; Vision ID QR contains only an opaque identifier or short-lived signed reference.

| Section | Route under tenant storefront | Required functions and acceptance |
|---|---|---|
| P01 Dashboard | `/account` | Vision ID, active/total orders, latest verified Rx, booking, balance, family, quick actions |
| P02 My Profile | `/account/profile` | Name, verified contact, DOB/age, branch, source, edit/correction, consent |
| P03 Family Members | `/account/family` | Individual Vision IDs, guardian/adult permissions, linked appointments/orders/Rx |
| P04 My Prescriptions | `/account/prescriptions` | OD/OS records, history, verified/downloadable PDFs, uploads as drafts, expiry/review, comparisons |
| P05 My Orders | `/account/orders` | In-store + web orders, item-level timeline, frame/lens, branch, status, invoices, reorder |
| P06 Payments & Invoices | `/account/payments` | Deposits, split payments, balance links, receipts, tax invoice, refunds |
| P07 Appointments | `/account/appointments` | Book, reschedule, cancel, view history, practitioner/branch slots |
| P08 Wishlist | `/account/wishlist` | Save/compare/move to cart, live stock/price; safe family sharing |
| P09 Warranty & Claims | `/account/warranties` | Digital cards, eligibility, conditions, evidence, claim track |
| P10 Repairs & Services | `/account/repairs` | Photo intake, estimate/approval, status, proof-of-fix, optional pickup |
| P11 Addresses & Delivery | `/account/addresses` | Multiple addresses, default, serviceability, instructions and history |
| P12 Notifications | `/account/notifications` | Order/booking/repair/warranty messages, channel preferences and opt-outs |
| P13 Account & Security | `/account/settings` | Sessions, verified contacts, MFA where supported, privacy, export/closure, logout all |


- **PORT-007** Additional Vision ID features in launch scope registry: vision history timeline, prescription comparison, family dashboard, repeat purchase/smart reorder (with current Rx validation), birthday loyalty benefits, timely replacement reminders, digital warranty, QR Vision ID and store visit history.
- **PORT-008** Customer-facing status descriptions may be simplified, but must map accurately to ERP's authoritative item/order states.
- **PORT-009** A failed account link must not show existing prescriptions or order history; normal retail shopping remains possible.
- **PORT-010** Delete/close request follows applicable retention obligations; it is not a blind cascade that destroys fiscal/clinical evidence.

**Portal acceptance:** A customer signs in through a tenant storefront and sees their own latest approved Rx and store/online orders, can book a slot and register a repair, and cannot retrieve another customer/family member's PDF by guessing URL or record ID.

---

## 13. Print, devices, PWA and offline behavior

### 13.1 Required document output

| ID | Output | Default physical format | Key fields and verification |
|---|---|---|---|
| DOC-01 | Customer GST invoice | A5 landscape | Tenant identity, sequence, seller tax data, items, discounts, tax split, payment and balance |
| DOC-02 | Spectacle prescription | A5 landscape | Patient/Vision ID, OD/OS DV/NV, clinical reviewer, date, signature and warnings |
| DOC-03 | Lab job sheet | A5 landscape | Frame, lenses, Rx snapshot, PD/heights, stages, vendor, QC identifiers |
| DOC-04 | Quotation | A5 landscape | Line item prices/taxes, expiry, approval and contact |
| DOC-05 | Repair intake/claim slip | A5 landscape | Condition, photographs reference, quote/approval, expected date |
| DOC-06 | Delivery challan/dispensing receipt | A5 landscape | Items, QC, payment/release confirmation and recipient |
| DOC-07 | Eye-test summary | A5 landscape | Approved clinically appropriate findings and review instructions |
| DOC-08 | Supplier purchase order | A4 | Supplier, variants/quantity, commercial terms, approvals |
| DOC-09 | Reports and tax exports | A4 / digital | Reconciliation controls and defined period |
| DOC-10 | Frame / shelf barcode label | 50 × 25 mm | SKU, variant, price if configured, barcode and scan readability |
| DOC-11 | Payroll payslip | A5 or approved payroll template | Private employee salary detail, period, deductions |
| DOC-12 | Payment receipt / POS thermal slip | A5 or configured thermal width | Receipt reference, method, paid/remaining, safe customer information |

**DOC-13** Document templates are tenant-brandable but preserve mandatory legal/clinical fields. **DOC-14** Generate versioned PDFs with access controls, historical snapshots and reprint log. **DOC-15** Validate actual browser/printer combinations on A5, A4, thermal and label devices; ensure correct margins, scaling, QR/barcode resolution and Tamil glyphs if enabled. **DOC-16** Standard USB HID keyboard-wedge scanners and mobile-camera scanning supported; exotic printer/scanner drivers may require a local bridge/connector and explicit device certification. **DOC-17** Never embed sensitive files in public permanent URLs or printer queues with uncontrolled access.

### 13.2 Offline and notifications


- **OFF-001** ERP and storefront PWA manifests, responsive installation and graceful fallback; customer portal sits inside storefront PWA experience.
- **OFF-002** Push subscriptions and secure delivery events, with unsubscribe and invalid-token cleanup.
- **OFF-003** Offline ERP displays clearly marked cached snapshot of permitted inventory, customers and prices; protect cached sensitive data and purge after user revocation when reconnecting.
- **OFF-004** Reference retail policy: controlled **cash-only** outage transactions, unique offline IDs, explicit 'pending sync' labels; do not accept or fabricate confirmed online payment.
- **OFF-005** Queue/replay must be idempotent with server stock/price/tenant revalidation, conflict resolution and user-facing reconciliation queue.
- **OFF-006** Do not guarantee exactly six hours as a safety claim until device storage, battery, queue, expiry and reconciliation are empirically tested.
- **OFF-007** Offline clinical verification, refunds, financial close and unrestricted stock transfer remain prohibited unless separately designed and accepted.
- **OFF-008** Reconnect from multiple devices cannot create duplicate invoice sequences, payment captures or reservations.
- **OFF-009** Device/timezone reconciliation and changed permissions explicitly tested.
- **OFF-010** Progressive web app animations/performance adapt to mobile data and reduced motion.

---

## 14. Technical reference architecture, data and APIs

### 14.1 Implementation constraints

- **Reference stack:** One pnpm/Turborepo repository; TypeScript and a supported current Next.js App Router release; Tailwind/shadcn-style accessible components; PostgreSQL on Supabase; Supabase Auth and private Storage; versioned secure business APIs; durable jobs; controlled offline IndexedDB cache. Verify support/version compatibility and pin dependencies before implementation.
- **Deployment boundaries:** `apps/erp`, `apps/storefront` (public pages **plus** `/account`), `apps/super-admin`, `apps/marketing`; packages for UI, auth/permissions, optical domain logic, API contracts, billing, print, tax and event processing. Website Studio and Clinic Studio can reside as modules inside ERP.
- **Single authoritative transactional store:** Customers, prescriptions, variants, stock, pricing, orders, payments and lab stages are not copied into independently editable website databases. Search, cached storefront snapshots and analytics projections are derived and explicitly invalidated.
- **Authorization:** API checks active subject → tenant → branch → role/permission → resource ownership/delegation. PostgreSQL grants/RLS and private file access enforce defense in depth; service-role bypass is only for narrowly scoped internal operations.
- **Durable commands and events:** Outbox/queue/retry/idempotency for payments, notifications, imports, invoicing, stock reservations and job orchestration. Avoid browser-triggered side effects from render or repeated navigation.
- **Audit:** Domain events and immutable financial/clinical history with safe PII handling. Secrets never in source/client builds/logs. Isolation tested on all storage objects, generated documents and API surfaces.
- **Current-code gate:** Reuse existing ERP/Zips only after dependency audit, license/IP check, schema and migration-history reconciliation (including the known `public_storefront_campaigns` collision), authorization review and isolated test rebuild. Never blindly reset a linked live database.

### 14.2 Core logical data model / table catalog

The following names are reference entities, not a final migration. Every tenant-owned table includes `organization_id`; branch-specific tables also include `branch_id` where relevant. Foreign keys, uniqueness and RLS must prevent cross-tenant references.

| Domain | Core tables / aggregates | Critical invariants |
|---|---|---|
| Platform | organizations, organization_domains, tenant_settings, tenant_trials, plan_catalog, subscriptions, subscription_invoices, entitlements, usage_meters, support_access_grants | Domain verified; billed tenant matches entitlement owner |
| Identity | auth users, tenant_memberships, branch_memberships, roles, permissions, invitations, staff_approvals, sessions, audit_events | Pending users cannot transact; role claims authoritative |
| Customer | customers, vision_id_sequences, customer_contacts, addresses, customer_consent, notes, tags, merge_cases | Vision ID unique/immutable per tenant; merge audited |
| Family | families, family_members, delegated_access, guardian_evidence, sharing_events | Permission per patient and purpose; revocable adult sharing |
| Clinic | practitioners, schedules, appointments, exam_templates, exams, observations, optical_measurements, followups | Capacity conflict guard; clinician provenance |
| Prescriptions | spectacle_prescriptions, spectacle_rx_eyes, contact_rx, contact_rx_eyes, rx_versions, rx_documents, rx_verifications, ocr_drafts | Verified versions immutable, private files, order snapshot |
| Product | product_models, variants, frames, frame_specs, sunglasses, spectacle_lens_products, lens_options, lens_price_matrix, contact_lens_variants, services, media | Model/variant separation; effective prices; compatibility |
| Inventory | stock_locations, stock_units_or_lots, stock_balances, stock_movements, reservations, counts, transfer_headers/items, expiries | Movement ledger authoritative; reservations atomic |
| Display | display_hierarchy, display_slots, placements, display_scans, display_audits | Slot capacity; no double-count; distinct unit placement |
| Commercial | quotes/items, carts, orders/items, order_rx_snapshots, order_events, fulfillment, delivery_addresses, promotions | Idempotent order create; immutable price/Rx snapshots |
| Payments | payments, allocations, gateway_events, refunds, cash_sessions, invoices, invoice_sequences, credit_notes | Posted totals reconcile; unique provider event; no oversettlement |
| Lab / after-sales | lab_jobs, lab_stages, external_lab_dispatch, qc_templates/results, dispensing_signoffs, repairs, repair_images, warranties, claims | QC gate before release; repair evidence and history |
| Procurement | suppliers, purchase_requests, purchase_orders, grn_headers/items, purchase_returns, supplier_payables | Accepted GRN drives stock; supplier documents reconciled |
| Finance | chart_of_accounts, journals, journal_lines, tax_codes/effective_dates, reconciliations, expenses, reporting_periods | Double-entry balanced; issued invoices immutable |
| Staff / payroll | staff_profiles, attendance, leave, holidays, shifts, tasks, payroll_runs, payroll_lines, payslips | Payroll period approval and privacy |
| Engagement | campaign_templates, communication_events, push_subscriptions, automation_jobs, loyalty_ledgers, referrals, coupons, warranty_reminders | Opt-in, dedup and atomic reward attribution |
| Website | website_themes, nav_menus, pages, page_versions, cms_sections, banners, stores, clinics, authors, posts, seo_metadata, media_assets, wishlists | Tenant-specific published content; no private files in public bucket |

### 14.3 Suggested versioned API surface

All authenticated endpoints derive the organization and customer/staff identity from verified server context, **not** from a client-supplied `organization_id`. Public catalogue routes resolve allowed tenant domain and expose only published content.

| API family | Representative operations | Must validate |
|---|---|---|
| `/v1/platform/*` | tenant signup, trial, plans, usage, domains, subscription status | Platform/tenant permissions and signed billing events |
| `/v1/auth/*` | invitation, staff approval, session/device, customer verification/link | OTP security, proof of ownership, revocation |
| `/v1/customers/*` | create/search, Vision ID, 360, merge review, family delegation | Tenant ownership, dedup, evidence, read minimization |
| `/v1/appointments/*` | search slots, book, cancel, reschedule, check-in | Concurrent slot lock, branch schedule, rules |
| `/v1/exams/*` | draft, finalize, link patient and followup | Clinician permissions, immutable finalized version |
| `/v1/prescriptions/*` | capture, OCR draft, verify, compare, verified PDF | Optical validation, clinician approval, private storage |
| `/v1/products/*` | public browse, private variants, compatibility/pricing | Published subset, role, effective price, stock |
| `/v1/inventory/*` | counts, movements, transfers, display placements | Unit conservation and transactional locking |
| `/v1/quotes/*` | create, approve discount, convert | Price snapshot, approval limits, duplicate conversion |
| `/v1/orders/*` | create, reserve, status, fulfillment, return/remake | Idempotency, independent states and release gates |
| `/v1/payments/*` | create intent, allocate, reconcile, refund | Signed gateway evidence, permissions, dedup |
| `/v1/lab/*`, `/v1/repairs/*` | jobs, dispatch, QC, proof photos, service | Authorized status transitions, proof/QC requirements |
| `/v1/finance/*` | invoices, credits, journals, reports, payroll | Tax/version/ledger controls and staff privacy |
| `/v1/cms/*` | draft, preview, publish, theme, SEO | CMS roles, content validation, tenant domains |
| `/v1/account/*` | own prescriptions, family, orders, bookings, payments | Verified customer/family delegation and signed PDFs |
| `/v1/communications/*` | preview, queue, preferences, history | Consent, template status, tenant quota, dedup |
| `/v1/webhooks/retail-payments`, `/v1/webhooks/saas-billing` | Provider events | Raw-body signature, timestamps/replay defense, idempotency |

### 14.4 Critical event flows and concurrency

| Event | Transactional requirement | Downstream action |
|---|---|---|
| `appointment.booked` | Capacity/schedule lock; no overlapping accepted appointments | Confirmation, calendar update, reminder schedule |
| `prescription.verified` | One immutable verified version, named clinician | Eligible dispensing workflow, new secure PDF |
| `order.confirmed` | Order + line snapshots + reservations atomically or reconciled through saga | Lab job, portal timeline, communications |
| `payment.settled` | Unique provider event, verify amount/order/currency and allocation | Ledger posting, remaining balance, eligibility check |
| `inventory.transferred` | Balanced source/destination transaction with in-transit status | Branch availability, receiving task |
| `qc.failed` | Mandatory reason, new rework cycle and state | Rework task, ETA update, owner alerts |
| `dispensing.released` | Full required settled payment, QC, sign-off | Inventory/revenue finalization where applicable; warranty and follow-up |
| `subscription.renewed/failed` | Billing entitlement state, duplicate webhook protection | Tenant access changes, notices and dunning |

### 14.5 Third-party integrations and credential checklist

| Integration | Primary purpose | Acceptance / credential handling |
|---|---|---|
| Razorpay Checkout | Retail payment collection | Separate tenant merchant handling, test/live credentials, signed webhooks, refund/reconciliation |
| Razorpay Subscriptions or approved alternative | PowerOS plan billing | Different plan/customer ledger and webhook identity from retail checkout |
| WhatsApp Business provider (e.g. Gupshup/Interakt/Twilio where supported) | Approved message templates | Consent, business account approval, template status, queue and delivery proof |
| SMS and transactional email | OTP and notifications | Rate limiting, bounce, suppression, sender verification |
| Tally / Zoho Books / QuickBooks (optional adapters) | Approved accounting exports/sync | Mapping, retry, conflicts, no double posting |
| Shipping/courier (optional) | Pickup/delivery tracking | Tenant zone settings, customer address privacy |
| Google Business/Search Console/analytics (optional) | Reviews, SEO, site performance | OAuth/scopes, tenant-specific tokens and cookie consent |
| Printer/scanner hardware | Label/A5/A4/thermal and USB/mobile scan | Tested model/driver list, no unsupported universal claim |

Use least-privilege service accounts and secrets managers. The founder retains domain, payment, hosting, email and GitHub ownership. No production secrets or private patient records in prompts, screenshots or logs.

---

## 15. User experience, responsiveness and accessibility

### 15.1 Design direction

- ERP: professional compact navy/rose-gold or tenant-configurable palette, high-contrast status indicators, branch switcher, global search (`Ctrl+K` where possible), notification bell, drawers for edits and split-screen POS.
- Storefront: premium editorial retail visual identity, modern product photography and useful animation, but no unlicensed imitation of competitors' protected assets. Real media only; no fabricated reviews or certifications.
- Vision ID: obvious **My Vision / My Purchases / My Family** navigation; secure status cards, next-step CTAs, easy switching with authorized relatives, consistent brand header/footer.
- Super Admin: separate restricted console, clear tenant status, subscription usage, security events, approval/risk warnings; no default clinical data previews.
- Tamil: when enabled, translate all navigational labels, validation, notifications and print content; ensure legibility and font embedding.

### 15.2 Responsive behavior matrix

| Experience | Desktop | Tablet | Phone |
|---|---|---|---|
| ERP | Sidebar + wide data table / split panes | Collapsed sidebar, priority columns | Drawer navigation, stacked cards, edit sheets, camera scanner |
| POS | Left product search + right order summary | Two-pane or toggled cart | Product and cart alternate views, sticky payable/Pay action, F9 enhancement not dependency |
| Rx / Eye Test | OD/OS side by side and tabs | Adaptive two columns | OD/OS tabs or stacked forms, persistent labels and validation |
| Frame/display management | Grid/planogram with filters | Scrollable slot matrix | Location→tray→slot guided scan and move workflow |
| Workshop/QC | Kanban stages + detail pane | Compact stage cards | Job checklist, photos, quick status and sign-off |
| Website | Rich images/filters, keyboard navigation | Filter drawer / responsive gallery | Bottom actions, concise lens steps, readable product options |
| Vision ID account | Left account navigation + details | Collapsible navigation | Single-column cards and labeled bottom/side account navigation |
| CMS/Studio | Editor + live preview | Toggle preview/editor | Structured edit forms; publish confirmation, preview in separate view |
| Super Admin | Tables, tenant diagnostics | Condensed table | Readable summary and approval work queues; block unsafe bulk action on narrow layout if needed |


- **NFR-UX-001** Target WCAG 2.2 AA on primary journeys: keyboard, screen-reader names, focus, contrast, captions, reduced motion, clear errors and accessible authentication.
- **NFR-UX-002** Touch targets and form controls usable with common Android/iOS browsers.
- **NFR-UX-003** Print rendering tested with correct orientation, content wrapping and QR/barcode legibility.
- **NFR-UX-004** Design prototypes reviewed against specified screenshots and reference brand assets; tenant customization must not break accessibility.
- **NFR-UX-005** Safe empty/loading/error/offline states; no fake success or hidden blocking spinner.

### 15.3 Required screen design templates

Before coding a high-complexity screen, attach annotated desktop, tablet and phone layouts specifying fields, components, states, actions, errors and permission variants for: ERP dashboard, Daily Tasks, Customer 360, clinical exam/Rx, lens recommendation, product variant editor, stock/display slot assignment, optical POS/quotation, order/lab board/QC, finance and cash sessions, Website/Clinic Studio, public home/product/choose-lens/checkout, embedded Vision ID dashboard/family/Rx/order/payments and SaaS Super Admin.

---

## 16. Non-functional requirements and launch test objectives

These are **targets to be demonstrated in staging**, not claims of achieved performance or an unconditional SLA.

| ID | Area | Requirement and evidence |
|---|---|---|
| NFR-001 | Availability | Proposed 99.9% monthly service objective **after** production architecture and budget approval; monitored uptime and incident log |
| NFR-002 | Performance | Define load profile; preliminary target p95 standard authenticated reads ≤2.5 s under agreed representative network/workload; no checkout payment time guarantee controlled by third party |
| NFR-003 | Scalability | Load-test ≥100 synthetic organizations, multiple branches and concurrent users; measure DB locks, webhook queues and cost, then set saleable capacity |
| NFR-004 | Data consistency | Atomic/serializable or equivalent controls on inventory, appointments, invoice numbers, payments, points; replay tests |
| NFR-005 | Recoverability | Scheduled backups, retained versions and **tested** tenant-aware restore; proposed RPO ≤1 h / RTO ≤4 h subject to hosting plan and validation |
| NFR-006 | Security | RLS/grants/storage tests for every exposed tenant table and object; no anonymous privileged function; no cross-tenant API access |
| NFR-007 | Privacy | Purpose-based collection, channel consent, retention schedules, export/correction/closure, least-privilege document access |
| NFR-008 | Observability | Metrics/logs/traces, correlation IDs, payment/queue/job monitoring, tenant-aware error alerts without sensitive data leakage |
| NFR-009 | Accessibility | WCAG 2.2 AA target with automated and manual screen reader/keyboard testing |
| NFR-010 | Localization | English plus approved Tamil coverage for UI, messages and PDFs if in GA; timezone/number/currency date formatting |
| NFR-011 | Compatibility | Current Chrome, Edge, Safari, Firefox; Android/iOS phones, tablets and desktop; supported printer/scanner test matrix |
| NFR-012 | Deployment | Reproducible pinned builds, CI checks, isolated dev/staging/prod, rollback and secrets rotation runbooks |
| NFR-013 | Maintenance | Versioned APIs, migrations/backfills, changelog and backward compatibility strategy for tenant configuration |
| NFR-014 | Auditability | Who/what/when/why evidence for clinical, refund, tax, payroll, access and tenant administration |
| NFR-015 | Offline safety | Pending vs confirmed status unambiguous; deterministic reconciliation and duplicate/stock conflict tests |
| NFR-016 | Document fidelity | Generated PDF, browser print and actual device output validated for every required template |
| NFR-017 | Resilience | Provider outages, retries, out-of-order webhooks and email/SMS failure have observable fallback and no inconsistent financial/clinical state |
| NFR-018 | Portability | Tenant data export plus documentation and account termination process, subject to applicable retention duties |

### 16.1 Security and privacy threat review

Release-blocking scenarios: horizontal tenant data exposure; branch privilege bypass; unauthorized Rx verification; guessed patient PDF URLs; Vision ID account takeover or unsafe family sharing; staff activation without approval; expired JWT retaining sensitive access; `SECURITY DEFINER` and view bypass; service-role leaking into client; webhook spoof/replay; race in sale/stock/appointment; incorrect refund authority; missing audit; unapproved bulk marketing; sensitive data in CDN, browser cache, offline device, screenshots or support logs.


- **SEC-001** Threat model and privacy data map documented.
- **SEC-002** Every database grant, RLS policy, view, function, storage bucket/path and API tested for authorized/denied roles.
- **SEC-003** Private clinical records encrypted in transit/at rest through approved infrastructure; sensitive fields/files additionally protected according to threat model.
- **SEC-004** Signed short-lived document URLs only after object-level authorization.
- **SEC-005** MFA, least-privilege support access and privileged activity review.
- **SEC-006** Secret rotation, supply-chain checks and dependency vulnerability management.
- **SEC-007** Rate limits and antifraud for OTP, customer linking, search, checkout and uploads.
- **SEC-008** Secure media validation, malware/content checks where feasible and no direct executable uploads.
- **SEC-009** Separate staging from real production records; synthetic test data only.
- **SEC-010** Penetration test and independent security acceptance before broad commercial use.

### 16.2 Legal and clinical responsibility

- India DPDP Act/Rules have staged commencement. The platform needs privacy notice, informed purpose-specific consent where required, access/correction/export/erasure procedures subject to retention, breach handling, processing contracts, grievance contacts and regulator-ready documentation. Legal counsel must confirm current obligations and roles of SaaS provider versus optical retailer.
- Clinical outputs and patient-uploaded files require an optometrist-defined standard of care, approval policy and professional liability review. The product is operational support, **not** an automated medical diagnosis.
- GST classification, HSN/SAC, invoice disclosures, credit/refund and GSTR outputs must be validated by an Indian tax professional using effective notifications; no asserted tax certification.
- Policies and sales contracts must cover prescription fulfilment, custom-lens returns, warranties, online privacy, marketing consent, terms, acceptable use, data processing, support access, incident response and payment disclosures.

---

## 17. Exhaustive source-scope traceability

**Interpretation:** The following registers prove that every previously named module and screen has a home in this PRD. A row means **required scope**, not implemented functionality. The AI developer must expand each row into stories with field-level tests and attach evidence before marking it done.

### 17.1 All 28 original development modules

| Original module | Mapped PRD areas | Full-GA acceptance example |
|---|---|---|
| M01 Foundation & infrastructure | §2, §14, §16 | Four app builds, shared packages, CI and staging work |
| M02 Database schema & RLS | §2, §14, §16 | Table grants/RLS and tenant reference tests pass |
| M03 Authentication & RBAC | §3 | Staff pending/approved/revoked; customer isolation passes |
| M04 ERP shell / navigation | §15, §17.2 | Branch selector, Ctrl+K, responsive scanner work |
| M05 Dashboard | §10, §17.2 | KPI values reconcile, drill-down filters work |
| M06 Customer CRM | §4 | Vision ID, Customer 360, duplicate/merge audit |
| M07 Family management | §4, §12 | Minor guardian/adult consent and revocation tests |
| M08 Appointments, eye tests | §5 | Slot collision and clinician finalization tested |
| M09 Prescriptions and OCR | §5 | OD/OS, verification, versioning, A5 private print |
| M10 Frame catalogue | §6 | Brand/model/color/size variants, price and barcode |
| M11 Lens/contact lens catalogues | §5–6 | Design/index/coatings/power grid and price rules |
| M12 Inventory & stock | §6 | Reserved vs available, transfers, counts, scans |
| M13 Quotations | §7 | Draft/approval/share and no duplicate conversion |
| M14 Optical POS | §7 | Frame/lens bundles, split payment, GST, F9 |
| M15 Orders and fulfilment | §7 | Separate state machines and full-paid/QC release gate |
| M16 Lab and workshop | §8 | External lab dispatch, printed jobs, configurable QC |
| M17 Repairs | §8, §12 | Intake photo, estimate, proof-of-fix, portal tracking |
| M18 Procurement and suppliers | §6 | PO/GRN/returns/reorder with stock ledger |
| M19 Finance, GST and payroll | §9 | Double-entry balance, accountant-reviewed invoices/payroll |
| M20 Staff, attendance and leave | §9 | Approval, tasks, clock/leave and payroll links |
| M21 CRM communications | §10 | Consent, templates, click-open and provider distinctions |
| M22 Loyalty/referrals/offers | §10 | Earn/redeem/reverse, fraud/idempotency rules |
| M23 Reports and analytics | §10 | Branch, financial, website, stock and export |
| M24 Website CMS | §11 | All 17 Website Studio controls and Clinic Studio |
| M25 Public website | §11 | All 27 pages, lens configurator, checkout, PWA |
| M26 Customer Portal | **§12 inside storefront** | All 13 `/account/*` sections; no separate app |
| M27 Print system | §13 | A5/A4/thermal/label samples physically pass |
| M28 PWA, push, offline | §13 | Reconnect/duplicate/conflict/device tests pass |

**Additions beyond original modules:** SaaS tenant/plan/domain/entitlement/billing/control plane (§2); Clinic Studio (§11); detailed 38-screen map including Visual Display, QC, Dispensing, Daily Tasks, Automation, Security Center and Live Testing (§17.2); and 13 integrated account sections (§12).

### 17.2 All 38 ERP navigation screens (route/owner/test map)

The implementation may keep drawers/modals inside routes; every named screen must be discoverable through permission-appropriate ERP navigation or documented equivalent. Suggested routes below are not existing-code claims.

| # | ERP screen | Suggested route / owner | Acceptance code |
|---|---|---|---|
| 01 | Dashboard | `/erp/dashboard` · REPORT | KPIs reconcile and filter by branch |
| 02 | Daily Tasks | `/erp/tasks` · PEOPLE | Create/assign/complete with audit |
| 03 | Appointment Management | `/erp/appointments` · CLN | Booking website API; no double booking |
| 04 | Customer 360 | `/erp/customers` · CRM | Vision ID, tabs, merge, consent |
| 05 | Eye Test | `/erp/eye-tests` · CLN | Forms, clinician and history |
| 06 | Prescription | `/erp/prescriptions` · CLN | Verification and version/A5 PDF |
| 07 | Lens Recommendation | `/erp/lens-recommendations` · CLN | Explainable and clinician reviewed |
| 08 | Optical Measurements | `/erp/measurements` · CLN | PD/heights with linked Rx/order |
| 09 | Optical POS | `/erp/pos` · SALE | Frame+lens, discounts, split payments |
| 10 | Orders | `/erp/orders` · ORDER | Website source/address/payment and timelines |
| 11 | Payments & Invoices | `/erp/payments` · FIN | Allocations, receipts, refund control |
| 12 | Frame Inventory | `/erp/frames` · CAT | Model/color/size and barcode |
| 13 | Sunglasses | `/erp/sunglasses` · CAT | Sunglasses variants/pricing/stock |
| 14 | General Products | `/erp/products` · CAT | Accessories/services and catalogue |
| 15 | Lens Catalogue | `/erp/lenses` · CAT | Design/index/coating matrix |
| 16 | Lens Stock | `/erp/lens-stock` · INV | Exact Rx/power grid, expiry |
| 17 | Stock Balances | `/erp/stock-balances` · INV | Branch/location/reserved breakdown |
| 18 | Stock Ledger | `/erp/stock-ledger` · INV | Every movement traceable |
| 19 | Visual Display Management | `/erp/displays` · DISP | Hierarchy, slots, scan and no double-count |
| 20 | Transfers | `/erp/transfers` · INV | Dispatch/receive/reconcile state |
| 21 | Workshop & Lab | `/erp/workshop` · LAB | Job board, external lab and print |
| 22 | Quality Control | `/erp/qc` · LAB | Failed QC → documented rework |
| 23 | Dispensing | `/erp/dispensing` · LAB | Paid + QC + sign-off release gate |
| 24 | Repairs | `/erp/repairs` · REPAIR | Intake/fix photos and portal status |
| 25 | Procurement | `/erp/procurement` · PROC | Purchase request/PO/GRN/returns |
| 26 | Supplier Management | `/erp/suppliers` · PROC | Supplier contacts, balances and history |
| 27 | Finance & Approvals | `/erp/finance` · FIN | Expense/refund approval, journals |
| 28 | Cash Sessions | `/erp/cash-sessions` · FIN | Open/close/variance and branch |
| 29 | Staff Operations | `/erp/staff` · PEOPLE | Attendance, leave, tasks, payroll |
| 30 | Communications | `/erp/communications` · COMMS | Consent templates, dispatch logs |
| 31 | Reports | `/erp/reports` · REPORT | Cross-module exports and accurate filters |
| 32 | Automation Center | `/erp/automations` · COMMS | Job/run/exception control |
| 33 | Advanced Analytics | `/erp/analytics` · REPORT | Branch/stock/CLV/forecast explanation |
| 34 | Audit Log | `/erp/audit` · AUTH | Tamper-aware privileged action trace |
| 35 | Staff Access/RBAC | `/erp/access` · AUTH | Owner-approved pending user flow |
| 36 | Billing & Tax | `/erp/billing-tax` · FIN | Tenant retailer GST and invoice sequences |
| 37 | Security Center | `/erp/security` · SEC | Checks, privilege review, diagnostic warnings |
| 38 | Live Testing | `/erp/live-testing` · SEC | Read-only diagnostics; no risky prod mutation |

### 17.3 Integrated website, portal and studio completeness

- **Public pages:** W01–W27 are exhaustively enumerated in §11.3.
- **Website Studio:** CMS-01–CMS-17 are exhaustively enumerated in §11.2; CMS-18–CMS-21 cover Clinic Studio and quality of publishing.
- **Vision ID account:** P01–P13 are exhaustively enumerated in §12, implemented as private routes within the tenant storefront.
- **Website ↔ ERP integration:** customer signup/linking/consent (§3–4, §12); appointment availability and history (§5, §11–12); product/branch stock and pricing (§6, §11); online Rx/order/address/payment and click-collect (§5, §7, §11–12); repair photos/status/warranty (§8, §12); family/loyalty/referrals/reminders (§4, §10, §12). Single source of truth across each flow (§14).
- **Platform owner control plane:** trial/signup, tenant/branch/seat/feature plans, subscriptions, billing, support, metering, domains, export/delete, observability and dunning (§2), beyond the ERP's retailer billing screen.

---

## 18. End-to-end user acceptance scenarios

Every journey is tested with a real browser/device on disposable staging data, explicit role identities and evidence. Passing happy-path UI tests alone is insufficient.

| ID | Scenario | Required proof |
|---|---|---|
| UAT-01 | New tenant self-registers and configures two branches | Subscription, domain, entitlements, isolated ERP/storefront work |
| UAT-02 | Staff applies then owner approves; owner later revokes | Pending blocked, approved rights scoped, revoked token denied |
| UAT-03 | New customer is created in branch East, visits branch West | Same Vision ID; customer shared within tenant, stock/transactions branch-specific |
| UAT-04 | Customer and guardian link accounts | Proof-based linking; minor access controlled; adult access revoked immediately |
| UAT-05 | Website books a busy optometrist slot concurrently | Exactly one confirmed booking for the last slot; clear loser error |
| UAT-06 | Staff uploads blurry prescription OCR | Draft only; errors flagged; verified Rx requires clinician sign-off |
| UAT-07 | Prescribing optometrist corrects an issued Rx | New version; prior order snapshot preserved; verification audit present |
| UAT-08 | Frame model has multiple colours and sizes | Unique SKUs/stock/website availability per variant |
| UAT-09 | Assign a frame to display slot, sell it, scan stock | Total stock not doubled; display slot and ledger reconcile |
| UAT-10 | Lens stock unavailable locally but exists at other branch | Exact-match alternatives surfaced; approved transfer and lead time |
| UAT-11 | Complex progressive order and deposit | Validated fitting/measurements, itemized price, ordered lab job and outstanding balance |
| UAT-12 | External lab fails QC and remakes a lens | Failed QC logged, rework tracked; pickup remains blocked |
| UAT-13 | Customer completes balance payment then collects | Settled payment, passed QC, sign-off, tax/receipt and warranty visible |
| UAT-14 | Same Razorpay webhook arrives five times | One payment allocation, one invoice/order transition, no duplicate stock movement |
| UAT-15 | Customer buys online using saved verified Rx | Server validates stock/price/Rx; ERP order source online and address accurate |
| UAT-16 | Customer opens storefront `/account` | Full orders (online/store), private Rx PDF, booking, family, repairs, payments |
| UAT-17 | A different account guesses another prescription file ID | 403/404; no PDF/object metadata leakage |
| UAT-18 | Repair intake with image, estimate, proof-of-fix | Full staff/portal timeline and printable slip |
| UAT-19 | Cash-only offline sale reconnects amid stock conflict | Manual reconciliation, no double invoice/payment, visible pending state |
| UAT-20 | Branch cashier attempts privileged refund and Rx approval | Denied at API/DB and audited |
| UAT-21 | Two tenants use the same customer phone and product SKU | No cross-tenant identity, pricing, file or order exposure |
| UAT-22 | SaaS subscriber misses renewal | Dunning and entitlement grace/suspension logic as approved; no data loss |
| UAT-23 | Admin prints all mandatory document types | Actual A5/A4/thermal/label output readable, tax/clinical fields correct |
| UAT-24 | Backup/restore and one tenant data export | Verified recovery and portability without leaking other tenants |
| UAT-25 | GST sample orders and returns verified by accountant | Correct classification and journal/tax/credit note reconciliation |
| UAT-26 | Optometrist reviews atypical high-power/ADD/prism/contact case | Clear warnings, safe override/blocks and explainable recommendations |
| UAT-27 | Tamil and English device test | Site, ERP, portal, push templates and PDFs covered per approved localization policy |
| UAT-28 | Full permission/action matrix on mobile/tablet/desktop | Focus, navigation, scanners, responsive components and error states work |

---

## 19. Build sequence, governance and release gates

**Implementation phases are dependencies, not scope reductions.** The founder may run an internal pilot before every feature is finished, but the product must not be described or sold as full-featured GA until the complete accepted scope is delivered.

| Milestone | Deliverables | Exit gate |
|---|---|---|
| G0 Requirements & code audit | This PRD approved, UI inventory, schema, risk register, existing code/IP/migration audit | Every scope ID assigned, owner sign-off |
| G1 Foundation & isolation | Monorepo, apps, auth, RLS/storage, CI/staging, audit baseline | Two-tenant adversarial tests pass |
| G2 SaaS control plane | Signup, domains, plans, subscriptions, entitlements, support | Trial→paid→failed→resume tested and billed correctly |
| G3 CRM & clinical | Customer 360, Vision ID/family, appointments, exams, Rx/OCR | Qualified optometrist signs clinical test pack |
| G4 Catalogue, LPIMS, stock/display | Variants, matrices, stock, physical display, supplier/PO/GRN | Quantity conservation and race tests pass |
| G5 Sales, lab & finance | POS/quotes/orders/payment, external lab/QC, repairs, tax, ledgers, payroll | End-to-end cash/card/split/refund/credit + accountant sign-off |
| G6 Public storefront & embedded Vision ID | 27 pages, 8-step configurator, all 13 `/account` sections, 17 CMS controls + Clinic Studio | Online booking/checkout/Rx/document links and cross-tenant deny tested |
| G7 Engagement & offline | Communications, loyalty, notifications, analytics, reports, prints and PWA/offline | Provider, device, PDF, reconnection, consent tests pass |
| G8 Pilot + GA certification | Two-branch controlled pilot, external review, production monitoring/support, backups | Security, legal, clinical, accountant, staff UAT and founder acceptance certificates |

### 19.1 AI developer work contract

For each bounded issue/story, the developer must provide: requirement IDs, design/API/data contract, threat/clinical/tax checks as applicable, migrations and rollback, implementation, unit/integration/RLS tests, Playwright UAT, screenshots for desktop/tablet/phone, real print/device evidence if relevant, passing commands and CI link, updated documentation, known limitations and next dependency. No ticket can be closed on generated code alone.

### 19.2 Definition of Done (DoD)

1. Requirement linked to original source, approved UI and explicit positive/negative tests.
2. Real authorized database path implemented, with no fake business records or hardcoded store identity.
3. Enforced tenant/branch/role/patient ownership in API, database and storage as relevant.
4. Input validation, errors, empty/loading/offline states and event idempotency completed.
5. Tests and static checks pass; peer reviewer inspects security, concurrency and data migrations.
6. Mobile/tablet/desktop tested; keyboard/accessibility and localization policy met.
7. Clinical/payment/tax/accounting specialist approval obtained for safety-sensitive stories.
8. Product owner approves actual staging demonstration and traceability row.
9. Observability, runbooks, support notes, backups and rollback documented.

### 19.3 Production readiness / launch blocker list

No launch with unresolved cross-tenant leakage, privilege escalation, bypassed Rx verification, unbalanced ledger, incorrect effective tax calculation, duplicate payments/orders, unreconciled inventory race, untested backups, public patient documents, missing required consent, faulty printer output for statutory/clinical documents, or an undocumented inability to fulfill the advertised plan. Remove “production-ready” labels until independently verified in a real staging deployment.

---

## 20. Open decisions requiring founder / specialist sign-off

| ID | Decision | Proposed direction and owner |
|---|---|---|
| D01 | Prescription expiry | Clinician-defined tenant configurable review/expired thresholds; resolve contradictory historical 1-year vs 2-year guidance (Optometrist) |
| D02 | ADD age warning and lens type | Configurable warning around age 37, not categorical prohibition; account for SV near prescriptions (Optometrist) |
| D03 | Accepted Rx parameter ranges and steps | Configurable by product/manufacturer and optometrist with atypical-case review (Optometrist) |
| D04 | Contact lens prescriptions/reorders | Require fit and parameter verification; define exceptions and renewal cadence (Optometrist) |
| D05 | Clinical content and online Vision Check | Exact disclaimers, claims review, referral behavior (Optometrist/legal) |
| D06 | India GST product/rate matrix | Effective-dated HSN/SAC/CGST-SGST-IGST; accountant confirmation (CA) |
| D07 | Legal entity and SaaS subscription pricing | Business registration, contracts, plan dimensions, price tests (Founder/CA/legal) |
| D08 | Retail merchant of record and Razorpay model | Each tenant's merchant account vs platform collection arrangement and settlement/legal duties (Founder/legal/provider) |
| D09 | Delivery/return/remake policy | Chennai defaults for reference tenant, other tenants self-configure (Founder/legal) |
| D10 | Languages at commercial GA | Confirm English/Tamil scope, text, receipts, messages, accessibility (Founder) |
| D11 | Offline capabilities | Cash-only, cached inventory, queue limits, allowed documents and conflict policy (Operations/security) |
| D12 | Data retention and deletion | Retention by clinical, tax, HR and marketing purpose, backup lifecycle (Legal/privacy) |
| D13 | Domain and website configuration | SaaS subdomains, custom domain DNS/SSL, storefront studio permissions (Founder/engineering) |
| D14 | SaaS plan limits and overages | Branches, seats, storage, messages, transaction volume; rate and billing period (Founder) |
| D15 | External-lab promises on public website | Truthful lab workflow/photography, no in-house edging claim by reference tenant (Founder) |
| D16 | Device model certification | Physical A5/A4/thermal/50×25 labels/scanners to verify (Operations) |
| D17 | Personal data and medical record processor roles | India DPDP contract, notices, consent, international vendor evaluation (Legal) |
| D18 | Reuse existing PowerOS source | Audit licenses/IP, dependency security, Supabase migration drift and unverified functionality before porting (Engineering) |
| D19 | Pilot vs paid GA | Decide restricted pilot disclosures and complete-GA release checklist without feature omission (Founder) |

---

## 21. Implementation artifacts required after PRD approval

This document describes **what** must be built. Separate developer artifacts must define detailed **how** and become traceable to these IDs:

1. Figma-ready desktop/tablet/mobile wireframes for all 38 ERP screens, 27 public pages, 13 account sections, 17 Studio controls, Clinic Studio, Super Admin and marketing website.
2. Permissions matrix with per-action Role × Tenant × Branch × Patient access and all failed/denied test identities.
3. Versioned normalized SQL design, ERD, migrations, indexes, RLS/grants, storage rules, data retention and import/export mappings.
4. Complete OpenAPI contracts and webhook/event schemas, including request examples, validation errors, idempotency and authorization.
5. Clinical form dictionary and signed optometrist-approved Rx validation specification with unit/normalization edge cases.
6. Tax rule and finance journal fixture set signed by accountant, including invoice/credit samples and GST report mapping.
7. Print template design pack (A5 landscape, A4, thermal, 50 × 25 mm) and certified device test sheet.
8. Payment provider sandbox plan, test merchant model and subscription lifecycle contract.
9. End-to-end Playwright paths, concurrency test harness, RLS/policy tests, backup/restore drills and load testing.
10. Tenant onboarding, sales/demo/support runbook; staff training; privacy and SaaS contract pack; production incident response.

---

## 22. Reference sources and validation notes (accessed 16 November 2026)

These external references inform implementation and risk controls. They do **not** substitute for professional legal, clinical or accounting approval. Requirements derived from founder-provided specification texts are documented in the source baseline above.

1. **Supabase Row Level Security documentation:** https://supabase.com/docs/guides/database/postgres/row-level-security — table grants, RLS, testing and exposed schema considerations.
2. **Supabase changelog:** https://supabase.com/changelog.md — current compatibility and breaking changes; CLI v3 affects development scripts.
3. **Supabase CLI v3 migration:** https://supabase.com/docs/guides/local-development/cli/migrating-to-v3 — verify commands/CI before using them.
4. **Next.js current installation/support documentation:** https://nextjs.org/docs/app/getting-started/installation and https://nextjs.org/support-policy — use supported current production framework and pinned dependency set.
5. **Razorpay Subscriptions:** https://razorpay.com/subscriptions/ — recurring billing capabilities; verify account and mandate eligibility.
6. **CBIC GST goods/services rates:** https://cbic-gst.gov.in/gst-goods-services-rates.html and **GST HSN search help:** https://tutorial.gst.gov.in/userguide/taxpayersdashboard/Search_HSN_SAC_Tax_Rates.htm — consult current effective notifications, classifications and accountant review.
7. **India DPDP Rules 2025 and notifications:** https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa and https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf — phased legal commencement.
8. **WCAG 2.2:** https://www.w3.org/TR/WCAG22/ — accessibility target.
9. **GS1 India:** https://www.gs1india.org/get-a-barcode — genuine GTIN registration distinct from internal barcode labels.

### Change log

| Version | Date | Description |
|---|---|---|
| 1.0 | 16 Nov 2026 | Consolidated commercial SaaS Master PRD: all 28 build modules, 38 ERP screens, 27 public pages, 17 Studio controls, 13 embedded Vision ID account sections, optical clinical/retail/lab/finance rules, tenant platform, security and release requirements |

---

**End of Master PRD v1.0 — Founder review required before the AI developer begins broad implementation.**
