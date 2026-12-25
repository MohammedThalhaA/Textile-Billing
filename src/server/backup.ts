import ExcelJS from "exceljs";
import { PassThrough, Readable } from "node:stream";
import { asc, eq, gt, sql } from "drizzle-orm";
import { t, type DB } from "@/db";
import { dayOf, showTime, today } from "@/lib/format";
import { kindWords } from "@/lib/offers";
import { modeName, moveNames, roles } from "@/lib/rules";

/* Everything the shop has written down, in one Excel file. The tables are read and written in small parts, so that also a shop with
   years of bills gets its file without filling the memory. Passwords, PINs and pictures are not in it. */
type Cell = string | number | null | undefined;
type Row = { id: number; cells: Cell[] };
type Part = { name: string; heads: string[]; money?: number[]; next: (after: number) => Promise<Row[]> };
const step = 2000;
const yes = (x: boolean) => (x ? "Yes" : "");
const at = (x: Date | null) => (x ? `${dayOf(x)}, ${showTime(x)}` : "");
const kinds: Record<string, string> = { sale: "Bill", due: "Open bills", advance: "Advance", refund: "Paid back", supplier: "Supplier", expense: "Expense", retail: "Counter", wholesale: "Wholesale", opening: "Open from before" };

function parts(db: DB): Part[] {
  const place = t.branches.name, who = t.users.name;
  const main = sql<string>`coalesce((select c.name from categories c where c.id = products.category_id), '')`, sub = sql<string>`coalesce((select c.name from categories c where c.id = products.subcategory_id), '')`;
  return [
    { name: "Products", heads: ["Branch", "Product", "Article", "Category", "Subcategory", "Brand", "Colour", "Size", "Fit", "Fabric", "Pattern", "Item code", "Barcode", "In stock", "Cost", "Selling price", "MRP", "Wholesale", "Offer %", "Order below", "Active"], money: [14, 15, 16, 17], next: async (after) => {
      const v = t.variants, p = t.products;
      return (await db.select({ place, v, p, main, sub }).from(v).innerJoin(p, eq(p.id, v.productId)).innerJoin(t.branches, eq(t.branches.id, v.branchId)).where(gt(v.id, after)).orderBy(asc(v.id)).limit(step))
        .map(({ place, v, p, main, sub }) => ({ id: v.id, cells: [place, p.name, p.code, main, sub, p.brand, v.colour, v.size, p.fit, p.fabric, p.pattern, v.sku, v.barcode, v.stock, v.cost, v.price, v.mrp, v.wholesale, p.offer / 100 || null, v.reorder, yes(p.active && v.active)] }));
    } },
    { name: "Bills", heads: ["Branch", "Bill", "Kind", "Date", "Time", "Customer", "Phone", "Goods", "Discount", "Points used", "Charges", "Round", "Total", "Paid", "Taken off by returns", "Still to pay", "Pay until", "Counter", "Made by", "Sold by", "Added late", "Note"], money: [7, 8, 9, 10, 11, 12, 13, 14, 15], next: async (after) => {
      const b = t.bills;
      return (await db.select({ place, b, counter: t.counters.name, who }).from(b).innerJoin(t.branches, eq(t.branches.id, b.branchId)).leftJoin(t.counters, eq(t.counters.id, b.counterId)).leftJoin(t.users, eq(t.users.id, b.userId)).where(gt(b.id, after)).orderBy(asc(b.id)).limit(step))
        .map(({ place, b, counter, who }) => ({ id: b.id, cells: [place, b.code, kinds[b.kind], b.day, showTime(b.at), b.customerName, b.customerPhone, b.gross, b.lineOff + b.offerOff + b.billOff, b.pointsOff, b.charges, b.round, b.total, b.paid, b.credited, b.due, b.dueDay, counter, who, b.seller, yes(b.late), b.note] }));
    } },
    { name: "Bill items", heads: ["Branch", "Bill", "Date", "Item", "Article", "Colour", "Size", "Pieces", "Came back", "Rate", "Discount", "Share of the bill discount", "Amount", "Cost of one"], money: [9, 10, 11, 12, 13], next: async (after) => {
      const l = t.billLines, b = t.bills;
      return (await db.select({ place, l, code: b.code, day: b.day }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(t.branches, eq(t.branches.id, b.branchId)).where(gt(l.id, after)).orderBy(asc(l.id)).limit(step))
        .map(({ place, l, code, day }) => ({ id: l.id, cells: [place, code, day, l.name, l.code, l.colour, l.size, l.qty, l.returned, l.rate, l.off, l.share, l.total, l.cost] }));
    } },
    { name: "Returns", heads: ["Branch", "Return", "Date", "Old bill", "New bill", "Item", "Colour", "Size", "Pieces", "Amount", "Condition", "Reason", "Written by"], money: [9], next: async (after) => {
      const l = t.returnLines, r = t.returns;
      return (await db.select({ place, l, code: r.code, day: r.day, old: sql<string | null>`(select b.code from bills b where b.id = returns.bill_id)`, fresh: sql<string | null>`(select b.code from bills b where b.id = returns.new_bill_id)`, who }).from(l).innerJoin(r, eq(r.id, l.returnId)).innerJoin(t.branches, eq(t.branches.id, r.branchId)).leftJoin(t.users, eq(t.users.id, r.userId)).where(gt(l.id, after)).orderBy(asc(l.id)).limit(step))
        .map(({ place, l, code, day, old, fresh, who }) => ({ id: l.id, cells: [place, code, day, old, fresh, l.name, l.colour, l.size, l.qty, l.total, l.condition === "good" ? "Good" : "Damaged", l.reason, who] }));
    } },
    { name: "Payments", heads: ["Branch", "Number", "Date", "In or out", "For", "Way", "Amount", "Reference", "Name", "Papers", "Note", "Written by", "Cancelled"], money: [6], next: async (after) => {
      const p = t.payments;
      return (await db.select({ place, p, name: sql<string>`coalesce(${t.customers.name}, ${t.suppliers.name}, '')`, papers: sql<string | null>`(select string_agg(coalesce(b.code, u.code), ', ' order by a.id) from allocations a left join bills b on b.id = a.bill_id left join purchases u on u.id = a.purchase_id where a.payment_id = payments.id)`, who })
        .from(p).innerJoin(t.branches, eq(t.branches.id, p.branchId)).leftJoin(t.customers, eq(t.customers.id, p.customerId)).leftJoin(t.suppliers, eq(t.suppliers.id, p.supplierId)).leftJoin(t.users, eq(t.users.id, p.userId)).where(gt(p.id, after)).orderBy(asc(p.id)).limit(step))
        .map(({ place, p, name, papers, who }) => ({ id: p.id, cells: [place, p.code, p.day, p.dir === "in" ? "In" : "Out", kinds[p.kind], modeName(p.mode), p.amount, p.ref, name, papers, p.note, who, yes(p.void)] }));
    } },
    { name: "Customers", heads: ["Branch", "Kind", "Name", "Contact", "Phone", "Email", "Address", "Delivery address", "Birthday", "Points", "Advance", "Credit limit", "Has to pay", "Sizes", "Note", "Active", "Since"], money: [10, 11, 12], next: async (after) => {
      const c = t.customers;
      return (await db.select({ place, c, due: sql<number>`coalesce((select sum(b.due) from bills b where b.customer_id = customers.id), 0)::float8`.mapWith(Number) }).from(c).innerJoin(t.branches, eq(t.branches.id, c.branchId)).where(gt(c.id, after)).orderBy(asc(c.id)).limit(step))
        .map(({ place, c, due }) => ({ id: c.id, cells: [place, c.kind === "wholesale" ? "Wholesale" : "Counter", c.name, c.contact, c.phone, c.email, c.address, c.shipping, c.birthday, c.points, c.advance, c.limit, due, Object.entries(c.measures).filter(([, x]) => x).map(([k, x]) => `${k} ${x}`).join(", "), c.note, yes(c.active), dayOf(c.at)] }));
    } },
    { name: "Suppliers", heads: ["Branch", "Name", "Phone", "Email", "Address", "Credit limit", "Our credit there", "We have to pay", "Note", "Active"], money: [5, 6, 7], next: async (after) => {
      const s = t.suppliers;
      return (await db.select({ place, s, due: sql<number>`coalesce((select sum(p.due) from purchases p where p.supplier_id = suppliers.id and not p.cancelled), 0)::float8`.mapWith(Number) }).from(s).innerJoin(t.branches, eq(t.branches.id, s.branchId)).where(gt(s.id, after)).orderBy(asc(s.id)).limit(step))
        .map(({ place, s, due }) => ({ id: s.id, cells: [place, s.name, s.phone, s.email, s.address, s.limit, s.advance, due, s.note, yes(s.active)] }));
    } },
    { name: "Purchases", heads: ["Branch", "Purchase", "Supplier", "Their bill", "Bill date", "Came in on", "Goods", "Discount", "Transport and other", "Total", "Paid", "Credit used", "Still to pay", "Note", "Written by", "Cancelled"], money: [6, 7, 8, 9, 10, 11, 12], next: async (after) => {
      const p = t.purchases;
      return (await db.select({ place, p, supplier: t.suppliers.name, who }).from(p).innerJoin(t.branches, eq(t.branches.id, p.branchId)).innerJoin(t.suppliers, eq(t.suppliers.id, p.supplierId)).leftJoin(t.users, eq(t.users.id, p.userId)).where(gt(p.id, after)).orderBy(asc(p.id)).limit(step))
        .map(({ place, p, supplier, who }) => ({ id: p.id, cells: [place, p.code, supplier, p.opening ? "Open from before" : p.invoice, p.invoiceDay, p.day, p.goods, p.off, p.other, p.total, p.paid, p.credited, p.due, p.note, who, yes(p.cancelled)] }));
    } },
    { name: "Purchase items", heads: ["Branch", "Purchase", "Item", "Colour", "Size", "Billed", "Came in", "Buying price", "Discount", "Amount", "Selling price"], money: [7, 8, 9, 10], next: async (after) => {
      const l = t.purchaseLines, p = t.purchases;
      return (await db.select({ place, l, code: p.code }).from(l).innerJoin(p, eq(p.id, l.purchaseId)).innerJoin(t.branches, eq(t.branches.id, p.branchId)).where(gt(l.id, after)).orderBy(asc(l.id)).limit(step))
        .map(({ place, l, code }) => ({ id: l.id, cells: [place, code, l.name, l.colour, l.size, l.billed, l.received, l.rate, l.off, l.total, l.price] }));
    } },
    { name: "Expenses", heads: ["Branch", "Expense", "Date", "Category", "To whom", "Bill number", "Bill date", "Amount", "Paid by", "Note", "Written by", "Cancelled"], money: [7], next: async (after) => {
      const e = t.expenses;
      return (await db.select({ place, e, who }).from(e).innerJoin(t.branches, eq(t.branches.id, e.branchId)).leftJoin(t.users, eq(t.users.id, e.userId)).where(gt(e.id, after)).orderBy(asc(e.id)).limit(step))
        .map(({ place, e, who }) => ({ id: e.id, cells: [place, e.code, e.day, e.category, e.vendor, e.billNo, e.billDay, e.amount, modeName(e.mode), e.note, who, yes(e.void)] }));
    } },
    { name: "Stock ledger", heads: ["Branch", "Date", "Time", "Product", "Article", "Colour", "Size", "What", "Paper", "Change", "Before", "After", "Reason", "Who"], next: async (after) => {
      const m = t.moves, v = t.variants, p = t.products;
      return (await db.select({ place, m, name: p.name, code: p.code, colour: v.colour, size: v.size, who }).from(m).innerJoin(v, eq(v.id, m.variantId)).innerJoin(p, eq(p.id, v.productId)).innerJoin(t.branches, eq(t.branches.id, m.branchId)).leftJoin(t.users, eq(t.users.id, m.userId)).where(gt(m.id, after)).orderBy(asc(m.id)).limit(step))
        .map(({ place, m, name, code, colour, size, who }) => ({ id: m.id, cells: [place, dayOf(m.at), showTime(m.at), name, code, colour, size, moveNames[m.kind] ?? m.kind, m.ref, m.qty, m.before, m.after, m.reason, who] }));
    } },
    { name: "Shifts", heads: ["Branch", "Shift", "Date", "Counter", "Cashier", "Opened", "Closed", "Cash at the start", "Should be", "Counted", "Difference", "Reason"], money: [7, 8, 9, 10], next: async (after) => {
      const s = t.shifts;
      return (await db.select({ place, s, counter: t.counters.name, who }).from(s).innerJoin(t.branches, eq(t.branches.id, s.branchId)).leftJoin(t.counters, eq(t.counters.id, s.counterId)).leftJoin(t.users, eq(t.users.id, s.userId)).where(gt(s.id, after)).orderBy(asc(s.id)).limit(step))
        .map(({ place, s, counter, who }) => { const done = s.status === "closed"; return { id: s.id, cells: [place, s.no, s.day, counter, who, at(s.openedAt), at(s.closedAt), s.opening, done ? s.expected : null, done ? s.counted : null, done ? s.counted - s.expected : null, s.reason] }; });
    } },
    { name: "Cash in and out", heads: ["Branch", "Shift", "When", "In or out", "Amount", "Reason", "Note", "Who"], money: [4], next: async (after) => {
      const m = t.cashMoves;
      return (await db.select({ place, m, no: t.shifts.no, who }).from(m).innerJoin(t.branches, eq(t.branches.id, m.branchId)).leftJoin(t.shifts, eq(t.shifts.id, m.shiftId)).leftJoin(t.users, eq(t.users.id, m.userId)).where(gt(m.id, after)).orderBy(asc(m.id)).limit(step))
        .map(({ place, m, no, who }) => ({ id: m.id, cells: [place, no, at(m.at), m.dir === "in" ? "In" : "Out", m.amount, m.reason, m.note, who] }));
    } },
    { name: "Day closings", heads: ["Branch", "Date", "Bills", "Gross sales", "Returns", "Net sales", "Cash should be", "Counted", "Gross profit", "Approved", "Note", "Closed by"], money: [3, 4, 5, 6, 7, 8], next: async (after) => {
      const d = t.dayCloses;
      return (await db.select({ place, d, who }).from(d).innerJoin(t.branches, eq(t.branches.id, d.branchId)).leftJoin(t.users, eq(t.users.id, d.userId)).where(gt(d.id, after)).orderBy(asc(d.id)).limit(step))
        .map(({ place, d, who }) => ({ id: d.id, cells: [place, d.day, d.bills, d.gross, d.returns, d.net, d.expected, d.counted, d.profit, yes(d.status === "ok"), d.note, who] }));
    } },
    { name: "Offers", heads: ["Branch", "Offer", "What it gives", "From", "To", "Status"], next: async (after) => {
      const o = t.offers;
      return (await db.select({ place, o }).from(o).innerJoin(t.branches, eq(t.branches.id, o.branchId)).where(gt(o.id, after)).orderBy(asc(o.id)).limit(step))
        .map(({ place, o }) => ({ id: o.id, cells: [place, o.name, kindWords(o.type, o.rule), o.from, o.to, o.status === "on" ? "On" : o.status === "draft" ? "Draft" : "Paused"] }));
    } },
    { name: "Staff", heads: ["Name", "Role", "Branch", "Login name", "Phone", "Email", "Active"], next: async (after) => {
      const u = t.users;
      return (await db.select({ id: u.id, name: u.name, role: u.role, username: u.username, phone: u.phone, email: u.email, active: u.active, place }).from(u).leftJoin(t.branches, eq(t.branches.id, u.branchId)).where(gt(u.id, after)).orderBy(asc(u.id)).limit(step))
        .map((u) => ({ id: u.id, cells: [u.name, roles[u.role], u.place ?? "All", u.username, u.phone, u.email, yes(u.active)] }));
    } },
    { name: "Changes", heads: ["Branch", "When", "Who", "What", "About", "Details"], next: async (after) => {
      const a = t.audit;
      return (await db.select({ place, a, who }).from(a).leftJoin(t.branches, eq(t.branches.id, a.branchId)).leftJoin(t.users, eq(t.users.id, a.userId)).where(gt(a.id, after)).orderBy(asc(a.id)).limit(step))
        .map(({ place, a, who }) => ({ id: a.id, cells: [place, at(a.at), who, a.action, a.about, a.detail] }));
    } },
  ];
}

/** Writes the file while it is being sent */
export function everything(db: DB, shop: string): Response {
  const out = new PassThrough(), book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out, useStyles: true, useSharedStrings: false });
  (async () => {
    for (const p of parts(db)) {
      const sheet = book.addWorksheet(p.name, { views: [{ state: "frozen", ySplit: 1 }] }), pay = new Set(p.money ?? []);
      sheet.columns = p.heads.map((h, i) => ({ width: Math.max(12, h.length + 3), ...(pay.has(i) ? { style: { numFmt: "#,##0.00" } } : {}) }));
      const head = sheet.addRow(p.heads);
      head.font = { bold: true };
      head.commit();
      for (let after = 0, n = 1; ; ) {
        const rows = await p.next(after);
        // An Excel sheet has 1,048,576 rows
        for (const r of rows) if (n++ < 1048575) sheet.addRow(r.cells.map((x, i) => (x == null ? "" : pay.has(i) && typeof x === "number" ? x / 100 : x))).commit();
        if (rows.length < step) break;
        after = rows[rows.length - 1].id;
      }
      sheet.commit();
    }
    await book.commit();
  })().catch((e) => out.destroy(e instanceof Error ? e : new Error(String(e))));
  const file = `${shop.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "shop"}-everything-${today()}.xlsx`;
  return new Response(Readable.toWeb(out) as ReadableStream, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${file}"`, "cache-control": "no-store" } });
}
/** When the owner has saved the file the last time */
export const lastBackup = async (db: DB) => (await db.select({ at: sql<Date | null>`max(${t.audit.at})`.mapWith((x) => (x ? new Date(x as string) : null)) }).from(t.audit).where(eq(t.audit.action, "Downloaded everything")))[0].at;
