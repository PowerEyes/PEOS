import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTimeline,
  isTerminalStatus,
  normalizeStatus,
  statusLabel,
} from "../../web/src/lib/order-timeline.ts";

const at = "2026-11-28T10:00:00.000Z";
const events = (...toStatuses) => toStatuses.map((s, i) => ({ id: i + 1, to_status: s, at }));

test("lens order progress comes from real events", () => {
  const steps = buildTimeline("lab_pending", events("draft", "lab_pending"), true);
  assert.equal(steps[0].done, true);          // draft
  assert.equal(steps[1].current, true);       // lab_pending
  assert.equal(steps[1].done, false);
  assert.equal(steps[5].reached, false);      // delivered
});

test("frame-only orders mark lab steps as skipped, not completed", () => {
  const steps = buildTimeline("ready", events("draft", "ready"), false);
  assert.equal(steps[0].done, true);
  assert.deepEqual(
    steps.filter((s) => s.skipped).map((s) => s.key),
    ["lab_pending", "in_workshop", "qc"],
  );
  assert.equal(steps[4].current, true);       // ready
});

test("legacy statuses map onto the real order ladder", () => {
  assert.equal(normalizeStatus("sent"), "draft");
  assert.equal(normalizeStatus("converted"), "draft");
  assert.equal(statusLabel("rejected"), "Rejected");
  const steps = buildTimeline("converted", [], false);
  assert.equal(steps[0].current, true);
  assert.equal(steps.filter((s) => s.current).length, 1);
});

test("cancelled orders keep their reached steps and flag terminal", () => {
  const steps = buildTimeline(
    "cancelled",
    events("draft", "ready", "cancelled"),
    false,
  );
  assert.equal(isTerminalStatus("cancelled"), true);
  assert.equal(steps[0].done, true);
  assert.equal(steps[4].done, true);          // reached before cancellation
  assert.equal(steps.some((s) => s.current), false);
});

test("current status still drives the timeline when events were never recorded", () => {
  const steps = buildTimeline("ready", [], false);
  assert.equal(steps[0].done, true);
  assert.equal(steps[4].current, true);
  assert.deepEqual(
    steps.filter((s) => s.skipped).map((s) => s.key),
    ["lab_pending", "in_workshop", "qc"],
  );
});
