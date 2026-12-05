// Server-side spreadsheet helpers. `xlsx` is ~400 KB, so it is imported only
// from server actions — never from a client component.
import * as XLSX from "xlsx";
import { parseCsv, toCsv } from "./product-sheet";

export class SheetError extends Error {}

export function readSheet(buffer: Buffer, filename: string): string[][] {
  const ext = (filename.split(".").pop() ?? "").toLowerCase();
  if (ext === "csv" || ext === "txt") {
    return parseCsv(buffer.toString("utf8"));
  }
  if (ext !== "xlsx" && ext !== "xls" && ext !== "xlsm") {
    throw new SheetError("Choose a .csv, .xlsx or .xls file.");
  }
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(buffer, { type: "buffer", cellDates: false, dense: false });
  } catch {
    throw new SheetError("That spreadsheet could not be read. Re-save it as .xlsx or .csv and try again.");
  }
  const sheetName = wb.SheetNames.find((n) => !/^(instructions|readme|notes)$/i.test(n.trim())) ?? wb.SheetNames[0];
  if (!sheetName) throw new SheetError("The workbook has no sheets.");
  const sheet = wb.Sheets[sheetName];
  if (!sheet) throw new SheetError("The workbook has no readable sheet.");
  const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "", blankrows: false });
  return raw.map((row) => (row ?? []).map((cell) => (cell == null ? "" : String(cell).trim())));
}

export function buildXlsx(rows: (string | number | boolean | null | undefined)[][], widths?: number[]): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  if (widths?.length) ws["!cols"] = widths.map((w) => ({ wch: w }));
  ws["!freeze"] = { xSplit: 0, ySplit: 1 } as any;
  XLSX.utils.book_append_sheet(wb, ws, "Products");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function csvBuffer(rows: (string | number | boolean | null | undefined)[][]): Buffer {
  return Buffer.from("\uFEFF" + toCsv(rows), "utf8");
}
