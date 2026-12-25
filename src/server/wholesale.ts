import { and, desc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { countBill } from "@/lib/bill";
import { day, idOf, someId, text, z } from "@/lib/fields";
import { today } from "@/lib/format";
import type { Settings } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import type { PaperBill } from "@/ui/paper";
import { buyerOf, type Buyer } from "./customers";
import { itemsOf, ofToday, type Item } from "./items";
import { log, nextCode, variantsOf } from "./shared";

const b = t.bills, l = t.billLines, v = t.variants, p = t.products;
const big = (x: SQL) => sql<number>`coalesce(sum(${x}), 0)::float8`.mapWith(Number);

/** What an invoice form is filled with: from a quotation, from an old invoice, or from what was put aside */
export type StartLine = { variantId: number; qty: number; price: number | null; off: number };
export type Start = { from: string; buyer: Buyer | null; lines: StartLine[]; items: Item[]; quoteId: number | null; note: string; charges: number };

/** The price that this buyer has paid last for each article, and the last invoice */
export async function buyerPast(db: DB, branchId: number, customerId: number) {
  const mine = and(eq(b.branchId, branchId), eq(b.customerId, customerId), eq(b.kind, "wholesale"));
  const [prices, [last]] = await Promise.all([
    db.selectDistinctOn([v.productId], { productId: v.productId, rate: l.rate, day: b.day }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(v, eq(v.id, l.variantId)).where(mine).orderBy(v.productId, desc(b.id), desc(l.id)),
    db.select({ id: b.id, code: b.code, day: b.day, total: b.total }).from(b).where(mine).orderBy(desc(b.id)).limit(1),
  ]);
  return { prices: Object.fromEntries(prices.map((x) => [x.productId, { rate: x.rate, day: x.day }])), last: last ?? null };
}
export type Past = Awaited<ReturnType<typeof buyerPast>>;

const itemsFor = async (db: DB, branchId: number, ids: number[]) => {
  const have = await itemsOf(db, branchId, { ids });
  return (await Promise.all([...new Set(have.map((i) => i.productId))].map((productId) => itemsOf(db, branchId, { productId })))).flat();
};
/** The same goods once more */
export async function startAgain(db: DB, branchId: number, billId: number): Promise<Start | null> {
  const [bill] = await db.select().from(b).where(and(eq(b.id, billId), eq(b.branchId, branchId), eq(b.kind, "wholesale")));
  if (!bill) return null;
  const lines = (await db.select().from(l).where(eq(l.billId, bill.id))).filter((x) => x.variantId);
  const now = await ofToday(db, branchId, lines.map((x) => x.variantId!)), items = await itemsFor(db, branchId, lines.map((x) => now(x.variantId!)));
  // Prices of today, not the old ones. The old one stands beside it.
  return { from: bill.code, buyer: bill.customerId ? await buyerOf(db, branchId, bill.customerId) : null, lines: lines.map((x) => ({ ...x, variantId: now(x.variantId!) })).filter((x) => items.some((i) => i.id === x.variantId)).map((x) => ({ variantId: x.variantId, qty: x.qty, price: null, off: 0 })), items, quoteId: null, note: "", charges: 0 };
}

/* ---------- Quotations ---------- */
type Kept = { lines: StartLine[]; paper: Pick<PaperBill, "lines" | "gross" | "taken" | "round" | "charges" | "total"> };
const amount = z.number().int().min(0).max(1e11);
export const quoteShape = z.object({
  customerId: idOf("the buyer"), until: day("Valid until"), note: text("Note", { max: 300 }), charges: amount.default(0), id: someId.default(null),
  billOff: z.object({ kind: z.enum(["percent", "rupees"]), value: amount }).nullable().default(null),
  lines: z.array(z.object({ variantId: z.number().int().positive(), qty: z.number().int().min(1).max(100000), price: amount.nullable(), off: z.object({ kind: z.enum(["percent", "rupees"]), value: amount }).nullable() })).min(1, "Add an item first.").max(500),
});
type Who = { id: number; branchId: number; name: string };
/** Prices on paper, before anything is sold. The stock stays as it is. */
export async function saveQuote(tx: Tx, who: Who, set: Settings, x: z.output<typeof quoteShape>) {
  const buyer = await buyerOf(tx, who.branchId, x.customerId);
  if (!buyer) throw new Stop("Choose the buyer again.", { ask: "customer" });
  if (x.until < today()) throw new Stop("The quotation has to be good for some days.", { field: "until" });
  const rows = await variantsOf(tx, who.branchId, x.lines.map((i) => i.variantId));
  const lines = x.lines.map((i) => { const r = rows.get(i.variantId)!; return { ...i, r, rate: i.price ?? (r.wholesale || r.price), productId: r.productId, categoryId: r.categoryId, subcategoryId: r.subcategoryId, offer: 0 }; });
  const c = countBill(lines, { billOff: x.billOff, charges: x.charges, round: set.rules.round });
  const cart: Kept = {
    lines: lines.map((i, n) => ({ variantId: i.variantId, qty: i.qty, price: i.rate, off: c.lines[n].off })),
    paper: { lines: lines.map((i, n) => ({ name: i.r.name, code: i.r.code, size: i.r.size, colour: i.r.colour, qty: i.qty, rate: i.rate, off: c.lines[n].off, total: c.lines[n].total })), gross: c.gross, taken: c.billOff ? [{ name: "Discount", amount: c.billOff }] : [], round: c.round, charges: c.charges, total: c.total },
  };
  const row = { day: today(), until: x.until, customerId: buyer.id, name: buyer.name, phone: buyer.phone, cart, pieces: c.pieces, total: c.total, note: x.note, userId: who.id };
  if (x.id) {
    const [old] = await tx.update(t.quotes).set(row).where(and(eq(t.quotes.id, x.id), eq(t.quotes.branchId, who.branchId), isNull(t.quotes.billId))).returning();
    if (old) return old;
  }
  const [made] = await tx.insert(t.quotes).values({ ...row, ...(await nextCode(tx, who.branchId, "quote")), branchId: who.branchId }).returning();
  return made;
}
export async function dropQuote(tx: Tx, who: Who, id: number) {
  const [q] = await tx.delete(t.quotes).where(and(eq(t.quotes.id, id), eq(t.quotes.branchId, who.branchId), isNull(t.quotes.billId))).returning();
  if (!q) throw new Stop("This quotation has become an invoice, so it stays.");
  await log(tx, who, "Deleted a quotation", q.code, q.name);
  return q;
}
export type QuoteState = "open" | "over" | "sold";
export async function quoteList(db: DB, branchId: number, x: { q?: string; page?: number; size?: number } = {}) {
  const q = t.quotes, size = x.size ?? 25, page = Math.max(1, x.page ?? 1), like = `%${(x.q ?? "").trim().replace(/[%_\\]/g, "\\$&")}%`;
  const on = and(eq(q.branchId, branchId), x.q?.trim() ? or(sql`${q.code} ilike ${like}`, sql`${q.name} ilike ${like}`, sql`${q.phone} like ${like}`) : undefined);
  const [rows, [n], [open]] = await Promise.all([
    db.select({ q, bill: b.code, who: t.users.name }).from(q).leftJoin(b, eq(b.id, q.billId)).innerJoin(t.users, eq(t.users.id, q.userId)).where(on).orderBy(desc(q.id)).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(q).where(on),
    db.select({ n: sql<number>`count(*)::int`, sum: big(sql`${q.total}`) }).from(q).where(and(eq(q.branchId, branchId), isNull(q.billId), gte(q.until, today()))),
  ]);
  const now = today();
  return { rows: rows.map(({ q, ...r }) => ({ ...q, ...r, state: (q.billId ? "sold" : (q.until ?? now) < now ? "over" : "open") as QuoteState })), all: n.n, page, size, open };
}
export type QuoteRow = Awaited<ReturnType<typeof quoteList>>["rows"][number];
export async function quoteOf(db: DB, branchId: number, id: number) {
  const [q] = await db.select({ q: t.quotes, who: t.users.name, branch: { name: t.branches.name, address: t.branches.address, phone: t.branches.phone }, address: t.customers.address, shipping: t.customers.shipping }).from(t.quotes).innerJoin(t.users, eq(t.users.id, t.quotes.userId)).innerJoin(t.branches, eq(t.branches.id, t.quotes.branchId)).leftJoin(t.customers, eq(t.customers.id, t.quotes.customerId)).where(and(eq(t.quotes.id, id), eq(t.quotes.branchId, branchId)));
  return q ?? null;
}
export async function quotePaper(db: DB, branchId: number, id: number): Promise<PaperBill | null> {
  const x = await quoteOf(db, branchId, id);
  if (!x) return null;
  const { q } = x;
  return { kind: "wholesale", title: "Quotation", until: q.until, code: q.code, at: q.at, day: q.day, late: true, maker: x.who, branch: x.branch, customer: { name: q.name, phone: q.phone, address: x.address ?? "", shipping: x.shipping ?? "" }, ...(q.cart as Kept).paper, pays: [], due: 0, note: q.note };
}
/** The form filled with what was offered, at the offered prices */
export async function startQuote(db: DB, branchId: number, id: number): Promise<Start | null> {
  const x = await quoteOf(db, branchId, id);
  if (!x || x.q.billId) return null;
  const kept = x.q.cart as Kept, now = await ofToday(db, branchId, kept.lines.map((i) => i.variantId)), items = await itemsFor(db, branchId, kept.lines.map((i) => now(i.variantId)));
  return { from: x.q.code, buyer: x.q.customerId ? await buyerOf(db, branchId, x.q.customerId) : null, lines: kept.lines.map((i) => ({ ...i, variantId: now(i.variantId) })).filter((i) => items.some((a) => a.id === i.variantId)), items, quoteId: x.q.id, note: x.q.note, charges: kept.paper.charges ?? 0 };
}

/* ---------- Reports ---------- */
/** Everything that wholesale buyers still have to pay */
export async function stillToCome(db: DB, branchId: number) {
  const late = sql`coalesce(${b.dueDay}, ${b.day} + 30) < ${today()}`;
  const [x] = await db.select({ sum: big(sql`${b.due}`), n: sql<number>`count(*)::int`, late: sql<number>`(count(*) filter (where ${late}))::int`, lateSum: sql<number>`coalesce(sum(${b.due}) filter (where ${late}), 0)::float8`.mapWith(Number) }).from(b).where(and(eq(b.branchId, branchId), eq(b.kind, "wholesale"), gt(b.due, 0)));
  return x;
}
/** Buyer, invoices, sales and what is open in all */
export async function buyersSold(db: DB, branchId: number, from: string, to: string, limit = 200) {
  const c = t.customers, sum = big(sql`${b.total} - (select coalesce(sum(r.total), 0) from returns r where r.bill_id = bills.id)`);
  return db.select({ id: c.id, name: c.name, phone: c.phone, bills: sql<number>`count(*)::int`, sum, last: sql<string>`max(${b.day})`, due: sql<number>`coalesce((select sum(x.due) from bills x where x.customer_id = customers.id), 0)::float8`.mapWith(Number) })
    .from(b).innerJoin(c, eq(c.id, b.customerId)).where(and(eq(b.branchId, branchId), eq(b.kind, "wholesale"), gte(b.day, from), lte(b.day, to))).groupBy(c.id).orderBy(desc(sum)).limit(limit);
}
/** Item, pieces, sales and profit, less what came back */
export async function itemsSold(db: DB, branchId: number, from: string, to: string, limit = 200) {
  const left = sql`(${l.qty} - ${l.returned})`, sold = big(left), sum = big(sql`(${l.total} - ${l.share}) * ${left} / ${l.qty}`), cost = big(sql`${l.cost} * ${left}`);
  return db.select({ id: p.id, name: p.name, code: p.code, art: p.art, photoId: p.photoId, sold, sum, cost }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(v, eq(v.id, l.variantId)).innerJoin(p, eq(p.id, v.productId))
    .where(and(eq(b.branchId, branchId), eq(b.kind, "wholesale"), gte(b.day, from), lte(b.day, to), gt(l.qty, l.returned))).groupBy(p.id).orderBy(desc(sum)).limit(limit);
}
/** Credit notes of wholesale, one row for each */
export async function creditNotes(db: DB, branchId: number, x: { page?: number; size?: number } = {}) {
  const r = t.returns, size = x.size ?? 25, page = Math.max(1, x.page ?? 1), on = and(eq(r.branchId, branchId), eq(b.kind, "wholesale"));
  const [rows, [n]] = await Promise.all([
    db.select({ r, bill: b.code, buyer: b.customerName }).from(r).innerJoin(b, eq(b.id, r.billId)).where(on).orderBy(desc(r.id)).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int`, sum: big(sql`${r.total}`) }).from(r).innerJoin(b, eq(b.id, r.billId)).where(on),
  ]);
  const lines = rows.length ? await db.select().from(t.returnLines).where(inArray(t.returnLines.returnId, rows.map((x) => x.r.id))) : [];
  return { rows: rows.map(({ r, ...o }) => { const mine = lines.filter((i) => i.returnId === r.id), n = (c: string) => mine.filter((i) => i.condition === c).reduce((a, i) => a + i.qty, 0); return { ...r, ...o, good: n("good"), damaged: n("damaged"), reasons: [...new Set(mine.map((i) => i.reason).filter(Boolean))].join(", "), names: [...new Set(mine.map((i) => i.name))].join(", ") }; }), all: n.n, sum: n.sum, page, size };
}
