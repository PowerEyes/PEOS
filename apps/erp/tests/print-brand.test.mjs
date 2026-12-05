// Value: protects=printed prescription timestamp contract "DD-MM-YYYY HH:MM AM|PM" (24h clock + meridiem) added in this branch;
//   fails_when=dmyTimeMer is restyled to hour12 (Number("09 PM") -> NaN marker) or the 12:00/00:00 IST meridiem boundary flips;
//   why_new=no existing test imports print-brand.ts (grep of apps/erp/tests = 0 hits); only the new meridiem wrapper is in scope;
//   seam=none; no_claim=A5Sheet/PartyMeta JSX layout and stamp visuals stay behind print-page E2E.
import test from "node:test";
import assert from "node:assert/strict";
import { dmy, dmyTime, dmyTimeMer } from "../src/lib/print-brand.ts";

test("dmyTimeMer is empty for missing timestamps", () => {
  assert.equal(dmyTimeMer(null), "");
  assert.equal(dmyTimeMer(undefined), "");
  assert.equal(dmyTimeMer(""), "");
});

test("dmyTimeMer prints the reference design format: 24-hour clock plus PM marker", () => {
  // 15:31 UTC = 21:01 IST
  assert.equal(dmyTimeMer("2026-06-05T15:31:00Z"), "05-06-2026 21:01 PM");
  // 18:00 UTC = 23:30 IST — still PM under hourCycle h23
  assert.equal(dmyTimeMer("2026-06-05T18:00:00Z"), "05-06-2026 23:30 PM");
});

test("dmyTimeMer marks mornings AM across the noon and midnight boundaries", () => {
  // 06:29 UTC = 11:59 IST — last AM minute
  assert.equal(dmyTimeMer("2026-06-05T06:29:00Z"), "05-06-2026 11:59 AM");
  // 07:00 UTC = 12:30 IST — first PM minute (hour "12" must be PM, not AM)
  assert.equal(dmyTimeMer("2026-06-05T07:00:00Z"), "05-06-2026 12:30 PM");
  // 18:30 UTC = 00:00 IST next day — midnight stays AM and rolls the date
  assert.equal(dmyTimeMer("2026-06-05T18:30:00Z"), "06-06-2026 00:00 AM");
});

test("existing dmy/dmyTime output used by the other print rows is unchanged", () => {
  assert.equal(dmy("2026-06-05T15:31:00Z"), "05-06-2026");
  assert.equal(dmyTime("2026-06-05T15:31:00Z"), "05-06-2026 21:01");
  assert.equal(dmy(null), "");
});
