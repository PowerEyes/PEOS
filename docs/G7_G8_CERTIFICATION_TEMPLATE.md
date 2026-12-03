# G7 / G8 gate certification template

**Status:** `NOT CERTIFIED / PENDING / NOT SIGNED`  
**Source:** PRD §19 gates **G7 Engagement & offline** and **G8 Pilot + GA certification**, §19.2 Definition of Done, §19.3 launch blockers, §16 and §18.

> This template does not certify either gate. No security, legal, clinical, accountant, device, penetration-test or founder acceptance is claimed. Every evidence row must be attached and every signatory must sign before the status can change.

## 1. Gate definitions (traceability)

| Gate | Required outcome | Requirement IDs | Current status |
|---|---|---|---|
| **G7 — Engagement & offline** | Communications, loyalty, notifications, analytics, reports, prints and PWA/offline proven on real devices/providers; consent, PDF, reconnection and conflict tests pass | `COMMS-001`–`COMMS-010`, `LOYAL-*`, `REPORT-001`–`REPORT-009`, `OFF-001`–`OFF-010`, `DOC-13`–`DOC-17`, `NFR-005`, `NFR-007`, `NFR-011`, `NFR-015`–`NFR-017`, UAT-19, UAT-22–24, UAT-27–28 | `PENDING / NOT SIGNED` |
| **G8 — Pilot + GA certification** | Two-branch controlled pilot, external review, production monitoring/support, backups, security/legal/clinical/accountant/staff UAT and founder acceptance certificates | G0–G7 closure, `SEC-001`–`SEC-010`, `NFR-001`–`NFR-018`, UAT-01–28, D01–D11 | `PENDING / NOT SIGNED` |

## 2. G7 evidence checklist

| ID | Evidence item | Required artifact / source | Requirement IDs | Result | Status |
|---|---|---|---|---|---|
| G7-E01 | Communication templates, consent, opt-out, suppression, queue/retry/dedup and provider delivery proof | `docs/SECURITY_THREAT_MODEL.md` §2 SEC-T09; provider + consent logs | `COMMS-001`–`COMMS-010` | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E02 | Loyalty, referral, coupon and reminder atomicity / no duplicate reward | Fixture + ledger log | `LOYAL-*`, `NFR-004` | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E03 | Analytics and reports reconcile; permissioned exports; no unsupported model claims | Report samples + export audit | `REPORT-001`–`REPORT-009` | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E04 | Real print/PDF/device certification completed | `docs/PRINT_DEVICE_CERTIFICATION_TEMPLATE.md` | `DOC-13`–`DOC-17`, `NFR-016`, UAT-23 | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E05 | PWA, offline cache, cash-only outage, reconnect conflict and revocation purge | Offline test log; UAT-19 | `OFF-001`–`OFF-010`, `NFR-015` | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E06 | Mobile / tablet / desktop permission matrix | `docs/PERMISSIONS_MATRIX.md`; UAT-28 | `NFR-011`, `AUTH-004` | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E07 | Tamil/English coverage per approved D10 policy | UAT-27 artifacts | `NFR-010`, D10 | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E08 | Backup/restore and tenant export drill | UAT-24 report | `NFR-005`, `NFR-018` | `PENDING` | `PENDING / NOT SIGNED` |
| G7-E09 | Observability, incident runbook, support notes and no sensitive logs | Redacted log samples + runbook | `NFR-008`, `SEC-006` | `PENDING` | `PENDING / NOT SIGNED` |

## 3. G8 evidence checklist

| ID | Evidence item | Required artifact / source | Requirement IDs | Result | Status |
|---|---|---|---|---|---|
| G8-E01 | G0–G6 gate closure with all traceability rows linked | `docs/PHASE7_GAP_CLOSURE_PLAN.md`; issue register | §19 gates | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E02 | Complete UAT index with evidence files, results and verifiers | `docs/UAT_EVIDENCE_INDEX.md` | UAT-01–28 | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E03 | Threat model, privacy data map, denied-identity and RLS/storage probes | `docs/SECURITY_THREAT_MODEL.md`, `docs/PERMISSIONS_MATRIX.md` | `SEC-001`–`SEC-009`, `NFR-006` | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E04 | Independent penetration test, findings, remediation and retest | External report — `PENDING` | `SEC-010` | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E05 | Optometrist-led clinical validation pack accepted | `docs/CLINICAL_VALIDATION_PACK_TEMPLATE.md` | `CLN-030`, D01–D05, UAT-26 | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E06 | Accountant-verified tax, invoice, credit note, journal and payroll fixtures | `docs/TAX_FINANCE_FIXTURE_PACK_TEMPLATE.md` | `FIN-015`, `PEOPLE-008`, D06–D08, UAT-25 | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E07 | Legal/privacy review: notices, consent, contracts, DPA, grievance, breach and liability | Legal memo — `PENDING` | §16.2, D05, D07–D09 | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E08 | Two-branch controlled pilot with staff acceptance and incident/outage log | Pilot report — `PENDING` | §19 G8 | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E09 | Production monitoring, support, rollback and secrets-rotation runbooks exercised | Runbook drill — `PENDING` | `NFR-008`, `NFR-012`, `NFR-017` | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E10 | Release-blocking checklist reviewed: no leakage, privilege escalation, bypassed Rx, unbalanced ledger, duplicate payment/order, untested restore, public patient document, faulty statutory print | Signed checklist — `PENDING` | §19.3 | `PENDING` | `PENDING / NOT SIGNED` |
| G8-E11 | Open decisions D01–D11 closed by named owners | Decision log — `PENDING` | §20 | `PENDING` | `PENDING / NOT SIGNED` |

## 4. Launch-blocker declaration

| Blocker category | Current declaration |
|---|---|
| Cross-tenant leakage / branch or role bypass | `PENDING / NOT VERIFIED` |
| Unverified Rx dispensed or unsafe clinical override | `PENDING / NOT VERIFIED` |
| Unbalanced ledger / incorrect effective tax / duplicate payment or order | `PENDING / NOT VERIFIED` |
| Unreconciled inventory race or faulty statutory/clinical print | `PENDING / NOT VERIFIED` |
| Untested tenant-aware restore / public patient document / missing consent | `PENDING / NOT VERIFIED` |
| Claim of full GA before complete accepted scope | `NOT ALLOWED` |

## 5. Certification statement (complete only when all evidence is signed)

> **Template text — not a certification:** “On the basis of the attached evidence, G7 / G8 is certified as accepted for the scope and date stated below.”  
> Scope/date: `PENDING` · Evidence set: `PENDING` · Certificate ID: `PENDING`.

## 6. Sign-off blocks

| Role | Name | Scope accepted | Decision | Signature | Date |
|---|---|---|---|---|---|
| Founder / product owner | `PENDING` | G7 / G8 | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
| Engineering / security lead | `PENDING` | Architecture, RLS/RBAC, CI, observability | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
| Qualified optometrist | `PENDING` | Clinical rules and validation pack | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
| Qualified accountant / tax professional | `PENDING` | GST, invoice, credit note, journal, payroll | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
| Legal / privacy adviser | `PENDING` | Contracts, DPDP/privacy, liability, policies | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
| External penetration tester | `PENDING` | Security test and retest | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
| Pilot staff representative | `PENDING` | Two-branch staff UAT | `PENDING / NOT SIGNED` | `NOT SIGNED` | `PENDING` |
