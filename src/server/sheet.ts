import ExcelJS from "exceljs";
import { Stop } from "@/lib/stop";

/** Reads an Excel or CSV file into lines of text */
export async function readSheet(file: File): Promise<{ heads: string[]; rows: string[][]; first: number }> {
  if (!file.size) throw new Stop("This file is empty.");
  if (file.size > 10e6) throw new Stop("This file is larger than 10 MB. Please split it.");
  const data = Buffer.from(await file.arrayBuffer());
  const lines = data[0] === 0x50 && data[1] === 0x4b ? await fromExcel(data) : data[0] === 0xd0 && data[1] === 0xcf ? old() : fromCsv(data);
  // Titles such as the name of the shop may stand above the table. The head is the first line that is nearly as wide as the widest.
  const wide = (r: string[]) => r.filter(Boolean).length;
  const most = Math.max(0, ...lines.slice(0, 15).map(wide));
  const at = lines.findIndex((r) => wide(r) >= Math.max(2, most * 0.6));
  if (at < 0) throw new Stop("No table was found in this file. The first line should hold the names of the columns.");
  const width = Math.max(...lines.slice(at).map((r) => r.length));
  const heads = Array.from({ length: width }, (_, i) => lines[at][i] || "");
  const rows = lines.slice(at + 1).map((r) => heads.map((_, i) => r[i] ?? ""));
  while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
  if (!rows.length) throw new Stop("Below the names of the columns there are no rows.");
  if (rows.length > 20000) throw new Stop("This file has more than 20,000 rows. Please split it.");
  return { heads, rows, first: at + 2 };
}
const old = (): never => { throw new Stop("This is an old Excel file (.xls). Open it in Excel and save it as .xlsx, then try again."); };

async function fromExcel(data: Buffer) {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new Stop("This file could not be opened. Is it really an Excel file?");
  }
  const sheet = book.worksheets.filter((s) => s.actualRowCount > 0).sort((a, b) => b.actualRowCount - a.actualRowCount)[0];
  if (!sheet) throw new Stop("This file is empty.");
  const out: string[][] = [];
  for (let r = 1; r <= Math.min(sheet.rowCount, 20100); r++) {
    const row = sheet.getRow(r);
    out.push(Array.from({ length: Math.min(sheet.columnCount, 80) }, (_, c) => cellText(row.getCell(c + 1).value)));
  }
  return out;
}
function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return String(Math.round(v * 1e6) / 1e6);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((x) => x.text).join("").trim();
    if ("result" in v || "formula" in v) return cellText((v as { result?: ExcelJS.CellValue }).result ?? "");
    if ("text" in v) return cellText(v.text as ExcelJS.CellValue);
    return "";
  }
  return String(v).normalize("NFC").trim();
}

export function fromCsv(data: Buffer) {
  let text = data[0] === 0xff && data[1] === 0xfe ? data.toString("utf16le") : data.toString("utf8");
  // Not UTF-8: written by an old Excel in the letters of Windows
  if (text.includes("\ufffd")) text = new TextDecoder("windows-1252").decode(data);
  text = text.replace(/^\ufeff/, "");
  const head = text.slice(0, 2000);
  const sign = [",", ";", "\t", "|"].map((s) => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = [];
  let row: string[] = [], cell = "", inside = false;
  const end = () => { row.push(cell.normalize("NFC").trim()); cell = ""; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inside) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') inside = false; else cell += c;
    } else if (c === '"' && !cell) inside = true;
    else if (c === sign) end();
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; end(); out.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { end(); out.push(row); }
  return out;
}

export type Out = { name: string; heads: string[]; rows: (string | number | null | undefined)[][]; money?: number[]; wide?: number[] };
/** Makes an Excel file. Money columns come in paise and are written in rupees. */
export async function writeSheet(sheets: Out[], file = sheets[0].name): Promise<Response> {
  const book = new ExcelJS.Workbook();
  for (const s of sheets) {
    const sheet = book.addWorksheet(s.name.slice(0, 31).replace(/[\\/*?:[\]]/g, " "), { views: [{ state: "frozen", ySplit: 1 }] });
    const pay = new Set(s.money ?? []);
    sheet.addRow(s.heads);
    for (const r of s.rows) sheet.addRow(r.map((x, i) => (pay.has(i) && typeof x === "number" ? x / 100 : safe(x))));
    sheet.getRow(1).font = { bold: true };
    s.heads.forEach((h, i) => {
      const col = sheet.getColumn(i + 1);
      if (pay.has(i)) col.numFmt = "#,##0.00";
      col.width = Math.min(40, Math.max(h.length + 3, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length + 2)));
    });
  }
  const data = await book.xlsx.writeBuffer();
  return new Response(data as ArrayBuffer, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${encodeURIComponent(file.toLowerCase().replace(/\s+/g, "-"))}.xlsx"`, "cache-control": "no-store" } });
}
const safe = (x: string | number | null | undefined) => x ?? "";
