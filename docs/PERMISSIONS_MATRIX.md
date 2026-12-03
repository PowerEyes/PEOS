# PowerOS Role × Tenant × Branch × Patient/action permissions matrix (template)

**Status:** `PENDING / NOT SIGNED`  
**Source:** PRD §3.1–§3.3, §4, §12, §14.1, §16.1, §18; companion to `docs/SECURITY_THREAT_MODEL.md`.

> Template only. Every expectation below must be demonstrated with an explicit test identity at **API, database/RLS and storage** layers where applicable. No row is verified yet. Use synthetic fixtures only: Tenant A / Tenant B, Branch A-East / A-West / B-East, Patient A1 / A2 / B1.

## 1. Role scope matrix

| Role / identity | Tenant scope | Branch scope | Patient / record scope | Expected allowed actions | Expected denied actions | Requirement IDs | Status |
|---|---|---|---|---|---|---|---|
| SaaS Platform Admin | Platform registry only | None by default | No routine clinical access | Tenant lifecycle, plans, support queue; time-limited audited grant | Patient/Rx/finance reads without approved support grant; other tenants' routine data | `PLAT-008`, `PLAT-010`, `AUTH-004` | `PENDING / NOT SIGNED` |
| Tenant Owner | Tenant A only | All A branches | All A patients | Tenant administration, integrations, financial approvals, CMS publish, role grants | Tenant B data; platform plan changes; unverified Rx self-signing | `AUTH-004`, `CLN-016`, `FIN-012` | `PENDING / NOT SIGNED` |
| Tenant Admin | Tenant A only | Configured A branches | Configured clinical/financial records per explicit grant | Administrative functions per catalog | Clinical verification and financial approval unless explicitly granted | `AUTH-004`, settings `write_role` / `write_permission` | `PENDING / NOT SIGNED` |
| Multi-Store Manager | Tenant A only | Assigned A branches only | Patients/orders in assigned branches | Branch comparison, operations, approved approvals | Unassigned A branch, Tenant B, payroll unless granted | `AUTH-005`, UAT-03 | `PENDING / NOT SIGNED` |
| Branch Manager | Tenant A / A-East | A-East (+ explicit delegations) | A-East patients/orders | Branch ops, tasks, discount/refund within limit | Out-of-branch stock/patient, over-limit refund, Rx verify | `AUTH-004`, `SALE-006` | `PENDING / NOT SIGNED` |
| Optometrist | Tenant A / assigned branches | Scheduled or assigned branches | Exam/Rx patients under care | Exam finalize, Rx verify, versioned correction, clinical sign-off | Financial close, payroll, other tenant, unverified Rx dispense decision alone | `CLN-005`, `CLN-016`, `CLN-019` | `PENDING / NOT SIGNED` |
| Optician / Dispenser | Tenant A / assigned branches | Assigned branches | Patients with authorized, verified Rx | Measurements, QC, fitting, dispensing sign-off | Forge clinician verification; edit verified Rx; unverified release | `DISP-*`, `LAB-008`, `CLN-019` | `PENDING / NOT SIGNED` |
| Sales Staff | Tenant A / assigned branches | Assigned branches | Limited CRM buyer/wearer context | CRM (limited), quotation, POS, order tracking | Sensitive clinical edit, payroll, plan control, refund approval | `SALE-001`–`SALE-006` | `PENDING / NOT SIGNED` |
| Cashier | Tenant A / A-East | A-East only | No independent clinical scope | Payment collection, authorized POS, cash session | Privileged refund, Rx approval, stock adjustment, books edit | `AUTH-004`, `FIN-009`, UAT-20 | `PENDING / NOT SIGNED` |
| Stock / Procurement | Tenant A / assigned branches | Assigned branches | No patient clinical detail | Catalogue, stock, display, GRN, transfers, counts | Rx verification, invoice approval unless separately granted; cross-branch hidden stock | `CAT-012`, `INV-004`, `INV-008` | `PENDING / NOT SIGNED` |
| Lab / Workshop | Tenant A / assigned branches | Assigned branches | Minimum necessary Rx/measurements for assigned jobs | Assigned jobs, production, QC, proof photos | Unassigned job data, dispensing release, full patient portal access | `LAB-001`, `LAB-010`, `NFR-007` | `PENDING / NOT SIGNED` |
| Accountant | Tenant A (granted finance only) | Per grant | No clinical records by default | Finance, reconciliation, tax/payroll review, exports per grant | Rx content, payroll edits beyond grant, Tenant B | `FIN-015`, `PEOPLE-008` | `PENDING / NOT SIGNED` |
| Customer (Vision ID) | Tenant A storefront origin | Own/pickup branch only | Own patient records only | Own orders, Rx PDF, bookings, family, repairs, payments | Patient A2/B1 records, guessed object ID, staff route | `PORT-001`–`PORT-010`, UAT-16–17 | `PENDING / NOT SIGNED` |
| Guardian / delegate | Tenant A storefront origin | Not applicable | Only explicitly delegated minor/adult subject + permissions | Delegated actions while consent active | Expired/revoked delegation, adult record without current consent | `AUTH-008`, `CRM-008`, `PORT-004` | `PENDING / NOT SIGNED` |
| Unapproved staff applicant | Tenant A pending identity | None | None | Sign-in to pending state only | Any ERP API or data read | `AUTH-003`, UAT-02 | `PENDING / NOT SIGNED` |
| Revoked / deactivated user | Former Tenant A identity | None | None | Nothing | Any ERP/API/storage access; stale JWT must fail | `AUTH-006`, UAT-02 | `PENDING / NOT SIGNED` |
| Anonymous | No authenticated tenant | None | None | Published catalogue and approved public pages only | `/account/*`, private Rx, admin API, object IDs | `WEB-017`, `PORT-001`, `SEC-004` | `PENDING / NOT SIGNED` |

## 2. Denied-identity test rows

| Test ID | Test identity | Requested action / context | Expected result | Layer(s) to assert | Requirement IDs | Evidence file | Status |
|---|---|---|---|---|---|---|---|
| **PM-01** | Tenant A owner session | Read Tenant B customer, order, Rx, invoice and Storage object by guessed ID | Deny; no metadata leakage; audit event | API + RLS + Storage | `PLAT-002`, `SEC-002`, UAT-21 | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-02** | Tenant A branch manager | Read/write A-West patient or stock while assigned only A-East | Deny with scope error | API + RLS | `AUTH-005`, branch matrix | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-03** | Cashier A-East | Approve refund above limit and verify an Rx | Deny both; audited attempt | API + DB + UI | `AUTH-004`, `FIN-012`, UAT-20 | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-04** | Sales staff | Edit verified Rx values or finalize an exam | Deny; verified version unchanged | API + DB + audit | `CLN-016`, `CLN-018` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-05** | Optometrist without finance grant | Post journal, close cash session, view payroll | Deny | API + RLS | `AUTH-004`, `FIN-007`, `PEOPLE-006` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-06** | Pending staff applicant | Call any ERP API with pending identity | Deny; no role-derived data | API + RLS | `AUTH-003`, UAT-02 | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-07** | Revoked staff with previously issued JWT | Repeat sensitive read/write from two devices | Deny promptly; session inventory shows revoked | API + session store | `AUTH-006`, UAT-02 | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-08** | Platform admin without grant | Open Tenant A patient/Rx/finance screen or API | Deny; no default clinical preview | UI + API + audit | `PLAT-008`, `PLAT-010` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-09** | Customer A1 | Guess A2 prescription file ID or signed URL | 403/404; no PDF, filename or metadata; audit if required | Storage + signed URL | `SEC-004`, `DOC-17`, UAT-17 | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-10** | Guest / anonymous | Request `/account/*`, private Rx PDF or platform API | Deny/redirect to authentication; no cache entry | Route + API + CDN headers | `PORT-001`, `WEB-017` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-11** | Former guardian/delegate | Access adult patient record after revocation or expiry | Deny immediately; delegation audit retained | API + RLS | `AUTH-008`, `CRM-008`, `PORT-004` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-12** | Client request with service-role secret attempt | Call service/scheduler-only RPC or bypass org context | Deny; secret absent from bundles/logs; exact grant allowlist holds | API + grants + bundle scan | `PLAT-010`, `SEC-006`, `SEC-002` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-13** | Tenant A user with modified client role claim | Send edited role/org payload to privileged endpoint | Deny; server derives identity/org from verified context | API + DB | `AUTH-005`, `NFR-006` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-14** | Tenant A user switching to Tenant B context | Reuse cached patient record after tenant switch | No stale record visible; cache cleared/re-keyed | Browser + API | `PLAT-005`, `OFF-003` | `PENDING` | `PENDING / NOT SIGNED` |
| **PM-15** | Offline device after revocation | Reconnect and replay queued privileged action | Deny/reconcile; no privileged write applied | Offline queue + API | `OFF-003`, `OFF-009`, `NFR-015` | `PENDING` | `PENDING / NOT SIGNED` |

## 3. Completion checklist

| Check | Evidence required | Status |
|---|---|---|
| Every role/action cell has an explicit positive and denied test identity | Test log with identity, tenant, branch, patient and request ID | `PENDING / NOT SIGNED` |
| API, RLS/grant and Storage layers agree on each decision | Policy dump + matched probe rows | `PENDING / NOT SIGNED` |
| Mobile / tablet / desktop behavior matches matrix | UAT-28 screenshots and interaction log | `PENDING / NOT SIGNED` |
| Audited denials contain actor, role, tenant, branch, action and reason | Audit sample | `PENDING / NOT SIGNED` |
| Founder / security lead acceptance | Signed approval | `PENDING / NOT SIGNED` |
