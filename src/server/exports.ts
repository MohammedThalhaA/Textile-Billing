import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { t, type DB } from "@/db";
import { addDays, dayOf, monthStart, showTime, today } from "@/lib/format";
import { kindWords, offerStates, scopeWords } from "@/lib/offers";
import { modeName, moveNames, type Module, type Right, type Settings } from "@/lib/rules";
import { closedDays } from "./closing";
import type { Me } from "./core";
import { customerList } from "./customers";
import { damageList, supplierReturnList } from "./damage";
import { expenseList } from "./expenses";
import { payList } from "./money";
import { offerRows, scopeNames } from "./offers";
import { bestSellers, ledger, stockReport, toOrder } from "./moving";
import { addUp, byCashier, byCategory, byHour, bySeller, cameBack, commissionOf, dayRows, exchanges, hourName, howPaid, refunds, storeCredit, topCustomers } from "./reports";
import { billList } from "./selling";
import type { Out } from "./sheet";
import { buyersSold, itemsSold } from "./wholesale";

export type Ask = { db: DB; me: Me; set: Settings; q: URLSearchParams };
type Sheet = { right?: Right; module?: Module; owner?: boolean; make: (x: Ask) => Promise<Out[]> };

const main = sql<string>`(select c.name from categories c where c.id = products.category_id)`, sub = sql<string>`(select c.name from categories c where c.id = products.subcategory_id)`;
/** The same columns as the import, so that this file can be changed in Excel and brought back */
export const productHeads = ["Product Name", "Article", "Category", "Subcategory", "Brand", "Colour", "Size", "Fit", "Fabric", "Pattern", "Barcode", "Qty", "Cost", "Selling Price", "MRP", "Wholesale", "Offer %", "Reorder"];
const productRows = async ({ db, me, set }: Ask) => {
  const cost = me.role !== "cashier" || set.rules.cashierProfit;
  const rows = await db.select({ p: t.products, v: t.variants, main, sub }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(eq(t.variants.branchId, me.branchId), eq(t.variants.active, true), eq(t.products.active, true))).orderBy(asc(t.products.name), asc(t.products.id), asc(t.variants.sort), asc(t.variants.id));
  return rows.map(({ p, v, main, sub }) => [p.name, p.code, main, sub, p.brand, v.colour, v.size, p.fit, p.fabric, p.pattern, v.barcode, v.stock, cost ? v.cost : null, v.price, v.mrp, v.wholesale || null, p.offer / 100 || null, v.reorder]);
};

const isDay = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const timeOf = (q: URLSearchParams) => ({ from: isDay(q.get("from")) || monthStart(today()), to: isDay(q.get("to")) || today() });
const dayHeads = ["Date", "Bills", "Pieces", "Gross sales", "Discount", "Returns", "Net sales", "Cost", "Gross profit"], dayMoney = [3, 4, 5, 6, 7, 8];
const dayRow = (name: string, d: ReturnType<typeof addUp>) => [name, d.bills, d.pieces, d.gross, d.off, d.returns, d.net, d.cost - d.backCost, d.profit];

export const sheets: Record<string, Sheet> = {
  template: { right: "products.edit", make: async () => [{ name: "Products", heads: [...productHeads, "Supplier"], rows: [
    ["Sample Oxford shirt", "OX-204", "Shirts", "Formal", "Sample brand", "Sky", "40", "Slim", "Cotton", "Plain", "", 8, 78000, 149900, 179900, 110000, null, 2, "Sample supplier"],
    ["Sample Oxford shirt", "OX-204", "Shirts", "Formal", "Sample brand", "Sky", "42", "Slim", "Cotton", "Plain", "", 6, 78000, 149900, 179900, 110000, null, 2, "Sample supplier"],
  ], money: [12, 13, 14, 15] }] },
  // Can be filled in and brought back as it is: what the shop has already is not made twice
  "categories-sample": { right: "products.edit", make: async () => [{ name: "Categories", heads: ["Category Name", "Parent Category", "Status"], rows: [
    ["Shirts", "", "Active"], ["Casual", "Shirts", "Active"], ["Formal", "Shirts", "Active"],
    ["T-shirts", "", "Active"], ["Polo", "T-shirts", "Active"], ["Round neck", "T-shirts", "Active"],
    ["Trousers", "", "Active"], ["Jeans", "Trousers", "Active"], ["Kurtas", "", "Active"], ["Belts", "", "Active"],
  ] }] },
  stock: { right: "products", make: async (x) => [{ name: "Stock", heads: productHeads, rows: await productRows(x), money: [12, 13, 14, 15] }] },
  bills: { right: "reports", make: async ({ db, me, q }) => {
    const { rows } = await billList(db, me.branchId, { q: q.get("q") ?? "", kind: q.get("kind") === "wholesale" ? "wholesale" : q.get("kind") === "retail" ? "retail" : undefined, from: q.get("from") ?? "", to: q.get("to") ?? "", only: q.get("only") ?? "", size: 50000 });
    return [{ name: "Bills", heads: ["Bill", "Date", "Time", "Customer", "Phone", "Items", "Discount", "Total", "Paid", "Open", "Came back", "Paid by", "Made by"], money: [5, 6, 7, 8, 9, 10], rows: rows.map((b) => [b.code, b.day, showTime(b.at), b.customerName, b.customerPhone, b.gross, b.lineOff + b.offerOff + b.billOff + b.pointsOff, b.total, b.paid, b.due, b.back, b.modes.map(modeName).join(", "), b.who]) }];
  } },
  customers: { right: "reports", module: "customers", make: async ({ db, me, q }) => {
    const kind = q.get("kind") === "wholesale" ? "wholesale" : "retail", { rows } = await customerList(db, me.branchId, { kind, only: q.get("only") ?? "", q: q.get("q") ?? "", size: 50000 });
    return [{ name: kind === "wholesale" ? "Buyers" : "Customers", heads: ["Name", "Phone", "Contact", "Email", "Address", "Birthday", "Wears", "Credit limit", "Balance", "Oldest open bill", "Advance", "Points", "Bought in all", "Last bill"], money: [7, 8, 10, 12],
      rows: rows.map((c) => [c.name, c.phone, c.contact, c.email, c.address, c.birthday, Object.entries(c.measures).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", "), c.limit, c.due, c.since, c.advance, c.points, c.bought - c.back, c.last]) }];
  } },
  payments: { right: "reports", module: "money", make: async ({ db, me, q }) => {
    const time = timeOf(q), [came, went] = await Promise.all([payList(db, me.branchId, { ...time, dir: "in", size: 50000 }), payList(db, me.branchId, { ...time, dir: "out", size: 50000 })]);
    const sheet = (name: string, who: string, list: typeof came) => ({ name, heads: ["Number", "Date", who, "Phone", "Paid by", "Reference", "For", "Amount", "Status", "Note", "Written by"], money: [7], rows: list.rows.map((x) => [x.code, x.day, x.name, x.phone, modeName(x.mode), x.ref, x.papers, x.amount, x.void ? "Cancelled" : "", x.note, x.who]) });
    return [sheet("From customers", "Customer", came), sheet("To suppliers", "Supplier", went)];
  } },
  expenses: { right: "reports", module: "money", make: async ({ db, me, q }) => {
    const list = await expenseList(db, me.branchId, { ...timeOf(q), category: q.get("category") ?? "", size: 50000 });
    return [{ name: "Expenses", heads: ["Number", "Date", "Category", "To whom", "Bill", "Bill date", "Amount", "Paid by", "Status", "What for", "Written by"], money: [6], rows: list.rows.map((x) => [x.code, x.day, x.category, x.vendor, x.billNo, x.billDay, x.amount, modeName(x.mode), x.void ? "Cancelled" : "", x.note, x.who]) },
      { name: "By category", heads: ["Category", "Expenses", "Amount"], money: [2], rows: list.kinds.map((k) => [k.name, k.n, k.sum]) }];
  } },
  analysis: { right: "reports", make: async ({ db, me, set, q }) => {
    const { from, to } = timeOf(q), b = me.branchId;
    const [days, cats, best, people, ways, hours, buyers, floor] = await Promise.all([dayRows(db, b, from, to), byCategory(db, b, from, to), bestSellers(db, b, from, to, 5000), byCashier(db, b, from, to), howPaid(db, b, from, to), byHour(db, b, from, to), topCustomers(db, b, from, to, 5000), bySeller(db, b, from, to)]);
    return [
      { name: "Day by day", heads: dayHeads, money: dayMoney, rows: [...days.map((d) => dayRow(d.day, d)), dayRow("Total", addUp(days))] },
      { name: "Categories", heads: ["Category", "Pieces", "Sales", "Cost", "Gross profit"], money: [2, 3, 4], rows: cats.map((c) => [c.name, c.pieces, c.sum, c.cost, c.sum - c.cost]) },
      { name: "Products", heads: ["Product", "Article", "Pieces", "Sales"], money: [3], rows: best.map((x) => [x.name, x.code, x.sold, x.sum]) },
      { name: "Cashiers", heads: ["Cashier", "Bills", "Average bill", "Gross sales", "Value of returns", "Net"], money: [2, 3, 4, 5], rows: people.map((x) => [x.name, x.bills, x.bills ? Math.round(x.gross / x.bills) : 0, x.gross, x.returns, x.net]) },
      ...(floor.length ? [{ name: "Salespeople", heads: ["Name", "Bills", "Sales", "Value of returns", "Net", "Commission"], money: [2, 3, 4, 5], rows: floor.map((x) => [x.name, x.bills, x.gross, x.returns, x.net, commissionOf(x.net, set.sellers.percent)]) }] : []),
      { name: "How they paid", heads: ["Way", "Bills", "Amount"], money: [2], rows: ways.map((w) => [modeName(w.mode), w.n, w.amount]) },
      { name: "Hours", heads: ["Hour", "Bills", "Sales"], money: [2], rows: hours.map((h) => [hourName(h.hour), h.bills, h.sum]) },
      { name: "Customers", heads: ["Customer", "Phone", "Bills", "Bought"], money: [3], rows: buyers.map((c) => [c.name, c.phone, c.bills, c.sum]) },
    ];
  } },
  wholesale: { right: "reports", module: "wholesale", make: async ({ db, me, q }) => {
    const { from, to } = timeOf(q), b = me.branchId, [buyers, items, days, open] = await Promise.all([buyersSold(db, b, from, to, 50000), itemsSold(db, b, from, to, 50000), dayRows(db, b, from, to, { kind: "wholesale" }), billList(db, b, { kind: "wholesale", from, to, size: 50000 })]);
    return [
      { name: "Buyers", heads: ["Buyer", "Phone", "Invoices", "Gross sales", "Due", "Last invoice"], money: [3, 4], rows: buyers.map((x) => [x.name, x.phone, x.bills, x.sum, x.due, x.last]) },
      { name: "Items", heads: ["Item", "Article", "Pieces", "Sales", "Cost", "Profit"], money: [3, 4, 5], rows: items.map((x) => [x.name, x.code, x.sold, x.sum, x.cost, x.sum - x.cost]) },
      { name: "Invoices", heads: ["Invoice", "Date", "Buyer", "Phone", "Total", "Paid", "Came back", "Balance due", "Pay before", "Transport", "LR number"], money: [4, 5, 6, 7], rows: open.rows.map((x) => [x.code, x.day, x.customerName, x.customerPhone, x.total, x.paid, x.back, x.due, x.dueDay, x.transport, x.lr]) },
      { name: "Day by day", heads: dayHeads, money: dayMoney, rows: [...days.map((d) => dayRow(d.day, d)), dayRow("Total", addUp(days))] },
    ];
  } },
  offers: { right: "reports", module: "offers", make: async ({ db, me }) => {
    const rows = await offerRows(db, me.branchId), names = await scopeNames(db, me.branchId, rows.map((o) => o.rule));
    return [{ name: "Offers", heads: ["Promotion", "Type", "Good for", "From", "To", "Status", "Uses", "Discount given", "Sales"], money: [7, 8], rows: rows.map((o) => [o.name, kindWords(o.type, o.rule), scopeWords(o.rule, names), o.from, o.to, offerStates[o.state], o.used, o.given, o.sales]) }];
  } },
  closings: { right: "cash", module: "dayclose", make: async ({ db, me, set }) => {
    const { rows } = await closedDays(db, me.branchId, { size: 5000 }), profit = me.role !== "cashier" || set.rules.cashierProfit;
    return [{ name: "Closed days", heads: ["Date", "Status", "Bills", "Gross sales", "Returns", "Net sales", "Expected cash", "Counted", "Difference", ...(profit ? ["Gross profit"] : []), "Closed by", "Approved by", "Note"], money: [3, 4, 5, 6, 7, 8, ...(profit ? [9] : [])],
      rows: rows.map((r) => [r.day, r.status === "open" ? "Not closed" : r.status === "sent" ? "Waits for approval" : "Approved", r.bills, r.gross, r.returns, r.net, r.expected, r.counted, r.counted === null ? null : r.counted - r.expected!, ...(profit ? [r.profit] : []), r.by, r.boss ?? "", r.note]) }];
  } },
  returns: { right: "reports", make: async ({ db, me, q }) => {
    const { from, to } = timeOf(q), b = me.branchId;
    const [came, swaps, paid, credit, days, people] = await Promise.all([cameBack(db, b, from, to, 50000), exchanges(db, b, from, to, 50000), refunds(db, b, from, to, 50000), storeCredit(db, b), dayRows(db, b, from, to), byCashier(db, b, from, to)]);
    return [
      { name: "What came back", heads: ["Return", "Date", "Old bill", "Sold on", "Customer", "Product", "Colour", "Size", "Pieces", "Amount", "Reason", "Condition", "Cashier"], money: [9], rows: came.map((x) => [x.code, x.day, x.bill, x.sold, x.customer, x.name, x.colour, x.size, x.qty, x.total, x.reason, x.condition === "good" ? "Good" : "Damaged", x.who]) },
      { name: "Exchanges", heads: ["Return", "Date", "Old bill", "New bill", "Customer", "New goods", "Came back", "Customer paid", "Paid back or kept", "Cashier"], money: [5, 6, 7, 8], rows: swaps.map((x) => [x.code, x.day, x.old, x.fresh, x.customer, x.bought, x.back, x.bought - x.used, x.refund + x.advance, x.who]) },
      { name: "Money paid back", heads: ["Refund", "Date", "Return", "Old bill", "Customer", "Paid by", "Reference", "Amount", "Done by"], money: [7], rows: paid.map((x) => [x.code, x.day, x.back, x.bill, x.customer, modeName(x.mode), x.ref, x.amount, x.who]) },
      { name: "Store credit", heads: ["Customer", "Phone", "Given", "Used", "Left"], money: [2, 3, 4], rows: credit.map((x) => [x.name, x.phone, x.given, x.used, x.left]) },
      { name: "Profit by day", heads: dayHeads, money: dayMoney, rows: [...days.map((d) => dayRow(d.day, d)), dayRow("Total", addUp(days))] },
      { name: "Cashiers", heads: ["Cashier", "Bills", "Gross sales", "Returns", "Value of returns", "Net"], money: [2, 4, 5], rows: people.map((x) => [x.name, x.bills, x.gross, x.backs, x.returns, x.net]) },
    ];
  } },
  ledger: { right: "products", module: "stock", make: async ({ db, me, q }) => {
    const days = q.get("days") ?? "30";
    const rows = await ledger(db, me.branchId, { productId: Number(q.get("product")) || 0, variantId: Number(q.get("size")) || 0, group: q.get("kind") ?? "", days: days === "all" ? null : Number(days) || 30, q: q.get("q") ?? "", size: 50000 });
    return [{ name: "Stock ledger", heads: ["Date", "Time", "Product", "Article", "Colour", "Size", "What", "Paper", "Change", "Before", "After", "Who", "Reason"], rows: rows.map(({ m, ...r }) => [dayOf(m.at), showTime(m.at), r.name, r.code, r.colour, r.size, moveNames[m.kind] ?? m.kind, m.ref, m.qty, m.before, m.after, r.who, m.reason]) }];
  } },
  order: { right: "reports", make: async ({ db, me }) => {
    const rows = (await toOrder(db, me.branchId)).filter((r) => r.low);
    return [{ name: "What to order", heads: ["Product", "Article", "Colour", "Size", "Category", "Stock", "Order below", "Sold in 30 days", "Ordered already", "Order", "Supplier", "Phone", "Cost", "Value"], money: [12, 13], rows: rows.map((r) => [r.name, r.code, r.colour, r.size, r.category, r.stock, r.reorder, r.sold, r.ordered || null, r.order, r.supplier, r.phone, r.cost, r.cost * r.order]) }];
  } },
  moving: { right: "reports", make: async ({ db, me, q }) => {
    const rows = await stockReport(db, me.branchId, isDay(q.get("from")) || addDays(today(), -29)), names = { fast: "Fast", slow: "Slow", none: "Not at all", new: "New" };
    return [{ name: "Stock report", heads: ["Product", "Article", "Category", "In stock", "Value at cost", "Sold", "Bills", "Sales", "Last sold", "Days since", "Status"], money: [4, 7], rows: rows.map((r) => [r.name, r.code, r.category, r.stock, r.value, r.sold, r.bills, r.sum, r.last, r.days, names[r.pace]]) }];
  } },
  damage: { right: "reports", module: "damage", make: async ({ db, me }) => {
    const [list, backs] = await Promise.all([damageList(db, me.branchId, { limit: 50000 }), supplierReturnList(db, me.branchId, 50000)]), names = { kept: "In the shop", sent: "Sent back", settled: "Settled", written: "Written off", fixed: "Repaired" };
    return [
      { name: "Damaged", heads: ["Number", "Date", "Product", "Article", "Colour", "Size", "Pieces", "Kind", "Reason", "Supplier", "Status", "Value", "Note", "Noted by"], money: [11], rows: list.map((d) => [d.code, d.day, d.name, d.article, d.colour, d.size, d.qty, d.kind, d.reason, d.supplier, names[d.status], d.qty * d.cost, d.note, d.who]) },
      { name: "Sent back", heads: ["Return", "Date", "Supplier", "Product", "Article", "Colour", "Size", "Reason", "Sent", "Came", "Waiting", "Value"], money: [11], rows: backs.map((b) => [b.ret.code, b.ret.day, b.supplier, b.name, b.article, b.colour, b.size, b.reason, b.qty, b.replaced, b.ret.status === "done" ? 0 : Math.max(0, b.qty - b.replaced), b.qty * b.cost]) },
    ];
  } },
};
