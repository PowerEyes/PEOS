# Print and device certification template

**Status:** `PENDING / NOT SIGNED`  
**Source:** PRD §1.5, §6.1, §14.5, §15.2, §16 (`NFR-011`, `NFR-016`), `DOC-13`–`DOC-17`, UAT-23, UAT-27, UAT-28, open decision D10.

> No printer, scanner, driver, paper stock, browser or PDF output is certified by this document. Every row requires a **physical test** on the named device with a retained sample/photo/PDF and a named tester. Do not claim universal hardware support.

## 1. Test environment record

| Field | Value to be completed |
|---|---|
| Tenant / branch / staging environment | `PENDING` |
| Date and tester | `PENDING` |
| OS + version | `PENDING` |
| Browser + version | `PENDING` |
| Print driver + version | `PENDING` |
| Printer/scanner make, model, firmware | `PENDING` |
| Connection (USB / network / mobile camera) | `PENDING` |
| Paper / label stock and actual dimensions | `PENDING` |
| Language / font set under test (English, Tamil if D10 approved) | `PENDING` |
| Sample PDF / photo artifact filename | `PENDING` |

## 2. Document and media matrix

| Test ID | Format / template | Representative documents | Required physical checks | Requirement IDs | Device / driver | Result | Evidence file | Tester |
|---|---|---|---|---|---|---|---|---|
| **PD-01** | **A5 landscape** | Tax invoice, advance/payment receipt, prescription, workshop/lab sheet, dispensing form | Landscape orientation; margins; no clipped fields; OD/OS values, PD/axis/prism, GSTIN/HSN/tax fields and QR/barcode legible; reprint log | `DOC-13`, `DOC-14`, `DOC-15`, `FIN-003`, `CLN-002`, `NFR-016`, UAT-23 | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-02** | **A4 portrait/landscape** | Purchase order, GRN, supplier/payable report, financial/statutory reports, patient history where authorized | Correct orientation per template; page breaks; totals and period filters readable; tenant branding; no private document exposed to public queue | `DOC-13`–`DOC-15`, `INV-006`, `FIN-014`, `REPORT-008` | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-03** | **Thermal receipt** | POS receipt / payment receipt | Paper width; auto-cut; tax summary and order number legible; no silent truncation; reprint behavior; connected device permissions | `SALE-009`, `DOC-15`, `NFR-016`, UAT-23 | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-04** | **50 × 25 mm label** | Internal frame/barcode label, frame tag, lab job label | Actual 50 × 25 mm stock; barcode/QR scan-back; no internal code presented as GS1 GTIN; adhesive/print durability; correct variant identity | `CAT-004`, `DISP-006`, `DOC-15`, UAT-23 | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-05** | **USB HID keyboard-wedge scanner** | Frame internal barcode, supplier GTIN where legitimately assigned, display slot QR, stock count, GRN | Keyboard-wedge input focus; no double submit; wrong/malformed code rejected; scanner maps to correct tenant/branch unit; offline behavior if in scope | `DISP-006`, `INV-002`, `CAT-004`, `DOC-16`, UAT-28 | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-06** | **Mobile-camera scanner** | Same codes from phone/tablet ERP | Camera permission; low light/blur handling; duplicate-scan guard; responsive focus; no private Rx in scan result | `DISP-006`, `NFR-011`, `DOC-16`, UAT-28 | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-07** | **Localization / glyphs** | Any approved Tamil UI, notification and PDF content | Font embedding, glyph rendering, line wrapping and legibility on each certified device; policy per D10 | `NFR-010`, `NFR-016`, `DOC-15`, UAT-27, D10 | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |
| **PD-08** | **Print queue / access safety** | Held or failed jobs across devices | No public/permanent URL; no uncontrolled queue; private clinical document authorization checked before spool; stale job purged | `DOC-17`, `SEC-004`, `NFR-007` | `PENDING` | `PENDING — PHYSICAL TEST NOT PERFORMED` | `PENDING` | `PENDING` |

## 3. Required evidence per row

| Evidence item | Description | Status |
|---|---|---|
| Physical sample | Photo/scan of actual output on the named stock, not a browser mockup | `PENDING` |
| Source PDF | Versioned generated PDF with request ID and rule version | `PENDING` |
| Device/driver record | Make, model, firmware, driver, OS, browser and connection | `PENDING` |
| Scan-back result | Barcode/QR decoded value matches expected variant/slot/job | `PENDING` |
| Negative test | Wrong code, wrong tenant, blurred/failed print and unauthorized spool attempt | `PENDING` |
| Reviewer decision | Named reviewer accepts or rejects the row | `PENDING / NOT SIGNED` |

## 4. Certified-device list (complete only after physical tests)

| Device ID | Make / model | Firmware/driver | Supported formats from rows above | Unsupported / bridge required | Approved by | Status |
|---|---|---|---|---|---|---|
| `DEV-01` | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `NOT CERTIFIED` |
| `DEV-02` | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `NOT CERTIFIED` |

## 5. Sign-off

| Role | Name | Decision | Signature | Date |
|---|---|---|---|---|
| Tester / engineering | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
| Optometrist (clinical/clinic forms only) | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
| Accountant (tax invoice/receipt fields only) | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
| Founder / product owner | `PENDING` | `PENDING` | `NOT SIGNED` | `PENDING` |
