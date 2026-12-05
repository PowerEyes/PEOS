// Shared product spreadsheet definitions used by both the import/export UI and
// the server actions. No Node-only imports here so the client can use it too.

export type ProductSheetColumn = {
  key: string;
  label: string;
  required?: boolean;
  hint?: string;
  width?: number;
};

export const PRODUCT_SHEET_COLUMNS: ProductSheetColumn[] = [
  { key: "kind", label: "kind", required: true, hint: "frame, sunglass, contact_lens or accessory", width: 14 },
  { key: "brand", label: "brand", hint: "Created automatically when it does not exist", width: 18 },
  { key: "model", label: "model", required: true, width: 24 },
  { key: "collection", label: "collection", width: 18 },
  { key: "sku", label: "sku", hint: "Leave blank to auto-generate (new products)", width: 16 },
  { key: "barcode", label: "barcode", hint: "Defaults to the SKU when blank", width: 16 },
  { key: "gender", label: "gender", hint: "men, women, unisex or kids", width: 10 },
  { key: "mrp", label: "mrp", width: 10 },
  { key: "selling_price", label: "selling_price", required: true, width: 12 },
  { key: "tax_pct", label: "tax_pct", hint: "0, 5, 12, 18 or 28", width: 9 },
  { key: "cost_price", label: "cost_price", hint: "Managers only", width: 11 },
  { key: "hsn", label: "hsn", width: 12 },
  { key: "status", label: "status", hint: "active, draft or inactive", width: 9 },
  { key: "power_eligible", label: "power_eligible", hint: "true/false — frames & sunglasses only", width: 14 },
  { key: "visible_on_website", label: "visible_on_website", hint: "true/false", width: 18 },
  { key: "short_desc", label: "short_desc", width: 28 },
  { key: "description", label: "description", width: 36 },
  { key: "opening_qty", label: "opening_qty", hint: "New products only", width: 12 },
  { key: "opening_branch", label: "opening_branch", hint: "Branch name, defaults to your first branch", width: 18 },
  { key: "reorder_level", label: "reorder_level", hint: "Low-stock alert level", width: 13 },
  { key: "price_mode", label: "price_mode", hint: "inclusive or exclusive", width: 12 },
  { key: "on_display", label: "on_display", hint: "true/false", width: 11 },
  { key: "display_section", label: "display_section", hint: "window, counter, wall, shelf or back_store", width: 15 },
  { key: "shelf_location", label: "shelf_location", width: 16 },
];

export const PRODUCT_SHEET_HEADERS = PRODUCT_SHEET_COLUMNS.map((c) => c.key);

const HEADER_ALIASES: Record<string, string> = {
  sku_code: "sku", product: "model", product_name: "model", name: "model",
  price: "selling_price", sale_price: "selling_price", sp: "selling_price", selling: "selling_price",
  mrp_price: "mrp", cost: "cost_price", costprice: "cost_price", purchase_price: "cost_price",
  tax: "tax_pct", gst: "tax_pct", gst_pct: "tax_pct", gst_percent: "tax_pct",
  category: "kind", type: "kind", product_type: "kind",
  opening_stock: "opening_qty", qty: "opening_qty", quantity: "opening_qty", stock: "opening_qty",
  branch: "opening_branch", reorder: "reorder_level",
  power: "power_eligible", power_lens: "power_eligible",
  website: "visible_on_website", website_visible: "visible_on_website", online: "visible_on_website",
  display: "on_display", section: "display_section", shelf: "shelf_location",
  short_description: "short_desc", desc: "description",
};

export function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function canonicalColumn(header: string): string {
  const n = normalizeHeader(header);
  if (PRODUCT_SHEET_HEADERS.includes(n)) return n;
  return HEADER_ALIASES[n] ?? "";
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

export function sheetToRecords(rows: string[][]): { records: Record<string, string>[]; unknownHeaders: string[]; missing: string[]; error?: string } {
  if (!rows.length) return { records: [], unknownHeaders: [], missing: [], error: "The file is empty." };
  const header = rows[0].map(canonicalColumn);
  const unknownHeaders = rows[0].filter((h, i) => h.trim() && !header[i]);
  const missing = PRODUCT_SHEET_COLUMNS.filter((c) => c.required && !header.includes(c.key)).map((c) => c.key);
  if (missing.length) return { records: [], unknownHeaders, missing, error: `Missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}` };
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row.some((v) => String(v ?? "").trim())) continue;
    const rec: Record<string, string> = {};
    header.forEach((key, i) => {
      if (!key) return;
      rec[key] = String(row[i] ?? "").trim();
    });
    out.push(rec);
  }
  return { records: out, unknownHeaders, missing: [] };
}

export function templateRows(): (string | number | boolean)[][] {
  return [
    PRODUCT_SHEET_HEADERS,
    ["frame", "Ray-Ban", "RB2140 Wayfarer", "Classic", "", "", "unisex", 8990, 7490, 12, 3500, "900311", "active", "true", "false", "Iconic acetate frame", "Unisex wayfarer shape with G-15 lenses.", 5, "Main Branch", 2, "inclusive", "true", "window", "W-01"],
  ];
}

export function productExportRows(products: any[], branchNameById: Map<string, string>, costs: Map<string, number | null>): (string | number | boolean | null)[][] {
  const rows: (string | number | boolean | null)[][] = [PRODUCT_SHEET_HEADERS];
  for (const p of products) {
    const stock = p.stock ?? [];
    const reorder = stock.reduce((m: number, s: any) => Math.max(m, Number(s.reorder_level) || 0), 0);
    rows.push(PRODUCT_SHEET_COLUMNS.map((c) => {
      switch (c.key) {
        case "brand": return p.brands?.name ?? "";
        case "cost_price": return costs.get(p.id) ?? "";
        case "opening_qty": return stock.reduce((a: number, s: any) => a + (Number(s.qty) || 0), 0);
        case "opening_branch": return stock.length === 1 ? branchNameById.get(stock[0].branch_id) ?? "" : "";
        case "reorder_level": return reorder || "";
        case "power_eligible": return p.power_eligible ? "true" : "false";
        case "visible_on_website": return p.visible_on_website ? "true" : "false";
        case "on_display": return p.on_display === false ? "false" : "true";
        default: return p[c.key] ?? "";
      }
    }));
  }
  return rows;
}
