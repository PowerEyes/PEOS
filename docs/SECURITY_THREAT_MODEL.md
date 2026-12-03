# PowerOS security threat model and privacy data map (template)

**Status:** `PENDING / NOT SIGNED`  
**Source:** PRD §2, §3, §4, §14, §16 and especially **§16.1 Security and privacy threat review**.  
**Scope:** ERP, storefront and embedded `/account/*`, SaaS control plane, marketing site, shared APIs, PostgreSQL/Storage, jobs, offline cache, audit/backup and third-party processors.

> This is a design template. It does **not** assert that controls are implemented, that encryption is configured, that staging is clean, or that a penetration test has been completed. Evidence must be attached per row before any status changes.

## 1. Assets and trust boundaries

| Boundary | Assets | Main trust assumption to test |
|---|---|---|
| Public storefront | Published catalogue, booking, checkout entry, public clinic content | Host/domain resolution reveals published tenant content only; no private file path or patient field leaks (`WEB-017`, `PLAT-004`) |
| Customer `/account/*` | Own orders, Rx PDFs, family delegation, bookings, payments | Session identity + verified patient/delegate scope on every request (`PORT-001`–`PORT-010`) |
| Tenant ERP | Customers, exams, Rx, stock, sales, finance, payroll, CMS | Active org → branch → role/permission → resource ownership rechecked server-side (`AUTH-005`) |
| SaaS control plane | Tenants, plans, usage, subscriptions, support grants | Platform admin has no routine clinical/financial read; impersonation is time-limited and auditable (`PLAT-008`, `PLAT-010`) |
| Data / storage layer | Tenant rows, private objects, views, RLS, grants, `SECURITY DEFINER` functions | Database and object policies deny foreign tenant/branch/patient access even if API is bypassed (`SEC-002`) |
| External services | Payment gateways, messaging, email, accounting adapters, analytics | Signed events, least privilege, consent, no sensitive health detail in provider payloads (`COMMS-005`, `PLAT-017`) |
| Client / device | Browser cache, IndexedDB offline cache, print queues, screenshots, support logs | Sensitive data minimized, encrypted where required, purged on revocation and never indexed (`OFF-003`, `NFR-015`) |

## 2. Threat scenarios from PRD §16.1

| ID | Threat scenario (§16.1) | Relevant requirement IDs | Target control / test | Evidence to attach | Status / open item |
|---|---|---|---|---|---|
| **PLAT-T01** | Horizontal tenant data exposure across API, DB, storage, export and backup | `PLAT-002`, `SEC-002`, `NFR-006`, UAT-21 | Two-tenant adversarial read/write/delete/download probe; RLS + storage-path deny; stale tenant switch rechecked | Cross-tenant probe log, policy dump, screenshots | `PENDING / NOT SIGNED` |
| **PLAT-T02** | Host header/domain resolves to wrong tenant or grants access | `PLAT-004`, `WEB-001`, `NFR-011` | Verified domain → org mapping; host header alone never authorizes | Domain verification and spoofed-host test | `PENDING / NOT SIGNED` |
| **PLAT-T03** | Service-role credential leaks into client/bundle/log or becomes generic bypass | `PLAT-010`, `SEC-006`, `SEC-009` | Server-only secret, bundle scan, exact-signature RPC allowlist, no anonymous privileged function | Bundle/log scan + grant audit | `PENDING / NOT SIGNED` |
| **PLAT-T04** | Support impersonation reads clinical/financial data without consent or audit | `PLAT-008`, `AUTH-010`, `NFR-014` | Time-limited authorization, visible indicator, reason, audit, clinical/financial write block | Break-glass test + audit rows | `PENDING / NOT SIGNED` |
| **PLAT-T05** | Suspension/pause leaves writable access or destroys retained records | `PLAT-007`, `PLAT-015`, `NFR-018` | Entitlement fail-closed for prohibited operations; data retention preserved | Lifecycle test + policy approval | `PENDING / NOT SIGNED` |
| **AUTH-T01** | Staff activates without owner/admin approval or rejected user retains access | `AUTH-003`, `AUTH-005`, UAT-02 | Pending/disabled state blocks ERP APIs until approval; revocation denies immediately | Identity-state transition log | `PENDING / NOT SIGNED` |
| **AUTH-T02** | Expired JWT / stale session retains sensitive access; multi-device revocation fails | `AUTH-006`, `SEC-005`, UAT-02 | Server recheck of active membership/permission; session inventory and reauth for privileged acts | Stale-token + second-session probe | `PENDING / NOT SIGNED` |
| **AUTH-T03** | Vision ID account takeover or unsafe family sharing | `AUTH-002`, `AUTH-008`, `AUTH-009`, `CRM-004`, `CRM-008` | Independent proof of existing identity, revocable adult delegation, guardian/minor review, failed link reveals nothing | Linking/revocation UAT evidence | `PENDING / NOT SIGNED` |
| **AUTH-T04** | Branch privilege bypass / out-of-scope branch data | `AUTH-004`, `AUTH-005`, UAT-03, UAT-20 | Branch membership checked on API and DB; cross-branch manager denied | Branch matrix from `docs/PERMISSIONS_MATRIX.md` | `PENDING / NOT SIGNED` |
| **AUTH-T05** | Weak MFA, OTP or recovery flow enables privileged access | `AUTH-001`, `AUTH-007`, `SEC-005`, `SEC-007` | MFA for privileged access, allowlisted recovery origins, rate limit/lockout, device listing | Provider config + adversarial OTP test | `PENDING / NOT SIGNED` |
| **SEC-T01** | `SECURITY DEFINER` function, view or grant bypasses RLS | `SEC-002`, `NFR-006` | `security_invoker` views, pinned `search_path`, exact grant allowlist, no catch-all `USING true` | `pnpm test:db` policy dump + review | `PENDING / NOT SIGNED` |
| **SEC-T02** | Guessed patient prescription file ID / signed URL exposure | `SEC-004`, `WEB-017`, `DOC-17`, UAT-17 | Object-level authorization before short-lived signed URL; 403/404 with no metadata leak | Guessed-ID probe + storage policy log | `PENDING / NOT SIGNED` |
| **SEC-T03** | Unauthorized Rx verification or unsafe automatic clinical override | `CLN-016`, `CLN-019`, `CLN-030`, UAT-06, UAT-07, UAT-26 | Clinician identity/credential, immutable verified version, documented override block/approval | Optometrist pack `PENDING / NOT SIGNED` | `PENDING / NOT SIGNED` |
| **SEC-T04** | Webhook spoof or replay creates duplicate payment/order/stock movement | `PLAT-015`, `PLAT-017`, UAT-14, `NFR-004`, `NFR-017` | Raw-body signature, timestamp/replay window, unique provider event id, idempotent allocation | Five-replay fixture + ledger/stock log | `PENDING / NOT SIGNED` |
| **SEC-T05** | Incorrect refund authority or edited financial history | `AUTH-004`, `FIN-012`, `NFR-014`, UAT-20 | Role/threshold approval at API and DB, immutable trail, reason and original payment link | Refund matrix + audit rows | `PENDING / NOT SIGNED` |
| **SEC-T06** | Sensitive data in CDN, browser cache, offline device, screenshot or support log | `SEC-004`, `SEC-009`, `OFF-003`, `NFR-007`, `NFR-015` | No-store headers for private docs, cache separation, revocation purge, redacted logs, no real PII in screenshots | Header/cache/probe evidence | `PENDING / NOT SIGNED` |
| **SEC-T07** | Secrets, dependencies or uploaded media introduce compromise | `SEC-006`, `SEC-008`, `NFR-012` | Secret rotation, dependency audit, content/type validation, no executable upload | Scan output + rotation record | `PENDING / NOT SIGNED` |
| **SEC-T08** | Missing audit hides clinical, tax, payroll, access or tenant-admin actions | `AUTH-010`, `NFR-014`, `SEC-001` | Tamper-evident event shape: tenant, actor, role, branch, entity, before/after redacted, correlation ID, reason, approval, source | Audit sample per sensitive action | `PENDING / NOT SIGNED` |
| **SEC-T09** | Unapproved bulk marketing or consent misuse | `COMMS-002`, `COMMS-004`, `COMMS-005`, `COMMS-007` | Channel/purpose opt-in, template approval, quiet hours, suppression, dedup, minimum-content messages | Consent + queue evidence | `PENDING / NOT SIGNED` |
| **SEC-T10** | Independent penetration test not completed / incorrectly claimed | `SEC-010`, `NFR-006`, G8 | External tester scope, findings, retest and security acceptance before broad use | Report + retest + acceptance: `PENDING / NOT SIGNED` | `PENDING / NOT SIGNED` |
| **NFR-T01** | Race in sale, stock or appointment creates oversell/double booking | `CLN-002`, `INV-003`, `ORDER-002`, `NFR-004`, UAT-05, UAT-09 | Atomic server-side slot/reservation locks, replay tests, movement ledger reconciliation | Concurrency test log | `PENDING / NOT SIGNED` |
| **NFR-T02** | Unavailable provider/out-of-order event leaves inconsistent financial/clinical state | `NFR-017`, `OFF-004`, `OFF-005`, UAT-19 | Durable queue, fallback state, deterministic reconciliation, no fabricated confirmed payment | Provider outage + reconnect log | `PENDING / NOT SIGNED` |
| **NFR-T03** | Staging contains real production patient/financial records | `SEC-009`, `NFR-007` | Synthetic-only fixtures; staging separate from production; access review | Fixture inventory + environment attestation | `PENDING / NOT SIGNED` |
| **NFR-T04** | Restore or export leaks another tenant's data | `NFR-005`, `NFR-018`, UAT-24 | Tenant-aware restore drill, export authorization, retention/legal hold review | Restore drill report | `PENDING / NOT SIGNED` |
| **NFR-T05** | Observability itself leaks sensitive fields | `NFR-008`, `SEC-006` | Correlation IDs and redaction rules; tenant-aware alerts without PII | Log sample review | `PENDING / NOT SIGNED` |

## 3. Privacy data map (to be completed with counsel and DPO-equivalent owner)

| Data class | Examples / requirement IDs | Purpose | Expected system of record | Access basis | Retention / deletion rule | Processors / transfer | Control evidence | Status |
|---|---|---|---|---|---|---|---|---|
| Identity & membership | Users, roles, branch membership, sessions (`AUTH-001`–`AUTH-007`) | Authentication, authorization, audit | Auth + identity tables | Employment/owner authorization | Defined by policy; revoke access promptly | Auth provider, email/SMS | Session + approval logs | `PENDING / NOT SIGNED` |
| Customer & family | Vision ID, contacts, addresses, consent, guardian evidence (`CRM-001`–`CRM-012`) | Care coordination, fulfilment, service messages | Tenant customer tables | Contract / purpose-specific consent | Policy + retention duties; merge history preserved | Messaging, email | Consent evidence + export test | `PENDING / NOT SIGNED` |
| Clinical & Rx | Exams, measurements, Rx versions, OCR drafts, scans, PDFs (`CLN-001`–`CLN-030`) | Professional eye-care records and dispensing | Clinical tables + private Storage | Treating clinician / authorized delegate | Clinician + legal retention policy | External lab only minimum necessary | Private-object + signed-URL test | `PENDING / NOT SIGNED` |
| Commerce & inventory | Variants, prices, stock movements, orders, reservations (`CAT-*`, `INV-*`, `ORDER-*`) | Fulfilment and accurate stock | ERP transactional tables | Role + branch | Business records policy | Payment, courier where enabled | Ledger reconciliation | `PENDING / NOT SIGNED` |
| Payment & tax | Intents, allocations, gateway events, invoices, credit notes (`FIN-001`–`FIN-015`) | Settlement, statutory records | Payment + finance tables | Finance role / approval | Statutory retention | Razorpay, accountant tools | Webhook replay + accountant review | `PENDING / NOT SIGNED` |
| Staff & payroll | Attendance, leave, salary components, payslips (`PEOPLE-001`–`PEOPLE-009`) | Employment administration | HR/payroll tables | Need-to-know; private payslips | Employment/statutory rules | Payroll provider if approved | Role matrix + accountant sign-off | `PENDING / NOT SIGNED` |
| Website & CMS | Themes, pages, published content, media (`WEB-*`, `CMS-*`) | Tenant-branded public information | CMS tables + derived public projection | CMS publish role | Version history policy | Hosting/CDN | Publish + domain test | `PENDING / NOT SIGNED` |
| Communications | Templates, consent, queue, history, push tokens (`COMMS-001`–`COMMS-010`) | Service and opted-in marketing | Communication tables + provider | Consent by channel/purpose | Suppression retained; tokens purged | WhatsApp/SMS/email/push vendors | Consent + dedup evidence | `PENDING / NOT SIGNED` |
| Audit, logs, backup | Audit events, error logs, backups, exports (`NFR-008`, `NFR-014`, `NFR-005`) | Accountability, recovery, support | Restricted service-side stores | Restricted role; redaction | Defined log/backup retention | Hosting/observability vendors | Redaction + restore drill | `PENDING / NOT SIGNED` |
| Offline cache | Cached stock, prices, customer context, queued cash-only sales (`OFF-001`–`OFF-010`) | Intermittent connectivity operations | Controlled device cache | Same permissions as online, rechecked on sync | Purge on revocation/expiry; conflict queue | None intended unless approved | Device + revocation test | `PENDING / NOT SIGNED` |

## 4. Open items

| ID | Open item | Owner | Status |
|---|---|---|---|
| O1 | Complete and approve the data map, legal basis, retention schedule and DPDP Act/Rules role split (platform vs retailer) | Legal/privacy adviser | `PENDING / NOT SIGNED` |
| O2 | Attach evidence for every RLS policy, grant, view, function, Storage path and API endpoint | Engineering / security lead | `PENDING / NOT SIGNED` |
| O3 | Confirm encryption in transit/at rest and additional protection for sensitive clinical fields/files | Engineering / security lead | `PENDING / NOT SIGNED` |
| O4 | Run independent penetration test, remediate and retest (`SEC-010`) | External tester / founder | `PENDING / NOT SIGNED` |
| O5 | Confirm staging contains synthetic data only and no production secrets in history/bundles/logs | Engineering | `PENDING / NOT SIGNED` |
| O6 | Approve third-party processor list, DPAs, data transfer and breach-handling contacts | Legal/privacy adviser | `PENDING / NOT SIGNED` |
| O7 | Approve offline cache contents, expiry and revocation purge policy (`OFF-003`, D11) | Operations / security / founder | `PENDING / NOT SIGNED` |

## 5. Sign-off

| Role | Name | Decision | Signature | Date |
|---|---|---|---|---|
| Founder / product owner | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
| Engineering / security lead | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
| Legal / privacy adviser | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
| Qualified optometrist (clinical rows only) | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
