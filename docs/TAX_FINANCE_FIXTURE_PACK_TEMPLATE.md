# Tax and finance fixture pack template (India / GST)

**Status:** `PENDING / NOT SIGNED`  
**Owner:** qualified Indian GST/accounting professional (CA or equivalent).  
**Source:** PRD §9 (`FIN-001`–`FIN-015`), `PEOPLE-006`–`PEOPLE-009`, §16.2, §18 UAT-25, open decisions D06–D09.

> This is a fixture template. No tax rate, HSN/SAC code, statutory component, filing result or accountant approval is asserted here. All values marked `PENDING` must be supplied and signed by the qualified professional before launch.

## 1. Fixture conventions

- Use synthetic tenants, GSTINs, customers, employees and dates in an isolated staging database.
- Every tax rule is **effective-dated**; record the rule version used on each invoice, credit note and journal (`FIN-003`, `FIN-014`).
- Do not claim direct government filing unless an integration is actually implemented and accepted (`FIN-005`).
- Distinguish retail customer payments from SaaS subscription invoices, ledgers and webhooks (`PLAT-017`).

## 2. HSN / SAC and GST classification fixtures

| Fixture ID | Product / service category | HSN/SAC code | Tax determination rule | Place of supply | Expected tax split | Requirement IDs | Observed result | Status |
|---|---|---|---|---|---|---|---|---|
| **TF-01** | Prescription frames / spectacle lenses | `PENDING` | Effective-dated tenant tax profile; tax-inclusive/exclusive handling | `PENDING` | CGST+SGST / UTGST / IGST per approved matrix | `FIN-001`, `FIN-002`, `CAT-006`, D06 | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-02** | Sunglasses, contact lenses, accessories | `PENDING` | As above; batch/lot where applicable | `PENDING` | `PENDING` | `FIN-001`, `CAT-009`, `INV-007` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-03** | Optometry exam / dispensing or other service | `PENDING` | Service classification and place-of-supply evidence | `PENDING` | `PENDING` | `FIN-001`, `CLN-001` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-04** | Repair / remake / warranty service | `PENDING` | Chargeable vs warranty determination; credit/refund interaction | `PENDING` | `PENDING` | `FIN-002`, `REPAIR-007`, `ORDER-008` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-05** | Mixed bundle / line discounts / loyalty | `PENDING` | Deterministic line-level allocation and rounding policy | `PENDING` | `PENDING` | `SALE-003`, `SALE-008`, `FIN-002` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-06** | Special cases: exemptions, reverse charge, TDS/TCS, e-invoicing | `PENDING` | Configure only where legally applicable and tenant-eligible | `PENDING` | `PENDING` | `FIN-006`, D06 | `PENDING` | `PENDING / NOT SIGNED` |

## 3. Invoice and sequence fixtures

| Fixture ID | Scenario | Inputs | Expected output / invariant | Requirement IDs | Evidence file | Status |
|---|---|---|---|---|---|---|
| **TF-07** | Intra-state sale | Tenant/branch series, taxable value `PENDING`, approved tax rule version | Correct CGST+SGST/UTGST split, statutory disclosures, unique invoice number | `FIN-002`, `FIN-003`, `FIN-004`, `SALE-009` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-08** | Inter-state sale | Different state place-of-supply evidence | IGST applied per approved matrix; place of supply recorded | `FIN-002`, `FIN-003` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-09** | Tax-inclusive vs exclusive pricing | Same item under both tenant settings | Transparent tax calculation; no doubletax; rounding approved | `CAT-006`, `SALE-008` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-10** | Advance / deposit then balance | Split payments and advance receipt | Advance receipt and final invoice are distinct documents per approved rules; no duplicate revenue | `SALE-007`, `SALE-009`, `ORDER-006` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-11** | Concurrent numbering | Two branches creating invoices simultaneously | Unique sequence, no reuse, no silent edit after issue | `FIN-004`, `NFR-004` | `PENDING` | `PENDING / NOT SIGNED` |
| **TF-12** | Retry / webhook replay | Same provider event repeated | One allocation, one invoice transition, no duplicate stock movement | `SALE-010`, `UAT-14`, `NFR-004` | `PENDING` | `PENDING / NOT SIGNED` |

## 4. Credit note, refund and return fixtures

| Fixture ID | Scenario | Inputs | Expected output / invariant | Requirement IDs | Status |
|---|---|---|---|---|---|
| **TF-13** | Full return with credit note | Original invoice ID, reason, approved tax rule | Original reference retained; tax reversal approved; stock return reconciled | `FIN-002`, `FIN-003`, `ORDER-007` | `PENDING / NOT SIGNED` |
| **TF-14** | Partial return / remake | Line-level return, remake cost | Correct apportionment; no oversettlement; reason and approval audited | `ORDER-008`, `FIN-012` | `PENDING / NOT SIGNED` |
| **TF-15** | Refund authority boundaries | Cashier vs manager vs owner/accountant identities | Over-limit or unapproved refund denied at API/DB and audited | `AUTH-004`, `FIN-012`, UAT-20 | `PENDING / NOT SIGNED` |
| **TF-16** | Historical invoice correction attempt | Edit issued invoice tax/amount | Rejected; approved reversal/correction path only | `FIN-003`, `FIN-007`, `NFR-014` | `PENDING / NOT SIGNED` |

## 5. Journal, reconciliation and reporting fixtures

| Fixture ID | Scenario | Expected output / invariant | Requirement IDs | Status |
|---|---|---|---|---|
| **TF-17** | Sale + payment + GST posting | Balanced double-entry; tax payable and AR/settlement lines reconcile | `FIN-007`, `FIN-008` | `PENDING / NOT SIGNED` |
| **TF-18** | Supplier GRN, payable and purchase return | Accepted GRN drives stock; supplier document and ledger reconcile | `INV-006`, `FIN-008` | `PENDING / NOT SIGNED` |
| **TF-19** | Cash session discrepancy | Actual vs expected variance requires reason/approval; no silent edit | `FIN-009`, `SALE-011` | `PENDING / NOT SIGNED` |
| **TF-20** | Bank / provider reconciliation | Gateway fee, settlement and refund exceptions surfaced; no double posting | `FIN-010`, `ORDER-013` | `PENDING / NOT SIGNED` |
| **TF-21** | Trial balance / GSTR-supporting export | Balanced period; export fields and archival approved; no unsupported filing claim | `FIN-005`, `FIN-014`, `REPORT-003` | `PENDING / NOT SIGNED` |
| **TF-22** | Period lock and tenant/branch filter | Closed period rejects postings; export contains only authorized tenant data | `FIN-014`, `NFR-006` | `PENDING / NOT SIGNED` |

## 6. Payroll fixtures

| Fixture ID | Scenario | Inputs | Expected output / invariant | Requirement IDs | Status |
|---|---|---|---|---|---|
| **TF-23** | Approved payroll period | Synthetic attendance, leave, salary components | Approved calculations; private payslips; payroll lines balance | `PEOPLE-006`, `PEOPLE-007`, `FIN-008` | `PENDING / NOT SIGNED` |
| **TF-24** | Statutory components and employee tax | Rule set supplied by accountant/payroll specialist | No hardcoded generic formula; versioned calculation and approval | `PEOPLE-008`, D07 | `PENDING / NOT SIGNED` |
| **TF-25** | Payslip access | Owner, accountant, employee and unrelated staff identities | Only authorized viewer sees payslip; audit retained | `PEOPLE-006`, `AUTH-004`, `NFR-007` | `PENDING / NOT SIGNED` |
| **TF-26** | Payroll correction | Posted run amended after approval | Reversal/correction trail; no silent rewrite | `FIN-007`, `NFR-014` | `PENDING / NOT SIGNED` |

## 7. Open items and accountant sign-off

| ID | Open item | Owner | Status |
|---|---|---|---|
| **D06** | Effective-dated HSN/SAC, CGST/SGST/UTGST/IGST rate matrix and disclosures | CA / tax professional | `PENDING / NOT SIGNED` |
| **D07** | Legal entity and SaaS subscription pricing/tax treatment | Founder / CA / legal | `PENDING / NOT SIGNED` |
| **D08** | Retail merchant of record and Razorpay arrangement | Founder / legal / provider | `PENDING / NOT SIGNED` |
| **D09** | Delivery, return and remake policy | Founder / legal | `PENDING / NOT SIGNED` |

| Field | Value |
|---|---|
| Qualified professional name | `PENDING` |
| Registration number / firm | `PENDING` |
| Fixtures reviewed | `PENDING` |
| Decision | `PENDING / NOT SIGNED` — `ACCEPTED` / `ACCEPTED WITH CONDITIONS` / `REJECTED` |
| Required changes | `PENDING` |
| Signature | `NOT SIGNED` |
| Date | `PENDING` |
| Founder acceptance | `PENDING / NOT SIGNED` |
