# Clinical validation pack template — optometrist-led

**Status:** `PENDING / NOT SIGNED`  
**Owner:** qualified optometrist nominated by the tenant / founder.  
**Source:** PRD §5 (`CLN-001`–`CLN-030`), §16.2, §18 (UAT-06, UAT-07, UAT-11, UAT-26), open decisions D01–D05.

> This pack is a test template, **not** clinical approval, a medical-device claim, or evidence that any scenario was executed. All observed results and signatures stay `PENDING / NOT SIGNED` until the named optometrist records them.

## 1. Validation rules

- Use synthetic patient records and clinician identities in staging; no real patient data in screenshots, logs or attachments.
- Bounds, warning thresholds, lens compatibility and overrides must come from the optometrist-approved configuration, not an assumed universal constant.
- Every Rx is either `draft`, `awaiting_verification`, `verified`, `rejected` or `superseded`; only an authorized optometrist can verify (`CLN-016`).
- A warning must be explainable; a block must identify the clinical policy that caused it; an override must capture reason, identity, timestamp and audit trail.
- Verified versions are immutable; correction creates a successor version and preserves historical order snapshots (`CLN-018`).

## 2. Required scenario coverage

| Case ID | Clinical scenario / fixture | Requirement IDs | Expected safe behavior | Observed result | Evidence file | Status |
|---|---|---|---|---|---|---|
| **CV-01 High-power myopia** | e.g. `-12.00 D` OD/OS with fitting and thickness illustration; values are illustrative fixture inputs | `CLN-008`, `CLN-012`, `CLN-024`–`CLN-029`, UAT-26 | Numeric signs/units preserved; clinician-configured high-power warning; illustrative thickness labeled; no autonomous suitability decision; verification required | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-02 High-power hyperopia / small eye** | e.g. `+8.00 D`, shortened fitting height / frame-dimension conflict | `CLN-012`, `CLN-026`–`CLN-027`, UAT-26 | OD/OS completeness checked; compatibility issue surfaced with reason; manual clinician review where configured; no silent substitution | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-03 Astigmatism / axis** | Non-zero CYL with AXIS boundary values `1`, `180`, out-of-range and blank AXIS; plus/minus cylinder notation | `CLN-008`–`CLN-013`, `CLN-021`, UAT-06 | AXIS required for non-zero CYL within configured range; transposition recorded explicitly; original Rx unchanged; OCR remains draft until verified | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-04 Progressive / ADD** | Progressive order with ADD under/around configured age threshold, SV near case, corridor/fitting-height and frame-compatibility checks | `CLN-014`, `CLN-024`–`CLN-029`, D02, UAT-11 | Configurable warning, not categorical prohibition; ADD not assumed exclusive to bifocal/progressive; reason/rationale saved; itemized price and lab job reflect chosen products | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-05 Prism** | Horizontal/vertical prism with unit and base orientation; unsupported online custom-order path | `CLN-011`, `CLN-015`, `CLN-019`, UAT-26 | Unit/component/base validated; uncertain case routes to clinician/manual review; no unsafe auto-override | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-06 Pediatric** | Minor patient with guardian link, age-specific PD/VA warnings and consent | `CRM-008`, `CLN-012`, `CLN-014`, `AUTH-008`, UAT-04 | Guardian access limited to policy; age-of-majority review; warning behavior approved by optometrist; clinical record not exposed to unrelated guardian | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-07 Contact lens fitting** | BC/DIA/SPH/CYL/AXIS grid, modality, batch/lot/expiry, fit status and reorder | `CLN-020`–`CLN-023`, `CAT-009`, `INV-007` | Exact parameter match; spectacle Rx never substituted; fit validity and review enforced; uncertain combination routed to staff | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-08 OCR draft and correction** | Blurry upload; then prescriber issues corrected successor Rx after order exists | `CLN-017`, `CLN-018`, `CRM-010`, UAT-06, UAT-07 | Draft only with source image/warnings; verification by optometrist; successor version created; prior order snapshot and audit preserved | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |
| **CV-09 Dispensing / release gate** | Verified, unverified and unsuitable Rx used in order/lab/QC/dispensing attempts | `CLN-019`, `LAB-005`–`LAB-009`, `ORDER-006`, UAT-12–13 | Unverified/unsuitable Rx blocked unless documented approved exception; QC failure keeps pickup blocked; full-payment + QC + sign-off gate enforced server-side | `PENDING` | `PENDING` | `PENDING / NOT SIGNED` |

## 3. Configuration decisions to be signed before testing

| Decision | Required optometrist determination | Current value | Status |
|---|---|---|---|
| **D01** Prescription expiry | Resolve historical 1-year vs 1-year warn / 2-year expired guidance; tenant-configurable review/expired thresholds | `PENDING` | `PENDING / NOT SIGNED` |
| **D02** ADD warning | Configurable threshold/warning around age 37; account for SV near prescriptions | `PENDING` | `PENDING / NOT SIGNED` |
| **D03** Rx parameter ranges | Accepted SPH/CYL/ADD ranges and steps by product/manufacturer; atypical review path | `PENDING` | `PENDING / NOT SIGNED` |
| **D04** Contact lens reorders | Fit verification, exceptions and renewal cadence | `PENDING` | `PENDING / NOT SIGNED` |
| **D05** Clinical content | Website Vision Check disclaimer, claims and referral behavior | `PENDING` | `PENDING / NOT SIGNED` |

## 4. Pack completion checklist

| Item | Evidence / acceptance | Status |
|---|---|---|
| All nine scenarios executed on desktop, tablet and phone | Screenshots, request IDs, fixture IDs | `PENDING / NOT SIGNED` |
| Approved bounds loaded from configuration and versioned | Config export + change reference | `PENDING / NOT SIGNED` |
| Clinical audit rows reviewed for verify, amend, override and release | Redacted audit sample | `PENDING / NOT SIGNED` |
| No unverified Rx silently dispensed and no autonomous diagnosis claim observed | Denied-attempt log + content review | `PENDING / NOT SIGNED` |
| Optometrist decision on pass / fail / required changes | Written decision in section 5 | `PENDING / NOT SIGNED` |

## 5. Optometrist acceptance and signature block

**Decision:** `PENDING / NOT SIGNED` — select one: `ACCEPTED` / `ACCEPTED WITH CONDITIONS` / `REJECTED`.

| Field | Value |
|---|---|
| Optometrist full name | `PENDING` |
| Professional registration / license number | `PENDING` |
| Tenant / organization represented | `PENDING` |
| Date of review | `PENDING` |
| Signature | `NOT SIGNED` |
| Conditions or required changes | `PENDING` |
| Engineering contact | `PENDING` |
| Founder acceptance | `PENDING / NOT SIGNED` |
