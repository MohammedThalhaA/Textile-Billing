import { and, asc, desc, eq, gt, gte, inArray, ne, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { addDays, dayOf, daysBetween, many, today } from "@/lib/format";
import { moveGroups } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { productFits } from "./products";
import { log } from "./shared";

/* How things sell. "Sold" is always without what came back. */
const p = t.products, v = t.variants, l = t.billLines, b = t.bills;
const big = (x: ReturnType<typeof sql>) => sql<number>`coalesce(sum(${x}), 0)::float8`.mapWith(Number);
const category = sql<string>`coalesce((select c.name from categories c where c.id = products.category_id), '')`;

/* ---------- The stock report ---------- */
export type Pace = "fast" | "slow" | "none" | "new";
export type Moving = { id: number; name: string; code: string; art: string; photoId: number | null; category: string; supplierId: number | null; stock: number; value: number; sold: number; sum: number; bills: number; last: string | null; days: number; pace: Pace };
/** fast = the products that bring the first 70% of the sales; none = nothing sold in 90 days; new = came in less than 90 days ago and not sold yet */
export async function stockReport(db: DB, branchId: number, from: string): Promise<Moving[]> {
  const mine = and(eq(b.branchId, branchId), ne(b.kind, "opening"));
  const [rows, sold, last] = await Promise.all([
    db.select({ id: p.id, name: p.name, code: p.code, art: p.art, photoId: p.photoId, supplierId: p.supplierId, category, at: p.at, bought: p.bought, stock: big(sql`${v.stock}`), value: big(sql`greatest(${v.stock}, 0) * ${v.cost}`) }).from(p).innerJoin(v, and(eq(v.productId, p.id), eq(v.active, true))).where(and(eq(p.branchId, branchId), eq(p.active, true))).groupBy(p.id),
    db.select({ id: v.productId, sold: big(sql`${l.qty} - ${l.returned}`), sum: big(sql`(${l.total} - ${l.share}) * (${l.qty} - ${l.returned}) / ${l.qty}`), bills: sql<number>`count(distinct ${b.id})::int` }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(v, eq(v.id, l.variantId)).where(and(mine, gte(b.day, from), gt(l.qty, l.returned))).groupBy(v.productId),
    db.select({ id: v.productId, last: sql<string>`max(${b.day})::text` }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(v, eq(v.id, l.variantId)).where(and(mine, gt(l.qty, l.returned))).groupBy(v.productId),
  ]);
  const s = new Map(sold.map((x) => [x.id, x])), z = new Map(last.map((x) => [x.id, x.last])), now = today();
  const list = rows.map(({ at, bought, ...r }) => {
    const x = s.get(r.id), day = z.get(r.id) ?? null, days = daysBetween(day ?? [dayOf(at), bought ?? ""].sort()[1], now);
    return { ...r, sold: x?.sold ?? 0, sum: x?.sum ?? 0, bills: x?.bills ?? 0, last: day, days, pace: (days > 90 ? "none" : day ? "slow" : "new") as Pace };
  }).sort((m, n) => n.sum - m.sum || n.sold - m.sold || n.days - m.days);
  const all = list.reduce((a, x) => a + x.sum, 0);
  let run = 0;
  for (const x of list) { if (x.sum > 0 && run < all * 0.7) x.pace = "fast"; run += x.sum; }
  return list;
}

/* ---------- What to order ---------- */
export type ToOrder = { id: number; productId: number; name: string; code: string; colour: string; size: string; art: string; photoId: number | null; category: string; stock: number; reorder: number; ordered: number; orderedOn: string | null; cost: number; supplierId: number | null; supplier: string; phone: string; sold: number; days: number | null; order: number; low: boolean };
const month = () => addDays(today(), -29);
const pace = (db: DB, branchId: number) => db.select({ id: l.variantId, sold: big(sql`${l.qty} - ${l.returned}`).as("sold") }).from(l).innerJoin(b, eq(b.id, l.billId)).where(and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, month()))).groupBy(l.variantId).as("pace");
/** Below the number of the product, or gone within a week at the speed of the last 30 days */
const low = (s: ReturnType<typeof pace>) => sql<boolean>`((${v.reorder} > 0 and ${v.stock} < ${v.reorder}) or (coalesce(${s.sold}, 0) > 0 and ${v.stock} * 30 <= ${s.sold} * 7))`;
// What is left of a former price is not ordered again
const on = (branchId: number) => and(eq(v.branchId, branchId), eq(v.active, true), eq(v.old, false), eq(p.active, true));
export async function orderCount(db: DB, branchId: number) {
  const s = pace(db, branchId);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(v).innerJoin(p, eq(p.id, v.productId)).leftJoin(s, eq(s.id, v.id)).where(and(on(branchId), low(s)));
  return r.n;
}
/** low = should be ordered now. The others sell, and are there to see what will be out next. */
export async function toOrder(db: DB, branchId: number): Promise<ToOrder[]> {
  const s = pace(db, branchId);
  const rows = await db.select({
    id: v.id, productId: p.id, name: p.name, code: p.code, colour: v.colour, size: v.size, art: p.art, photoId: p.photoId, category, stock: v.stock, reorder: v.reorder, ordered: v.ordered, orderedOn: v.orderedOn, cost: v.cost,
    supplierId: p.supplierId, supplier: sql<string>`coalesce(${t.suppliers.name}, '')`, phone: sql<string>`coalesce(${t.suppliers.phone}, '')`, sold: sql<number>`coalesce(${s.sold}, 0)::float8`.mapWith(Number), low: low(s),
  }).from(v).innerJoin(p, eq(p.id, v.productId)).leftJoin(s, eq(s.id, v.id)).leftJoin(t.suppliers, eq(t.suppliers.id, p.supplierId)).where(and(on(branchId), sql`(${low(s)} or coalesce(${s.sold}, 0) > 0)`)).orderBy(asc(p.name), asc(p.id), asc(v.colour), asc(v.sort));
  return rows.map((r) => {
    const stock = Math.max(0, r.stock);
    // Enough for the next 30 days, and the lowest stock is still on the shelf after that
    return { ...r, days: r.sold ? Math.floor((stock * 30) / r.sold) : null, order: Math.max(0, r.sold + r.reorder - r.stock - r.ordered) };
  });
}
/** The list went to the supplier. It is remembered, so that nobody orders the same twice. */
export async function markOrdered(tx: Tx, who: { id: number; branchId: number }, list: { id: number; qty: number }[], about: string) {
  const rows = list.filter((x) => x.qty > 0);
  if (!rows.length) throw new Stop("Write how many pieces to order.");
  const mine = await tx.select({ id: v.id }).from(v).where(and(eq(v.branchId, who.branchId), inArray(v.id, rows.map((r) => r.id))));
  if (mine.length !== new Set(rows.map((r) => r.id)).size) throw new Stop("One of the products does not belong to this branch.");
  for (const r of rows) await tx.update(v).set({ ordered: sql`${v.ordered} + ${r.qty}`, orderedOn: today() }).where(eq(v.id, r.id));
  await log(tx, who, "Ordered from a supplier", about, many(rows.reduce((a, r) => a + r.qty, 0), "piece"));
}
export const forgetOrder = async (tx: Tx, who: { branchId: number }, id: number) => void (await tx.update(v).set({ ordered: 0, orderedOn: null }).where(and(eq(v.id, id), eq(v.branchId, who.branchId))));

/** What sold most, for the dashboard and the analysis */
export const bestSellers = (db: DB, branchId: number, from: string, to: string, limit = 6, kind?: "retail" | "wholesale") => {
  const sold = big(sql`${l.qty} - ${l.returned}`), sum = big(sql`(${l.total} - ${l.share}) * (${l.qty} - ${l.returned}) / ${l.qty}`);
  return db.select({ id: p.id, name: p.name, code: p.code, art: p.art, photoId: p.photoId, sold, sum }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(v, eq(v.id, l.variantId)).innerJoin(p, eq(p.id, v.productId))
    .where(and(eq(b.branchId, branchId), ne(b.kind, "opening"), kind ? eq(b.kind, kind) : undefined, gte(b.day, from), sql`${b.day} <= ${to}`, gt(l.qty, l.returned))).groupBy(p.id).orderBy(desc(sold), desc(sum)).limit(limit);
};

/* ---------- The stock ledger: each piece that came or went ---------- */
export type LedgerAsk = { productId?: number; variantId?: number; group?: string; days?: number | null; q?: string; size?: number; page?: number };
export function ledger(db: DB, branchId: number, x: LedgerAsk) {
  const m = t.moves, size = x.size ?? 50, kinds = moveGroups[x.group ?? ""]?.kinds;
  return db.select({
    m, name: p.name, code: p.code, art: p.art, photo: p.photoId, pid: p.id, size: v.size, colour: v.colour, who: t.users.name, all: sql<number>`(count(*) over())::int`,
    /** The bill whose goods came back */
    bill: sql<number | null>`case when moves.kind = 'return' then (select r.bill_id from returns r where r.id = moves.ref_id) end`,
  }).from(m).innerJoin(v, eq(v.id, m.variantId)).innerJoin(p, eq(p.id, v.productId)).leftJoin(t.users, eq(t.users.id, m.userId)).where(and(
    eq(m.branchId, branchId), x.productId ? eq(v.productId, x.productId) : undefined, x.variantId ? eq(m.variantId, x.variantId) : undefined, productFits(x.q ?? ""), kinds ? inArray(m.kind, kinds) : undefined,
    x.days ? gte(m.at, new Date(`${addDays(today(), -x.days)}T00:00:00+05:30`)) : undefined,
  )).orderBy(desc(m.id)).limit(size).offset((Math.max(1, x.page ?? 1) - 1) * size);
}
