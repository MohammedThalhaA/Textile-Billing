import { and, desc, eq, gte, isNotNull, lte, ne, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { t, type DB } from "@/db";
import { addDays, monthName, monthStart, shortDay, today, weekday, weekStart } from "@/lib/format";

/* How the numbers are meant, everywhere in the software:
   gross   = what the bills of a day add up to
   returns = the value of the goods that came back on that day, whenever they were sold
   net     = gross - returns
   profit  = net - (cost of what was sold - cost of what came back) */
export type Day = { day: string; bills: number; gross: number; off: number; cost: number; pieces: number; backs: number; returns: number; backCost: number; backPieces: number; net: number; profit: number };
const b = t.bills, r = t.returns;
const big = (x: SQL) => sql<number>`coalesce(sum(${x}), 0)::float8`.mapWith(Number);
export type Slice = { kind?: "retail" | "wholesale"; userId?: number };

export async function dayRows(db: DB, branchId: number, from: string, to: string, x: Slice = {}): Promise<Day[]> {
  const sold = and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, from), lte(b.day, to), x.kind ? eq(b.kind, x.kind) : undefined, x.userId ? eq(b.userId, x.userId) : undefined);
  const back = and(eq(r.branchId, branchId), gte(r.day, from), lte(r.day, to), x.kind ? eq(b.kind, x.kind) : undefined, x.userId ? eq(r.userId, x.userId) : undefined);
  const [a, c] = await Promise.all([
    db.select({ day: b.day, bills: sql<number>`count(*)::int`, gross: big(sql`${b.total}`), off: big(sql`${b.lineOff} + ${b.offerOff} + ${b.billOff} + ${b.pointsOff}`), cost: big(sql`${b.cost}`), pieces: big(sql`(select sum(l.qty) from bill_lines l where l.bill_id = bills.id)`) }).from(b).where(sold).groupBy(b.day),
    db.select({ day: r.day, backs: sql<number>`count(*)::int`, returns: big(sql`${r.total}`), backCost: big(sql`${r.cost}`), backPieces: big(sql`(select sum(l.qty) from return_lines l where l.return_id = ${r.id})`) }).from(r).innerJoin(b, eq(b.id, r.billId)).where(back).groupBy(r.day),
  ]);
  const all = new Map<string, Day>(), of = (day: string) => all.get(day) ?? all.set(day, { day, bills: 0, gross: 0, off: 0, cost: 0, pieces: 0, backs: 0, returns: 0, backCost: 0, backPieces: 0, net: 0, profit: 0 }).get(day)!;
  for (const x of a) Object.assign(of(x.day), x);
  for (const x of c) Object.assign(of(x.day), x);
  for (const d of all.values()) { d.net = d.gross - d.returns; d.profit = d.net - (d.cost - d.backCost); }
  return [...all.values()].sort((m, n) => n.day.localeCompare(m.day));
}
/** Many days as one */
export const addUp = (days: Day[]): Omit<Day, "day"> =>
  days.reduce((a, d) => { for (const k of Object.keys(a) as (keyof typeof a)[]) a[k] += d[k]; return a; }, { bills: 0, gross: 0, off: 0, cost: 0, pieces: 0, backs: 0, returns: 0, backCost: 0, backPieces: 0, net: 0, profit: 0 });
/** Every day between two days, also those without a sale */
export function everyDay(days: Day[], from: string, to: string): Day[] {
  const have = new Map(days.map((d) => [d.day, d])), out: Day[] = [];
  for (let d = from; d <= to && out.length < 1000; d = addDays(d, 1)) out.push(have.get(d) ?? { day: d, bills: 0, gross: 0, off: 0, cost: 0, pieces: 0, backs: 0, returns: 0, backCost: 0, backPieces: 0, net: 0, profit: 0 });
  return out;
}

/** How the bills of these days were paid. Together it is the gross: what was not paid stands as credit. */
export async function howPaid(db: DB, branchId: number, from: string, to: string, kind?: "retail" | "wholesale") {
  const p = t.payments, mine = and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, from), lte(b.day, to), kind ? eq(b.kind, kind) : undefined);
  const [paid, [all]] = await Promise.all([
    db.select({ mode: p.mode, amount: big(sql`${p.amount}`), n: sql<number>`count(distinct ${b.id})::int` }).from(p).innerJoin(b, eq(b.id, p.billId)).where(and(mine, eq(p.kind, "sale"), eq(p.dir, "in"), eq(p.void, false))).groupBy(p.mode),
    db.select({ sum: big(sql`${b.total}`), open: sql<number>`(count(*) filter (where ${b.total} > coalesce((select sum(p.amount) from payments p where p.bill_id = bills.id and p.kind = 'sale' and p.dir = 'in' and not p.void), 0)))::int` }).from(b).where(mine),
  ]);
  const credit = all.sum - paid.reduce((a, x) => a + x.amount, 0);
  return [...paid, ...(credit > 0 ? [{ mode: "credit", amount: credit, n: all.open }] : [])].sort((x, y) => y.amount - x.amount);
}

/* ---------- What came back ---------- */
const span = (branchId: number, from: string, to: string) => and(eq(r.branchId, branchId), gte(r.day, from), lte(r.day, to));
export const cameBack = (db: DB, branchId: number, from: string, to: string, limit = 300) =>
  db.select({ id: t.returnLines.id, returnId: r.id, code: r.code, day: r.day, bill: b.code, billId: b.id, sold: b.day, customer: b.customerName, name: t.returnLines.name, colour: t.returnLines.colour, size: t.returnLines.size, qty: t.returnLines.qty, total: t.returnLines.total, cost: t.returnLines.cost, reason: t.returnLines.reason, condition: t.returnLines.condition, who: t.users.name })
    .from(t.returnLines).innerJoin(r, eq(r.id, t.returnLines.returnId)).innerJoin(b, eq(b.id, r.billId)).innerJoin(t.users, eq(t.users.id, r.userId)).where(span(branchId, from, to)).orderBy(desc(r.id), t.returnLines.id).limit(limit);
/** Why things come back, and which */
export async function backReasons(db: DB, branchId: number, from: string, to: string) {
  const n = big(sql`${t.returnLines.qty}`), group = (what: typeof t.returnLines.reason | typeof t.returnLines.name) => db.select({ name: sql<string>`${what}`, n, total: big(sql`${t.returnLines.total}`) }).from(t.returnLines).innerJoin(r, eq(r.id, t.returnLines.returnId)).where(span(branchId, from, to)).groupBy(what).orderBy(desc(n)).limit(6);
  const [why, what] = await Promise.all([group(t.returnLines.reason), group(t.returnLines.name)]);
  return { why, what };
}
export async function backSums(db: DB, branchId: number, from: string, to: string) {
  const [[a], [c]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int`, total: big(sql`${r.total}`), refund: big(sql`${r.refund}`), advance: big(sql`${r.toAdvance}`), toDue: big(sql`${r.toDue}`), swaps: sql<number>`count(${r.newBillId})::int` }).from(r).where(span(branchId, from, to)),
    db.select({ gross: big(sql`${b.total}`) }).from(b).where(and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, from), lte(b.day, to))),
  ]);
  return { ...a, gross: c.gross };
}
const fresh = alias(t.bills, "fresh");
export const exchanges = (db: DB, branchId: number, from: string, to: string, limit = 300) =>
  db.select({ id: r.id, code: r.code, day: r.day, old: b.code, fresh: fresh.code, freshId: fresh.id, bought: fresh.total, back: r.total, used: r.toBill, refund: r.refund, advance: r.toAdvance, customer: fresh.customerName, who: t.users.name })
    .from(r).innerJoin(b, eq(b.id, r.billId)).innerJoin(fresh, eq(fresh.id, r.newBillId)).innerJoin(t.users, eq(t.users.id, r.userId)).where(and(span(branchId, from, to), isNotNull(r.newBillId))).orderBy(desc(r.id)).limit(limit);
export const refunds = (db: DB, branchId: number, from: string, to: string, limit = 300) =>
  db.select({ id: t.payments.id, code: t.payments.code, day: t.payments.day, mode: t.payments.mode, amount: t.payments.amount, ref: t.payments.ref, back: r.code, bill: b.code, customer: b.customerName, who: t.users.name })
    .from(t.payments).leftJoin(r, eq(r.id, t.payments.returnId)).leftJoin(b, eq(b.id, t.payments.billId)).innerJoin(t.users, eq(t.users.id, t.payments.userId)).where(and(eq(t.payments.branchId, branchId), eq(t.payments.kind, "refund"), eq(t.payments.void, false), gte(t.payments.day, from), lte(t.payments.day, to))).orderBy(desc(t.payments.id)).limit(limit);
/** What the shop holds for customers: given = used + left */
export async function storeCredit(db: DB, branchId: number) {
  const used = sql<number>`coalesce((select sum(p.amount) from payments p where p.customer_id = customers.id and p.mode = 'advance' and p.dir = 'in' and not p.void), 0)::float8`.mapWith(Number);
  const rows = await db.select({ id: t.customers.id, name: t.customers.name, phone: t.customers.phone, kind: t.customers.kind, left: t.customers.advance, used }).from(t.customers).where(and(eq(t.customers.branchId, branchId), sql`(${t.customers.advance} > 0 or ${used} > 0)`)).orderBy(desc(t.customers.advance), t.customers.name).limit(500);
  return rows.map((x) => ({ ...x, given: x.left + x.used }));
}
/** Good pieces are back on the shelf, damaged ones are in the list of damaged goods */
export const conditions = (db: DB, branchId: number, from: string, to: string) =>
  db.select({ condition: t.returnLines.condition, qty: big(sql`${t.returnLines.qty}`), cost: big(sql`${t.returnLines.qty} * ${t.returnLines.cost}`), total: big(sql`${t.returnLines.total}`) }).from(t.returnLines).innerJoin(r, eq(r.id, t.returnLines.returnId)).where(span(branchId, from, to)).groupBy(t.returnLines.condition).orderBy(desc(t.returnLines.condition));
/** What each person at the counter has sold and taken back */
/** People on the floor: what they have sold, less what came back of it */
export async function bySeller(db: DB, branchId: number, from: string, to: string) {
  const [sold, back] = await Promise.all([
    db.select({ name: b.seller, bills: sql<number>`count(*)::int`, gross: big(sql`${b.total}`) }).from(b).where(and(eq(b.branchId, branchId), ne(b.kind, "opening"), ne(b.seller, ""), gte(b.day, from), lte(b.day, to))).groupBy(b.seller),
    db.select({ name: b.seller, returns: big(sql`${r.total}`) }).from(r).innerJoin(b, eq(b.id, r.billId)).where(and(span(branchId, from, to), ne(b.seller, ""))).groupBy(b.seller),
  ]);
  return [...new Set([...sold, ...back].map((x) => x.name))].map((name) => { const a = sold.find((x) => x.name === name), c = back.find((x) => x.name === name); return { name, bills: a?.bills ?? 0, gross: a?.gross ?? 0, returns: c?.returns ?? 0, net: (a?.gross ?? 0) - (c?.returns ?? 0) }; }).sort((x, y) => y.net - x.net);
}
/** What somebody gets for it. Never less than nothing. */
export const commissionOf = (net: number, percent: number) => Math.max(0, Math.round((net * percent) / 1_000_000) * 100);
export async function byCashier(db: DB, branchId: number, from: string, to: string) {
  const [sold, back, users] = await Promise.all([
    db.select({ id: b.userId, bills: sql<number>`count(*)::int`, gross: big(sql`${b.total}`) }).from(b).where(and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, from), lte(b.day, to))).groupBy(b.userId),
    db.select({ id: r.userId, backs: sql<number>`count(*)::int`, returns: big(sql`${r.total}`) }).from(r).where(span(branchId, from, to)).groupBy(r.userId),
    db.select({ id: t.users.id, name: t.users.name }).from(t.users),
  ]);
  return users.map((u) => { const a = sold.find((x) => x.id === u.id), c = back.find((x) => x.id === u.id); return { ...u, bills: a?.bills ?? 0, gross: a?.gross ?? 0, backs: c?.backs ?? 0, returns: c?.returns ?? 0, net: (a?.gross ?? 0) - (c?.returns ?? 0) }; }).filter((u) => u.bills || u.backs).sort((x, y) => y.net - x.net);
}

/* ---------- For the dashboard and the analysis ---------- */
export type Bar = { name: string; tip: string; value: number; now: boolean };
/** Net sales for each day, week or month, also for those without a sale */
export function barsOf(days: Day[], from: string, to: string, by: "days" | "weeks" | "months"): Bar[] {
  const now = today(), out: (Bar & { key: string })[] = [], start = (d: string) => (by === "days" ? d : by === "weeks" ? weekStart(d) : monthStart(d));
  for (const d of everyDay(days, from, to)) {
    const key = start(d.day), last = out[out.length - 1];
    if (last?.key === key) { last.value += d.net; last.now ||= d.day === now; continue; }
    const year = key.slice(0, 4) === now.slice(0, 4) ? "" : ` ${key.slice(0, 4)}`;
    out.push({
      key, value: d.net, now: d.day === now, name: by === "days" ? String(Number(key.slice(8))) : by === "weeks" ? shortDay(d.day) : monthName(key).slice(0, 3),
      tip: by === "days" ? `${weekday(key)}, ${shortDay(key)}${year}` : by === "weeks" ? `Week from ${shortDay(d.day)}${year}` : monthName(key),
    });
  }
  return out.map((b) => (b.now && by === "days" ? { ...b, name: "Today" } : b));
}
const l = t.billLines, v = t.variants, p = t.products;
/** What a line has brought, without the pieces that came back */
const brought = sql`(${l.total} - ${l.share}) * (${l.qty} - ${l.returned}) / ${l.qty}`, kept = sql`${l.qty} - ${l.returned}`;
const sales = (branchId: number, from: string, to: string, x: Slice = {}) => and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, from), lte(b.day, to), x.kind ? eq(b.kind, x.kind) : undefined, x.userId ? eq(b.userId, x.userId) : undefined);
/** Main categories, the largest first. What was billed without a product stands at the end. */
export async function byCategory(db: DB, branchId: number, from: string, to: string, x: Slice = {}) {
  const c = t.categories;
  return db.select({ id: sql<number>`coalesce(${c.id}, 0)::int`, name: sql<string>`coalesce(${c.name}, 'Other items')`, sum: big(brought), pieces: big(kept), cost: big(sql`${l.cost} * (${kept})`) }).from(l).innerJoin(b, eq(b.id, l.billId)).leftJoin(v, eq(v.id, l.variantId)).leftJoin(p, eq(p.id, v.productId)).leftJoin(c, eq(c.id, p.categoryId))
    .where(sales(branchId, from, to, x)).groupBy(c.id, c.name).having(sql`sum(${kept}) > 0`).orderBy(desc(big(brought)));
}
/** How many pieces of each size were sold in a main category */
export async function bySize(db: DB, branchId: number, from: string, to: string, categoryId: number) {
  const rows = await db.select({ size: sql<string>`coalesce(nullif(${l.size}, ''), 'One size')`, pieces: big(kept), sum: big(brought) }).from(l).innerJoin(b, eq(b.id, l.billId)).innerJoin(v, eq(v.id, l.variantId)).innerJoin(p, eq(p.id, v.productId))
    .where(and(sales(branchId, from, to), eq(p.categoryId, categoryId))).groupBy(sql`1`).having(sql`sum(${kept}) > 0`).orderBy(desc(big(kept))).limit(8);
  return rows;
}
/** Bills and money for each hour in which the shop has ever sold, in Indian time */
export async function byHour(db: DB, branchId: number, from: string, to: string) {
  const hour = sql<number>`extract(hour from ${b.at} at time zone 'Asia/Kolkata')::int`;
  const rows = await db.select({ hour, bills: sql<number>`count(*)::int`, sum: big(sql`${b.total}`) }).from(b).where(sales(branchId, from, to)).groupBy(sql`1`).orderBy(sql`1`);
  if (!rows.length) return [];
  // At least from 10 in the morning to 9 in the evening, so that the empty hours are seen too
  const first = Math.min(10, rows[0].hour), last = Math.max(21, rows[rows.length - 1].hour);
  return Array.from({ length: last - first + 1 }, (_, i) => rows.find((r) => r.hour === first + i) ?? { hour: first + i, bills: 0, sum: 0 });
}
export const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
export const topCustomers = (db: DB, branchId: number, from: string, to: string, limit = 5) => {
  const sum = big(sql`${b.total} - (select coalesce(sum(r.total), 0) from returns r where r.bill_id = bills.id)`);
  return db.select({ id: t.customers.id, name: t.customers.name, phone: t.customers.phone, kind: t.customers.kind, bills: sql<number>`count(*)::int`, sum }).from(b).innerJoin(t.customers, eq(t.customers.id, b.customerId)).where(sales(branchId, from, to)).groupBy(t.customers.id).orderBy(desc(sum)).limit(limit);
};
/** Net sales of all branches side by side */
export async function byBranch(db: DB, from: string, to: string) {
  const list = await db.select({ id: t.branches.id, name: t.branches.name }).from(t.branches).where(eq(t.branches.active, true)).orderBy(t.branches.id);
  return Promise.all(list.map(async (x) => { const s = addUp(await dayRows(db, x.id, from, to)); return { ...x, net: s.net, bills: s.bills, profit: s.profit }; }));
}
/** What wholesale buyers have bought and paid */
export async function wholesaleSums(db: DB, branchId: number, from: string, to: string) {
  const [x] = await db.select({ n: sql<number>`count(*)::int`, total: big(sql`${b.total}`), due: big(sql`${b.due}`), back: big(sql`(select coalesce(sum(r.total), 0) from returns r where r.bill_id = bills.id)`) }).from(b).where(sales(branchId, from, to, { kind: "wholesale" }));
  return { n: x.n, sales: x.total - x.back, due: x.due, paid: x.total - x.back - x.due };
}
/**
 * What was sold until each hour of a day, for a line that climbs. From the first hour (0) to the last one (1).
 * With "until" the line ends there: today it goes to now, and to the sum that is there now.
 */
export function climb(hours: { hour: number; sum: number }[], first: number, last: number, until?: { at: number; sum: number }): [x: number, sum: number][] {
  const points: [number, number][] = [[0, 0]], far = (hour: number) => (hour - first) / (last - first);
  let sum = 0;
  for (let hour = first; hour < last; hour++) {
    if (until && hour + 1 >= until.at) break;
    sum += hours.find((h) => h.hour === hour)?.sum ?? 0;
    points.push([far(hour + 1), sum]);
  }
  if (until) points.push([far(until.at), until.sum]);
  return points;
}
/** The bills of yesterday until the same minute, to compare a day that is not over yet */
export async function untilNow(db: DB, branchId: number, day: string) {
  const [x] = await db.select({ sum: big(sql`${b.total}`) }).from(b).where(and(sales(branchId, day, day), sql`(${b.at} at time zone 'Asia/Kolkata')::time <= (now() at time zone 'Asia/Kolkata')::time`));
  return x.sum;
}
/** Changes with each bill, return, payment, bill on hold and note in the log of a branch, and with the day */
export async function pulse(db: DB, branchId: number) {
  const [x] = await db.select({ s: sql<string>`concat_ws('.', (select max(id) from bills where branch_id = ${branchId}), (select max(id) from returns where branch_id = ${branchId}), (select max(id) from payments where branch_id = ${branchId}), (select concat(count(*), '-', max(id)) from held where branch_id = ${branchId}), (select max(id) from audit))` }).from(sql`(select 1) as one`);
  return `${today()}.${x.s}`;
}
/** What went over each counter */
export async function byCounter(db: DB, branchId: number, from: string, to: string) {
  const c = t.counters;
  return db.select({ id: sql<number>`coalesce(${c.id}, 0)::int`, name: sql<string>`coalesce(${c.name}, 'No counter')`, bills: sql<number>`count(*)::int`, gross: big(sql`${b.total}`), pieces: big(sql`(select sum(l.qty) from bill_lines l where l.bill_id = bills.id)`) }).from(b).leftJoin(c, eq(c.id, b.counterId)).where(sales(branchId, from, to)).groupBy(c.id, c.name).orderBy(desc(big(sql`${b.total}`)));
}
