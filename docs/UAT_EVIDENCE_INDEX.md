# UAT evidence index (UAT-01–UAT-28)

**Status:** `PENDING / NOT SIGNED`  
**Source:** PRD §18 end-to-end user acceptance scenarios. Companion gate evidence lives in `docs/G7_G8_CERTIFICATION_TEMPLATE.md`.

> No UAT row is recorded as passed. Every row requires disposable staging data, explicit role identities, browser/device evidence and a named verifier. “Result” remains `PENDING — NOT EXECUTED / NOT ACCEPTED` until actual artifacts are attached and reviewed.

## 1. Evidence index

| ID | Scenario (PRD §18) | Requirement traceability | Evidence File | Result | Verified By |
|---|---|---|---|---|---|
| **UAT-01** | New tenant self-registers and configures two branches | `PLAT-011`, `PLAT-012`, `PLAT-014`, `WEB-001` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-02** | Staff applies then owner approves; owner later revokes | `AUTH-003`, `AUTH-005`, `AUTH-006`, `AUTH-010` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-03** | New customer created in branch East, visits branch West | `CRM-001`, `CRM-003`, `INV-008`, `AUTH-005` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-04** | Customer and guardian link accounts | `AUTH-008`, `AUTH-009`, `CRM-008`, `PORT-003`, `PORT-004` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-05** | Website books a busy optometrist slot concurrently | `CLN-001`, `CLN-002`, `NFR-004`, `WEB-010` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-06** | Staff uploads blurry prescription OCR | `CLN-017`, `CRM-010`, `CLN-016`, `SEC-004` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-07** | Prescribing optometrist corrects an issued Rx | `CLN-018`, `CLN-016`, `NFR-014`, `ORDER-014` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-08** | Frame model has multiple colours and sizes | `CAT-002`–`CAT-004`, `CAT-010` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-09** | Assign a frame to display slot, sell it, scan stock | `DISP-003`–`DISP-006`, `INV-002`, `NFR-004` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-10** | Lens stock unavailable locally but exists at other branch | `CLN-026`, `INV-004`, `INV-008`, `CAT-008` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-11** | Complex progressive order and deposit | `CLN-014`, `CLN-027`, `SALE-007`, `ORDER-004`, `LAB-001` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-12** | External lab fails QC and remakes a lens | `LAB-003`, `LAB-005`, `LAB-006`, `ORDER-003` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-13** | Customer completes balance payment then collects | `ORDER-006`, `LAB-008`, `LAB-009`, `FIN-003`, `SALE-009` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-14** | Same Razorpay webhook arrives five times | `SALE-010`, `PLAT-017`, `ORDER-012`, `NFR-004`, `NFR-017` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-15** | Customer buys online using saved verified Rx | `WEB-007`, `WEB-009`, `PORT-005`, `ORDER-004` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-16** | Customer opens storefront `/account` | `PORT-001`–`PORT-010` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-17** | Different account guesses another prescription file ID | `SEC-004`, `DOC-17`, `WEB-017`, `PORT-006` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-18** | Repair intake with image, estimate, proof-of-fix | `REPAIR-001`–`REPAIR-005`, `REPAIR-008`, `PORT-005` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-19** | Cash-only offline sale reconnects amid stock conflict | `OFF-003`–`OFF-005`, `OFF-008`, `SALE-012`, `NFR-015` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-20** | Branch cashier attempts privileged refund and Rx approval | `AUTH-004`, `AUTH-005`, `FIN-012`, `CLN-016`, `NFR-014` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-21** | Two tenants use same customer phone and product SKU | `PLAT-002`, `CRM-001`, `CAT-004`, `SEC-002`, `NFR-006` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-22** | SaaS subscriber misses renewal | `PLAT-015`, `PLAT-016`, `NFR-017` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-23** | Admin prints all mandatory document types | `DOC-13`–`DOC-16`, `NFR-011`, `NFR-016` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-24** | Backup/restore and one tenant data export | `NFR-005`, `NFR-018`, `PLAT-006` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-25** | GST sample orders and returns verified by accountant | `FIN-001`–`FIN-005`, `FIN-015`, `D06` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-26** | Optometrist reviews atypical high-power/ADD/prism/contact case | `CLN-008`–`CLN-023`, `CLN-030`, `D01`–`D04` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-27** | Tamil and English device test | `NFR-010`, `NFR-011`, `COMMS-008`, `DOC-15`, `D10` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |
| **UAT-28** | Full permission/action matrix on mobile/tablet/desktop | `NFR-009`, `NFR-011`, `AUTH-004`, `DISP-006`, `DOC-16` | `PENDING` | `PENDING — NOT EXECUTED / NOT ACCEPTED` | `PENDING / NOT SIGNED` |

## 2. Required artifact naming convention

| Artifact | Expected filename pattern | Status |
|---|---|---|
| Browser/device recording + screenshots | `docs/reports/uat/UAT-NN_<role>_<device>.<ext>` | `PENDING` |
| API/DB/storage probe log | `docs/reports/uat/UAT-NN_<layer>_probe.log` | `PENDING` |
| Generated PDF / print sample | `docs/reports/uat/UAT-NN_<document>.pdf` or physical sample reference | `PENDING` |
| Specialist decision | Signed link to clinical/accountant/legal pack row | `PENDING / NOT SIGNED` |
| Reviewer identity and date | Recorded in the Result/Verified By cells after review | `PENDING / NOT SIGNED` |

## 3. Predecessor reports — not accepted UAT evidence

The following existing documents may be consulted as background, but none is an accepted per-row UAT result and none should be used to mark a row passed without explicit review and traceability:

| Document | Use | Status |
|---|---|---|
| `docs/ADVANCED_TEST_REPORT.md` | Prior broad scenario report | `NOT ACCEPTED AS UAT EVIDENCE WITHOUT REVIEW` |
| `docs/QA_EXECUTION_REPORT_2026-11-23.md` | Prior QA execution context | `NOT ACCEPTED AS UAT EVIDENCE WITHOUT REVIEW` |
| `docs/PILOT_TEST_WORKBOOK.md`, `docs/PILOT_TEST_ROUND2.md` | Pilot planning/results context | `NOT ACCEPTED AS UAT EVIDENCE WITHOUT REVIEW` |
| `docs/REGRESSION_TEST_REPORT.md` | Regression context | `NOT ACCEPTED AS UAT EVIDENCE WITHOUT REVIEW` |
| `docs/SECURITY_PENTEST_CHECKLIST.md` | Security checklist context; external pentest still pending | `PENDING / NOT SIGNED` |

## 4. Index acceptance

| Check | Status |
|---|---|
| All 28 UAT rows have attached artifacts with matching IDs | `PENDING / NOT SIGNED` |
| All rows have positive and denied-identity proof where applicable | `PENDING / NOT SIGNED` |
| All specialist rows (UAT-25, UAT-26, UAT-27, UAT-23) have relevant sign-off | `PENDING / NOT SIGNED` |
| Founder accepts staging demonstrations and closes the index | `PENDING / NOT SIGNED` |
