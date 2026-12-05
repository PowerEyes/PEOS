// Value: protects=CSV/XLSX import parse contract (BOM, quotes, required-column gate, alias headers, export row shape);
//   fails_when=parseCsv/sheetToRecords refactor drops BOM handling or lets a sheet without kind/model/selling_price reach applyImport;
//   why_new=no existing test imports product-sheet.ts (grep of apps/erp/tests = 0 hits) and it is the shared client+server import pipeline;
//   seam=none; no_claim=products-actions applyImport DB writes stay behind server-action E2E (needs @ aliases + Supabase).
import test from "node:test";
import assert from "node:assert/strict";
import {
  PRODUCT_SHEET_HEADERS,
  canonicalColumn,
  normalizeHeader,
  parseCsv,
  productExportRows,
  sheetToRecords,
  templateRows,
  toCsv,
} from "../src/lib/product-sheet.ts";

// xlsx-server.ts (new in this branch) uses an extensionless relative specifier
// ("./product-sheet"), which Next resolves but node --test cannot. This is a
// test-side resolver only — no production code changes. See the value card below.
import { register } from "node:module";
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); }
  catch (e) {
    if ((spec.startsWith("./") || spec.startsWith("../")) && !/\\.[a-z]+$/i.test(spec)) return next(spec + ".ts", ctx);
    throw e;
  }
}`,
    ),
  import.meta.url,
);
const { buildXlsx, csvBuffer, readSheet, SheetError } = await import("../src/lib/xlsx-server.ts");

test("parseCsv survives BOM, CRLF, quoted commas/newlines/escaped quotes and skips blank rows", () => {
  const text = "\uFEFFkind,model\r\nframe,\"RB, Wayfarer\"\n\n\"say \"\"hi\"\"\",\"line1\nline2\"\r\n";
  assert.deepEqual(parseCsv(text), [
    ["kind", "model"],
    ["frame", "RB, Wayfarer"],
    ['say "hi"', "line1\nline2"],
  ]);
  // Unterminated quote must not throw or hang; the tail becomes one field.
  assert.deepEqual(parseCsv('a,"unterminated'), [["a", "unterminated"]]);
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv("a,b"), [["a", "b"]]); // no trailing newline still yields the row
});

test("header normalization strips BOM/case/punctuation and maps legacy aliases", () => {
  assert.equal(normalizeHeader("\uFEFF Selling  Price "), "selling_price");
  assert.equal(normalizeHeader("Product Name"), "product_name");
  assert.equal(canonicalColumn("Price"), "selling_price");
  assert.equal(canonicalColumn("sku_code"), "sku");
  assert.equal(canonicalColumn("product_name"), "model");
  assert.equal(canonicalColumn("Cost Price"), "cost_price"); // canonical column survives punctuation normalizing
  assert.equal(canonicalColumn("totally unknown col"), "");
});

test("sheetToRecords refuses sheets missing required columns and reports unknown ones", () => {
  assert.match(sheetToRecords([]).error, /empty/i);

  const missing = sheetToRecords([["model", "price"], ["RB", "100"]]);
  assert.match(missing.error, /Missing required column/);
  assert.match(missing.error, /kind/);
  assert.deepEqual(missing.records, []);

  const ok = sheetToRecords([
    ["kind", "model", "selling_price", "mystery col"],
    ["frame", "  RB2140  ", "7490", "x"],
    ["", "", "", ""], // blank data row is dropped
    ["sunglass", "Aviator", "9990"],
  ]);
  assert.equal(ok.error, undefined);
  assert.deepEqual(ok.unknownHeaders, ["mystery col"]);
  assert.equal(ok.records.length, 2);
  assert.equal(ok.records[0].model, "RB2140"); // values trimmed
  assert.equal(ok.records[0].selling_price, "7490");
  assert.equal(ok.records[1].kind, "sunglass");
});

test("toCsv escapes specials and round-trips through parseCsv", () => {
  const rows = [["a,b", 'say "hi"', "line1\nline2", null, 0, true]];
  const csv = toCsv(rows);
  assert.ok(csv.includes('"a,b"'));
  assert.ok(csv.includes('"say ""hi"""'));
  assert.deepEqual(parseCsv(csv), [["a,b", 'say "hi"', "line1\nline2", "", "0", "true"]]);
});

test("template and export rows keep the column contract and aggregate stock", () => {
  assert.deepEqual(templateRows()[0], PRODUCT_SHEET_HEADERS);

  const products = [
    {
      id: "p1", kind: "frame", model: "RB2140", mrp: 8990, selling_price: 7490, tax_pct: 12,
      power_eligible: true, visible_on_website: false, on_display: undefined,
      brands: { name: "Ray-Ban" },
      stock: [
        { branch_id: "b1", qty: 5, reorder_level: 2 },
        { branch_id: "b2", qty: 3, reorder_level: 7 },
      ],
    },
    {
      id: "p2", kind: "accessory", model: "Cloth", power_eligible: false,
      visible_on_website: true, on_display: false, brands: null,
      stock: [{ branch_id: "b1", qty: 0, reorder_level: 0 }],
    },
  ];
  const branches = new Map([["b1", "Main Branch"], ["b2", "West"]]);
  const costs = new Map([["p1", 3500]]);
  const rows = productExportRows(products, branches, costs);
  assert.deepEqual(rows[0], PRODUCT_SHEET_HEADERS);
  const at = (key) => rows[0].indexOf(key);
  const [p1, p2] = [rows[1], rows[2]];

  assert.equal(p1[at("opening_qty")], 8); // summed across branches
  assert.equal(p1[at("opening_branch")], ""); // multi-branch has no single name
  assert.equal(p1[at("reorder_level")], 7); // max, not sum
  assert.equal(p1[at("brand")], "Ray-Ban");
  assert.equal(p1[at("cost_price")], 3500);
  assert.equal(p1[at("power_eligible")], "true");
  assert.equal(p1[at("visible_on_website")], "false");
  assert.equal(p1[at("on_display")], "true"); // undefined defaults to displayed

  assert.equal(p2[at("opening_qty")], 0);
  assert.equal(p2[at("opening_branch")], "Main Branch"); // single branch named
  assert.equal(p2[at("reorder_level")], ""); // zero reorder renders blank
  assert.equal(p2[at("brand")], "");
  assert.equal(p2[at("cost_price")], ""); // missing cost, not 0
  assert.equal(p2[at("on_display")], "false");
});

// Value: protects=server spreadsheet boundary of the import pipeline: extension gate,
//   user-facing SheetError messages, and buildXlsx→readSheet round-trip fidelity;
//   fails_when=readSheet lets a non-spreadsheet extension through or a corrupt/corrupt-by-refactor
//   .xlsx throws a raw crash instead of the message the import UI shows;
//   why_new=xlsx-server.ts is new in this branch and no pre-existing test imports it (0 hits in apps/erp/tests);
//   seam=none; no_claim=importProductSheet auth/DB writes stay behind server-action E2E.
test("readSheet parses csv/txt through parseCsv and gates every other extension with SheetError", () => {
  assert.deepEqual(
    readSheet(Buffer.from("\uFEFFkind,model\r\nframe,RB2140\r\n"), "products.csv"),
    [["kind", "model"], ["frame", "RB2140"]],
  );
  assert.deepEqual(readSheet(Buffer.from("a,b"), "list.txt"), [["a", "b"]]);
  // The gate fires before content sniffing: csv bytes in a .exe must still be refused.
  for (const name of ["payload.exe", "sheet.pdf", "no-extension"]) {
    assert.throws(
      () => readSheet(Buffer.from("kind,model"), name),
      (e) => e instanceof SheetError && /\.csv, \.xlsx or \.xls/.test(e.message),
      name,
    );
  }
});

test("a corrupt .xlsx fails as a friendly SheetError, not a raw parser crash", () => {
  const garbage = Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.from("not-a-real-archive".repeat(8))]);
  assert.throws(
    () => readSheet(garbage, "broken.xlsx"),
    (e) => e instanceof SheetError && /could not be read/.test(e.message),
  );
});

test("buildXlsx output round-trips through readSheet; csvBuffer is BOM-prefixed", () => {
  const rows = [["kind", "model", "selling_price"], ["frame", 'RB, "Wayfarer"', 7490]];
  const buf = buildXlsx(rows, [14, 24, 12]);
  assert.equal(buf[0], 0x50); // zip magic "PK"
  assert.equal(buf[1], 0x4b);
  const back = readSheet(buf, "poweros-products.xlsx");
  assert.deepEqual(back, [["kind", "model", "selling_price"], ["frame", 'RB, "Wayfarer"', "7490"]]);

  const csv = csvBuffer(rows);
  assert.equal(csv.toString("utf8").charCodeAt(0), 0xfeff, "csvBuffer must carry a UTF-8 BOM for Excel");
  // The BOM must not leak into the first header when the export is re-imported.
  assert.deepEqual(readSheet(csv, "export.csv"), [
    ["kind", "model", "selling_price"],
    ["frame", 'RB, "Wayfarer"', "7490"],
  ]);
});
