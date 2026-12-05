"use server";
import { revalidatePath } from "next/cache";
import { subscriptionGate } from "@/lib/entitlements";
import { supabaseServer } from "@/lib/supabase/server";
import {
  PRODUCT_SHEET_COLUMNS, productExportRows, sheetToRecords, templateRows,
} from "@/lib/product-sheet";
import { buildXlsx, csvBuffer, readSheet, SheetError } from "@/lib/xlsx-server";

const KINDS = ["frame", "sunglass", "contact_lens", "accessory"] as const;
const GENDERS = ["men", "women", "unisex", "kids"] as const;
const STATUSES = ["active", "draft", "inactive"] as const;
const DISPLAY = ["window", "counter", "wall", "shelf", "back_store"] as const;
const MAX_IMPORT_ROWS = 2000;
const MAX_FILE_BYTES = 4 * 1024 * 1024;

type R<T = Record<string, unknown>> = T & { error?: string; ok?: string };
type Ctx = { sb: ReturnType<typeof supabaseServer>; orgId: string; role: string };

async function ctx(opts: { edit?: boolean } = {}): Promise<{ error: string } | Ctx> {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Please sign in again." } as const;
  const { data: profile } = await sb.from("profiles").select("role_key, org_id").eq("id", user.id).single();
  if (!profile?.org_id) return { error: "Your account is not linked to a business." } as const;
  if (opts.edit) {
    const { data: allowed } = await sb.rpc("has_perm", { p: "catalogue_edit" });
    if (!allowed) return { error: "You do not have permission to edit the catalogue." } as const;
  }
  return { sb, orgId: profile.org_id as string, role: profile.role_key as string } as const;
}

function fileResult(name: string, format: string, buffer: Buffer) {
  return {
    filename: name,
    mime: format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv;charset=utf-8",
    base64: buffer.toString("base64"),
  };
}

export async function exportProductSheet(input: {
  format?: "csv" | "xlsx"; kind?: string; brandId?: string; q?: string; stock?: string;
}): Promise<R<{ filename?: string; mime?: string; base64?: string; rows?: number }>> {
  const a = await ctx();
  if ("error" in a) return { error: a.error };
  const format = input.format === "xlsx" ? "xlsx" : "csv";
  let query = a.sb.from("products")
    .select("*, brands(name), stock(branch_id, qty, reorder_level)")
    .order("created_at", { ascending: false })
    .limit(5000);
  if (input.kind && KINDS.includes(input.kind as any)) query = query.eq("kind", input.kind);
  if (input.brandId) query = query.eq("brand_id", input.brandId);
  const term = (input.q ?? "").trim().slice(0, 80).replace(/[%_,()]/g, " ");
  if (term) query = query.or(`model.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%,collection.ilike.%${term}%`);
  const { data, error } = await query;
  if (error) return { error: error.message };

  const [{ data: branchRows }, costRes] = await Promise.all([
    a.sb.from("branches").select("id, name"),
    a.sb.from("product_costs").select("product_id, cost_price"),
  ]);
  const branchNameById = new Map<string, string>((branchRows ?? []).map((b: any) => [b.id, b.name]));
  const costs = new Map<string, number | null>((costRes.data ?? []).map((c: any) => [c.product_id, c.cost_price]));
  let rows = productExportRows(data ?? [], branchNameById, costs);
  if (input.stock === "low" || input.stock === "out") {
    const header = rows[0];
    const qtyAt = header.indexOf("opening_qty");
    rows = [header, ...rows.slice(1).filter((r) => (input.stock === "out" ? Number(r[qtyAt]) <= 0 : Number(r[qtyAt]) <= Number(r[header.indexOf("reorder_level")] || 0)))];
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const buffer = format === "xlsx"
    ? buildXlsx(rows, PRODUCT_SHEET_COLUMNS.map((c) => c.width ?? 14))
    : csvBuffer(rows);
  return { ...fileResult(`poweros-products-${stamp}.${format}`, format, buffer), rows: rows.length - 1 };
}

export async function getProductSheetTemplate(format: "csv" | "xlsx" = "csv"): Promise<R<{ filename?: string; mime?: string; base64?: string }>> {
  const a = await ctx();
  if ("error" in a) return { error: a.error };
  const rows = templateRows();
  const buffer = format === "xlsx"
    ? buildXlsx(rows, PRODUCT_SHEET_COLUMNS.map((c) => c.width ?? 14))
    : csvBuffer(rows);
  return fileResult(`poweros-products-template.${format}`, format, buffer);
}

type ParsedRow = Record<string, string>;

type ImportPreviewRow = {
  row: number; action: "create" | "update" | "skip"; kind: string; brand: string; model: string;
  sku: string; selling_price: string; message?: string;
};

function truthy(v: string | undefined): boolean {
  if (!v) return false;
  return /^(1|true|yes|y|on)$/i.test(v.trim());
}

function clean(v: string | undefined): string {
  return (v ?? "").trim();
}

function numField(v: string | undefined): number | null {
  const s = clean(v);
  if (!s) return null;
  const n = Number(s.replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

type Prepared = {
  row: number;
  action: "create" | "update" | "skip";
  message?: string;
  values: Record<string, unknown>;
  cost: number | null;
  brand: string;
  opening: { qty: number; branch: string } | null;
  reorder: number | null;
  existingId?: string;
};

async function applyImport(a: Ctx, records: ParsedRow[], mode: "create" | "upsert", dryRun: boolean) {
  const errs: { row: number; message: string }[] = [];
  const prepared: Prepared[] = [];
  const seenSku = new Map<string, number>();
  const seenBarcode = new Map<string, number>();

  if (records.length > MAX_IMPORT_ROWS) return { error: `Import up to ${MAX_IMPORT_ROWS} rows at a time. Split larger files.` };

  // Look up what already exists so duplicates are reported before anything is written.
  const skus = [...new Set(records.map((r) => clean(r.sku)).filter(Boolean))];
  const barcodes = [...new Set(records.map((r) => clean(r.barcode)).filter(Boolean))];
  const existing = new Map<string, any>();
  for (let i = 0; i < Math.max(skus.length, barcodes.length); i += 200) {
    const sChunk = skus.slice(i, i + 200), bChunk = barcodes.slice(i, i + 200);
    if (sChunk.length) {
      const { data } = await a.sb.from("products").select("id, sku, barcode, kind").in("sku", sChunk);
      for (const p of data ?? []) existing.set(`sku:${String(p.sku).toLowerCase()}`, p);
    }
    if (bChunk.length) {
      const { data } = await a.sb.from("products").select("id, sku, barcode, kind").in("barcode", bChunk);
      for (const p of data ?? []) existing.set(`barcode:${String(p.barcode).toLowerCase()}`, p);
    }
  }

  records.forEach((rec, i) => {
    const row = i + 2;
    const kind = clean(rec.kind).toLowerCase();
    const model = clean(rec.model);
    const brand = clean(rec.brand);
    const sku = clean(rec.sku);
    const barcode = clean(rec.barcode);
    const gender = (clean(rec.gender) || "unisex").toLowerCase();
    const status = (clean(rec.status) || "active").toLowerCase();
    const priceMode = (clean(rec.price_mode) || "inclusive").toLowerCase();
    const displaySection = (clean(rec.display_section) || "shelf").toLowerCase();
    const sellingPrice = numField(rec.selling_price);
    const mrp = numField(rec.mrp) ?? sellingPrice;
    const tax = numField(rec.tax_pct) ?? 5;
    const cost = numField(rec.cost_price);
    const qty = numField(rec.opening_qty) ?? 0;
    const reorder = numField(rec.reorder_level);

    const fail = (message: string) => { errs.push({ row, message }); prepared.push({ row, action: "skip", message, values: {}, cost: null, brand, opening: null, reorder: null }); };
    if (!KINDS.includes(kind as any)) return fail(`kind must be one of ${KINDS.join(", ")}`);
    if (!model) return fail("model is required");
    if (sellingPrice == null || sellingPrice < 0) return fail("selling_price must be a positive number");
    if (mrp != null && mrp < 0) return fail("mrp cannot be negative");
    if (cost != null && cost < 0) return fail("cost_price cannot be negative");
    if (!(tax >= 0 && tax <= 28)) return fail("tax_pct must be between 0 and 28");
    if (!GENDERS.includes(gender as any)) return fail(`gender must be one of ${GENDERS.join(", ")}`);
    if (!STATUSES.includes(status as any)) return fail(`status must be one of ${STATUSES.join(", ")}`);
    if (!["inclusive", "exclusive"].includes(priceMode)) return fail("price_mode must be inclusive or exclusive");
    if (!DISPLAY.includes(displaySection as any)) return fail(`display_section must be one of ${DISPLAY.join(", ")}`);
    if (!Number.isFinite(qty) || qty < 0 || !Number.isInteger(qty)) return fail("opening_qty must be a whole number");
    if (reorder != null && (!Number.isFinite(reorder) || reorder < 0)) return fail("reorder_level cannot be negative");

    if (sku) {
      const prior = seenSku.get(sku.toLowerCase());
      if (prior) return fail(`duplicate sku "${sku}" (also on row ${prior})`);
      seenSku.set(sku.toLowerCase(), row);
    }
    if (barcode) {
      const prior = seenBarcode.get(barcode.toLowerCase());
      if (prior) return fail(`duplicate barcode "${barcode}" (also on row ${prior})`);
      seenBarcode.set(barcode.toLowerCase(), row);
    }

    const hit = (sku && existing.get(`sku:${sku.toLowerCase()}`)) || (barcode && existing.get(`barcode:${barcode.toLowerCase()}`)) || null;
    if (hit && mode === "create") return fail(`${sku || barcode} already exists — skipped (${hit.sku})`);

    const values: Record<string, unknown> = {
      kind, model, gender, status, price_mode: priceMode,
      mrp, selling_price: sellingPrice, tax_pct: tax,
      collection: clean(rec.collection) || null,
      hsn: clean(rec.hsn) || null,
      short_desc: clean(rec.short_desc) || null,
      description: clean(rec.description) || null,
      power_eligible: truthy(rec.power_eligible) && ["frame", "sunglass"].includes(kind),
      visible_on_website: truthy(rec.visible_on_website),
      on_display: rec.on_display === "" || rec.on_display == null ? true : truthy(rec.on_display),
      display_section: displaySection,
      shelf_location: clean(rec.shelf_location) || null,
    };
    if (!hit && barcode) values.barcode = barcode;
    if (hit && barcode && barcode.toLowerCase() !== String(hit.barcode ?? "").toLowerCase()) values.barcode = barcode;

    prepared.push({
      row,
      action: hit ? "update" : "create",
      values,
      cost,
      brand,
      opening: !hit && qty > 0 ? { qty, branch: clean(rec.opening_branch) } : null,
      reorder: reorder == null ? null : Math.max(0, Math.floor(reorder)),
      existingId: hit?.id,
    });
  });

  const preview: ImportPreviewRow[] = prepared.slice(0, 25).map((p) => ({
    row: p.row,
    action: errs.some((e) => e.row === p.row) ? "skip" : p.action,
    kind: String(p.values.kind ?? ""),
    brand: p.brand,
    model: String(p.values.model ?? ""),
    sku: String(p.values.sku ?? ""),
    selling_price: String(p.values.selling_price ?? ""),
    message: p.message,
  }));
  const valid = prepared.filter((p) => p.action !== "skip") .length;
  const createCount = prepared.filter((p) => p.action === "create").length;
  const updateCount = prepared.filter((p) => p.action === "update").length;

  if (dryRun) {
    return { ok: "Preview ready.", total: records.length, valid, createCount, updateCount, skipped: records.length - valid, errors: errs.slice(0, 100), preview };
  }
  if (valid === 0) return { error: errs.length ? "Nothing was imported. Fix the highlighted rows and try again." : "There are no rows to import.", errors: errs.slice(0, 100), preview };

  // Brands: reuse existing names, create the rest once.
  const brandNames = [...new Set(prepared.filter((p) => p.action !== "skip" && p.brand).map((p) => p.brand))];
  const brandId = new Map<string, string>();
  if (brandNames.length) {
    const { data: have } = await a.sb.from("brands").select("id, name");
    for (const b of have ?? []) brandId.set(String(b.name).toLowerCase(), b.id);
    const missing = brandNames.filter((n) => !brandId.has(n.toLowerCase())).map((name) => ({ name }));
    if (missing.length) {
      const { data: inserted, error } = await a.sb.from("brands").insert(missing).select("id, name");
      if (error) return { error: error.message };
      for (const b of inserted ?? []) brandId.set(String(b.name).toLowerCase(), b.id);
    }
  }

  const [{ data: branchRows }, { data: isMgr }] = await Promise.all([
    a.sb.from("branches").select("id, name").order("name"),
    a.sb.rpc("is_manager"),
  ]);
  const branchByName = new Map<string, string>((branchRows ?? []).map((b: any) => [String(b.name).toLowerCase(), b.id]));
  const defaultBranch = (branchRows ?? [])[0]?.id as string | undefined;
  if (!defaultBranch) return { error: "Add a branch before importing stock." };

  let created = 0, updated = 0, failed = 0;
  const failures: { row: number; message: string }[] = [];
  const createdIds: string[] = [];

  for (const p of prepared) {
    if (p.action === "skip") continue;
    let productId = p.existingId;
    const payload: any = { ...p.values };
    if (p.brand) payload.brand_id = brandId.get(p.brand.toLowerCase()) ?? null;
    if (p.action === "create") {
      const { data, error } = await a.sb.from("products").insert(payload).select("id").single();
      if (error) { failed++; failures.push({ row: p.row, message: error.message.includes("duplicate") ? "SKU or barcode already exists." : error.message }); continue; }
      productId = data.id; created++; createdIds.push(data.id);
    } else if (productId) {
      const { error } = await a.sb.from("products").update(payload).eq("id", productId);
      if (error) { failed++; failures.push({ row: p.row, message: error.message.includes("duplicate") ? "Barcode already used by another product." : error.message }); continue; }
      updated++;
    }
    if (!productId) continue;
    if (isMgr && p.cost != null) {
      const { error } = await a.sb.from("product_costs").upsert({ product_id: productId, cost_price: p.cost }, { onConflict: "product_id" });
      if (error) failures.push({ row: p.row, message: `Cost not saved: ${error.message}` });
    }
    if (p.opening) {
      const branchId = p.opening.branch ? branchByName.get(p.opening.branch.toLowerCase()) : defaultBranch;
      if (!branchId) { failures.push({ row: p.row, message: `Opening stock skipped: branch "${p.opening.branch}" not found.` }); continue; }
      await a.sb.from("stock_movements").insert({ branch_id: branchId, product_id: productId, delta: p.opening.qty, reason: "opening", note: "Product import" });
      if (p.reorder != null) await a.sb.from("stock").upsert({ branch_id: branchId, product_id: productId, reorder_level: p.reorder }, { onConflict: "branch_id,product_id" });
    } else if (p.reorder != null) {
      await a.sb.from("stock").upsert({ branch_id: defaultBranch, product_id: productId, reorder_level: p.reorder }, { onConflict: "branch_id,product_id" });
    }
  }

  revalidatePath("/inventory");
  revalidatePath("/setup");
  return {
    ok: `Imported ${created + updated} product${created + updated === 1 ? "" : "s"}${created ? ` · ${created} new` : ""}${updated ? ` · ${updated} updated` : ""}${failed ? ` · ${failed} failed` : ""}.`,
    total: records.length, valid, createCount, updateCount, created, updated, failed,
    skipped: records.length - valid, errors: [...errs, ...failures].slice(0, 100), preview,
    createdIds,
  };
}

export async function importProductSheet(input: {
  filename?: string; base64?: string; mode?: "create" | "upsert"; dryRun?: boolean;
}): Promise<R<any>> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await ctx({ edit: true });
  if ("error" in a) return { error: a.error };
  const filename = (input.filename ?? "").trim();
  if (!filename) return { error: "Choose a file to import." };
  if (!input.base64) return { error: "The file is empty." };
  let buffer: Buffer;
  try { buffer = Buffer.from(input.base64, "base64"); } catch { return { error: "The file could not be read." }; }
  if (!buffer.length) return { error: "The file is empty." };
  if (buffer.length > MAX_FILE_BYTES) return { error: "Files up to 4 MB are supported. Split larger catalogues into smaller files." };

  let rows: string[][];
  try { rows = readSheet(buffer, filename); } catch (e) {
    return { error: e instanceof SheetError ? e.message : "The spreadsheet could not be read." };
  }
  const parsed = sheetToRecords(rows);
  if (parsed.error) return { error: parsed.error, unknownHeaders: parsed.unknownHeaders };
  if (!parsed.records.length) return { error: "No product rows were found. Keep the header row and add at least one product." };
  return applyImport(a, parsed.records, input.mode === "upsert" ? "upsert" : "create", input.dryRun !== false);
}

export async function bulkSaveProducts(input: { rows?: Record<string, string>[] }): Promise<R<any>> {
  const gate = await subscriptionGate(); if (gate) return gate;
  const a = await ctx({ edit: true });
  if ("error" in a) return { error: a.error };
  const rows = Array.isArray(input.rows) ? input.rows : [];
  if (!rows.length) return { error: "Add at least one product." };
  if (rows.length > 100) return { error: "Save up to 100 products per batch." };
  return applyImport(a, rows, "create", false);
}
