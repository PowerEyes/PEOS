import test from "node:test"; import assert from "node:assert/strict";
import { normalizeOcr, parseOcrSecret } from "../../../packages/business-rules/src/rx-ocr.ts";
test("normalizes and validates", () => {
  const r = normalizeOcr({ is_prescription: true, od: { sph: "-2.37", cyl: "-0.75", axis: "180", add: null }, os: { sph: "PL", cyl: 0, axis: 90, add: "+1.5" }, pd_far: 63, pd_near: null });
  assert.equal(r.values.od.sph, -2.25); assert.equal(r.values.od.cyl, -0.75); assert.equal(r.values.od.axis, 180);
  assert.equal(r.values.os.sph, 0); assert.equal(r.values.os.axis, null); assert.equal(r.values.os.add, 1.5); assert.equal(r.values.pd_far, 63);
});
test("rejects out-of-range, warns instead of guessing", () => {
  const r = normalizeOcr({ od: { sph: -45, cyl: -1, axis: null }, os: { sph: 1, axis: 400 } });
  assert.equal(r.values.od.sph, null); assert.ok(r.warnings.some((w) => /SPH/.test(w))); assert.ok(r.warnings.some((w) => /no axis/.test(w))); assert.equal(r.values.os.axis, null);
});
test("non-prescription and empty", () => {
  assert.ok(normalizeOcr({ is_prescription: false }).warnings.some((w) => /not look like/.test(w)));
  assert.ok(normalizeOcr({}).warnings.some((w) => /No values/.test(w)));
});
test("secret parsing", () => { assert.equal(parseOcrSecret({ provider: "x", api_key: "k" }), null); assert.equal(parseOcrSecret({ provider: "groq", api_key: "k" }).provider, "groq"); });
import { readPrescription, pingProvider } from "../../../packages/business-rules/src/rx-ocr.ts";

// Value: protects=validation contract of the NEW updatePrescription action (prescriptions/actions.ts):
//   the exact validateRx message text its filter matches ("Enter at least"/"add an axis"), fixAxis
//   rounding/clamping for the int axis columns, and rxRangeError's numeric(4,2)/(4,1) DB bounds;
//   fails_when=validateRx wording changes (the action's filter silently stops blocking empty Rxs)
//   or fixAxis loses its clamp (PostgREST rejects 185 with a raw integer-cast 500);
//   why_new=no test imports business-rules/src/rx.ts (0 hits) and the action itself is DB-bound;
//   seam=none; no_claim=approved-Rx locking and the DB write stay behind server-action E2E.
import { emptyRx, fixAxis, rxRangeError, validateRx } from "../../../packages/business-rules/src/rx.ts";

test("validateRx message wording matches what updatePrescription filters on", () => {
  const empty = emptyRx();
  // Action blocks only messages starting with "Enter at least" or containing "add an axis".
  assert.ok(validateRx(empty).some((m) => m.startsWith("Enter at least")));

  const cylNoAxis = { ...empty, od: { ...empty.od, cyl: -2 } };
  assert.ok(validateRx(cylNoAxis).some((m) => m.includes("add an axis")));
  // Every message an empty-plus-cylinder row can raise must be one the action filters on.
  assert.ok(validateRx(cylNoAxis).every((m) => m.startsWith("Enter at least") || m.includes("add an axis")));

  const valid = { ...empty, od: { ...empty.od, sph: -2, cyl: -0.5, axis: 90 } };
  assert.deepEqual(validateRx(valid), [], "a normal prescription must produce no blocking message");

  // Axis-without-cylinder is a warning the action does NOT filter on — pin the contract.
  const axisOnly = { ...empty, os: { ...empty.os, axis: 90 } };
  assert.ok(validateRx(axisOnly).some((m) => m.includes("axis is set")));
});

test("fixAxis rounds and clamps so integer axis columns never reject the row", () => {
  assert.equal(fixAxis(null), null);
  assert.equal(fixAxis(Number.NaN), null);
  assert.equal(fixAxis(90.5), 91); // PostgREST rejects "90.5" as int text
  assert.equal(fixAxis(185), 180);
  assert.equal(fixAxis(-4), 0);
  assert.equal(fixAxis(90), 90);
});

test("rxRangeError rejects magnitudes the numeric(4,2)/(4,1) columns cannot store", () => {
  const base = emptyRx();
  assert.equal(rxRangeError({ ...base, od: { ...base.od, sph: -99.99, cyl: -99.99 } }), null);
  assert.match(rxRangeError({ ...base, od: { ...base.od, sph: -100 } }), /between -99\.99 and 99\.99/);
  assert.match(rxRangeError({ ...base, od: { ...base.od, axis: 200 } }), /axis must be between 0 and 180/);
  assert.match(rxRangeError({ ...base, pd_far: 1000 }), /between -999\.9 and 999\.9/);
  assert.match(rxRangeError({ ...base, pd_near: -1000 }), /between -999\.9 and 999\.9/);
});
const img = { base64: "QUJD", mime: "image/jpeg" };
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const RX = { is_prescription: true, od: { sph: -1.5, cyl: -0.5, axis: 90 }, os: { sph: -1.25, cyl: 0, axis: null }, pd_far: 62 };
test("gemini request shape + parse", async () => {
  let seen; globalThis.fetch = async (url, init) => { seen = { url, init }; return reply(200, { candidates: [{ content: { parts: [{ text: "```json\n" + JSON.stringify(RX) + "\n```" }] } }] }); };
  const r = await readPrescription({ provider: "gemini", api_key: "K".repeat(20) }, img);
  assert.match(seen.url, /gemini-2\.5-flash:generateContent$/); assert.equal(seen.init.headers["x-goog-api-key"], "K".repeat(20));
  const b = JSON.parse(seen.init.body); assert.equal(b.generationConfig.thinkingConfig.thinkingBudget, 0); assert.equal(b.contents[0].parts[1].inline_data.data, "QUJD");
  assert.equal(r.values.od.sph, -1.5); assert.equal(r.values.pd_far, 62);
});
test("groq/openrouter parse", async () => {
  for (const provider of ["groq", "openrouter"]) {
    let seen; globalThis.fetch = async (url, init) => { seen = { url, init }; return reply(200, { choices: [{ message: { content: JSON.stringify(RX) } }] }); };
    const r = await readPrescription({ provider, api_key: "K".repeat(20) }, img);
    assert.equal(seen.init.headers.authorization, "Bearer " + "K".repeat(20)); assert.equal(r.values.os.sph, -1.25);
    assert.match(JSON.parse(seen.init.body).messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,QUJD$/);
  }
});
test("error mapping and retry", async () => {
  const cfg = { provider: "gemini", api_key: "K".repeat(20) };
  globalThis.fetch = async () => reply(429, {}); await assert.rejects(() => readPrescription(cfg, img), (e) => e.code === "quota");
  globalThis.fetch = async () => reply(403, {}); await assert.rejects(() => readPrescription(cfg, img), (e) => e.code === "auth");
  globalThis.fetch = async () => reply(404, {}); await assert.rejects(() => readPrescription(cfg, img), (e) => e.code === "model");
  let n = 0; globalThis.fetch = async () => (++n === 1 ? reply(503, {}) : reply(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(RX) }] } }] }));
  assert.equal((await readPrescription(cfg, img)).values.od.axis, 90); assert.equal(n, 2);
  globalThis.fetch = async () => reply(200, { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }); await pingProvider(cfg);
  globalThis.fetch = async () => reply(200, { candidates: [{ content: { parts: [{ text: "not json" }] } }] }); await assert.rejects(() => readPrescription(cfg, img), (e) => e.code === "unreadable");
});
