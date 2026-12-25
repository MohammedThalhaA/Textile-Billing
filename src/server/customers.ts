import { and, asc, desc, eq, gt, ne, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import type { Role } from "@/db/schema";
import { oldestFirst } from "@/lib/bill";
import { addDays, properName, rs, today } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { Stop } from "@/lib/stop";
import { addPayment, dayOpen, openShift } from "./money";
import { openingDue } from "./people";
import { log } from "./shared";

export type Kind = "retail" | "wholesale";
export type Buyer = { id: number; name: string; contact: string; phone: string; due: number; advance: number; points: number; limit: number; birthday: string | null; measures: Record<string, string>; address: string; shipping: string; active: boolean };
const open = sql<number>`coalesce((select sum(due) from bills where bills.customer_id = customers.id), 0)::float8`.mapWith(Number);
const c = t.customers;
const cols = { id: c.id, name: c.name, contact: c.contact, phone: c.phone, due: open, advance: c.advance, points: c.points, limit: c.limit, birthday: c.birthday, measures: c.measures, address: c.address, shipping: c.shipping, active: c.active };

/** For the counter: a few letters of the name, or some digits of the phone */
export async function findCustomers(db: DB, branchId: number, q: string, kind: Kind, limit = 8): Promise<Buyer[]> {
  const text = q.trim(), digits = text.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, "");
  if (!text) return [];
  const like = `%${text.replace(/[%_\\]/g, "\\$&")}%`;
  return db.select(cols).from(c).where(and(eq(c.branchId, branchId), eq(c.kind, kind), eq(c.active, true), or(sql`${c.name} ilike ${like}`, sql`${c.contact} ilike ${like}`, digits.length > 2 ? sql`${c.phone} like ${`%${digits}%`}` : undefined)))
    .orderBy(desc(sql`${c.name} ilike ${like.slice(1)}`), asc(c.name)).limit(limit);
}
export const buyerOf = async (db: DB, branchId: number, id: number): Promise<Buyer | null> => (await db.select(cols).from(c).where(and(eq(c.branchId, branchId), eq(c.id, id))))[0] ?? null;

export type CustomerIn = { id?: number | null; kind: Kind; name: string; contact?: string; phone: string; email?: string; address?: string; shipping?: string; birthday?: string | null; limit?: number; measures?: Record<string, string>; note?: string; active?: boolean; opening?: number };
type Who = { id: number; branchId: number; role: Role; boss?: { id: number; name: string } };
export async function saveCustomer(tx: Tx, who: Who, { opening = 0, id, ...x }: CustomerIn) {
  const [old] = id ? await tx.select().from(c).where(and(eq(c.id, id), eq(c.branchId, who.branchId))) : [];
  if (id && !old) throw new Stop("This customer is not there any more.");
  // How much may be open is decided by those who answer for it
  if (who.role === "cashier" && !who.boss && x.limit !== undefined && x.limit !== (old?.limit ?? 0)) throw new Stop("Only a manager can set a credit limit.", { field: "limit" });
  const row = { ...x, name: properName(x.name), measures: Object.fromEntries(Object.entries(x.measures ?? old?.measures ?? {}).filter(([, v]) => v)) };
  const [saved] = old ? await tx.update(c).set(row).where(eq(c.id, old.id)).returning() : await tx.insert(c).values({ ...row, branchId: who.branchId }).returning();
  if (!old && opening) await openingDue(tx, who, saved, opening);
  if (old && x.limit !== undefined && x.limit !== old.limit) await log(tx, who, "Changed a credit limit", saved.name, `${rs(old.limit)} to ${rs(x.limit)}`);
  return saved;
}

/* ---------- The list ---------- */
const of = sql.raw("bills.customer_id = customers.id");
const last = sql<string | null>`(select max(bills.day) from bills where ${of} and bills.kind <> 'opening')`, bought = sql<number>`coalesce((select sum(bills.total) from bills where ${of} and bills.kind <> 'opening'), 0)::float8`.mapWith(Number);
const back = sql<number>`coalesce((select sum(returns.total) from returns where returns.customer_id = customers.id), 0)::float8`.mapWith(Number);
/** The day on which the oldest open bill should be paid, and when it was made */
const payBy = sql<string | null>`(select min(coalesce(bills.due_day, bills.day + 30)) from bills where ${of} and bills.due > 0)`, since = sql<string | null>`(select min(bills.day) from bills where ${of} and bills.due > 0)`;
const oldest = sql<string | null>`(select bills.code from bills where ${of} and bills.due > 0 order by bills.day, bills.id limit 1)`, openBills = sql<number>`(select count(*) from bills where ${of} and bills.due > 0)::int`.mapWith(Number);
/** The next seven days as month and day, for birthdays */
const week = () => sql`to_char(customers.birthday, 'MM-DD') in (${sql.join(Array.from({ length: 7 }, (_, i) => sql`${addDays(today(), i).slice(5)}`), sql`, `)})`;

export type CustomerQuery = { q?: string; kind?: Kind; only?: string; wears?: string; away?: number; page?: number; size?: number; all?: boolean; id?: number };
export async function customerList(db: DB, branchId: number, x: CustomerQuery = {}) {
  const size = x.size ?? 25, page = Math.max(1, x.page ?? 1), text = x.q?.trim() ?? "", digits = text.replace(/\D/g, "").replace(/^(0|91)(?=\d{10}$)/, ""), like = `%${text.replace(/[%_\\]/g, "\\$&")}%`;
  const here = and(eq(c.branchId, branchId), x.kind ? eq(c.kind, x.kind) : undefined, x.all ? undefined : eq(c.active, true));
  const on = and(here,
    text ? or(sql`${c.name} ilike ${like}`, sql`${c.contact} ilike ${like}`, digits.length > 2 ? sql`${c.phone} like ${`%${digits}%`}` : undefined) : undefined,
    x.only === "due" ? gt(open, 0) : x.only === "birthday" ? week() : x.only === "away" ? sql`${last} < ${addDays(today(), -(x.away ?? 60))}` : x.only === "advance" ? gt(c.advance, 0) : undefined,
    x.id ? eq(c.id, x.id) : undefined,
    x.wears ? sql`exists (select 1 from jsonb_each_text(customers.measures) m where lower(m.value) = ${x.wears.toLowerCase()})` : undefined);
  const [rows, [n], [sum]] = await Promise.all([
    db.select({ ...cols, kind: c.kind, email: c.email, note: c.note, last, bought, back, payBy, since, oldest, openBills }).from(c).where(on).orderBy(...(x.only === "due" ? [sql`${since}`, asc(c.name)] : [sql`${last} desc nulls last`, asc(c.name)])).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(c).where(on),
    db.select({ due: sql<number>`coalesce(sum(case when ${open} > 0 then 1 else 0 end), 0)::int`, owed: sql<number>`coalesce(sum(${open}), 0)::float8`.mapWith(Number), birthday: sql<number>`coalesce(sum(case when ${week()} then 1 else 0 end), 0)::int`, advance: sql<number>`coalesce(sum(${c.advance}), 0)::float8`.mapWith(Number) }).from(c).where(here),
  ]);
  return { rows, all: n.n, page, size, counts: sum };
}
export type CustomerRow = Awaited<ReturnType<typeof customerList>>["rows"][number];

/** All sizes that customers wear, to look for "everybody who wears 42" */
export async function sizesWorn(db: DB, branchId: number) {
  const m = sql<string>`jsonb_each_text(${c.measures})`;
  const rows = await db.selectDistinct({ v: sql<string>`(${m}).value` }).from(c).where(eq(c.branchId, branchId)).limit(80);
  return rows.map((r) => r.v).filter(Boolean).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

/* ---------- The statement ---------- */
export type Entry = { key: string; day: string; at: Date; what: string; code: string; small: string; href?: string; plus: number; minus: number; after: number };
/** Everything between the shop and a customer. After the last line stands what is open, less what is held as advance. */
export async function customerLedger(db: DB, branchId: number, customerId: number): Promise<Entry[]> {
  const [bills, pays, backs] = await Promise.all([
    db.select({ b: t.bills, items: sql<string>`(select string_agg(case when l.n > 1 then l.n || ' × ' || l.name else l.name end, ', ' order by l.first) from (select name, sum(qty) as n, min(id) as first from bill_lines where bill_id = bills.id group by name) l)` }).from(t.bills).where(and(eq(t.bills.branchId, branchId), eq(t.bills.customerId, customerId))),
    db.select({ p: t.payments, bill: sql<string | null>`(select bills.code from bills where bills.id = payments.bill_id)` }).from(t.payments).where(and(eq(t.payments.branchId, branchId), eq(t.payments.customerId, customerId), eq(t.payments.void, false), ne(t.payments.mode, "advance"), ne(t.payments.mode, "return"))),
    db.select({ r: t.returns, bill: sql<string>`(select bills.code from bills where bills.id = returns.bill_id)` }).from(t.returns).where(and(eq(t.returns.branchId, branchId), eq(t.returns.customerId, customerId))),
  ]);
  // What belongs to one bill stands together: first what came back for it, then the bill, then its money
  const bill = new Map(bills.map(({ b }) => [b.id, b.at])), at = (id: number | null, own: Date) => (id ? (bill.get(id) ?? own) : own);
  const list: Omit<Entry, "after">[] = [
    ...bills.map(({ b, items }) => ({ key: `b${b.id}`, day: b.day, at: b.at, what: b.kind === "opening" ? "Open from before" : "Bill", code: b.code, small: b.kind === "opening" ? "" : items ?? "", href: b.kind === "opening" ? undefined : `/bills?id=${b.id}&customer=${customerId}`, plus: b.total, minus: 0 })),
    ...pays.map(({ p, bill: code }) => ({ key: `p${p.id}`, day: p.day, at: p.kind === "sale" ? at(p.billId, p.at) : p.at, what: p.dir === "out" ? "Paid back" : p.kind === "sale" ? "Paid" : "Payment", code: p.code, small: [modeName(p.mode), p.ref, p.kind === "sale" || p.dir === "out" ? "" : code].filter(Boolean).join(", "), plus: p.dir === "out" ? p.amount : 0, minus: p.dir === "in" ? p.amount : 0 })),
    ...backs.map(({ r, bill: code }) => ({ key: `r${r.id}`, day: r.day, at: at(r.newBillId, r.at), what: "Came back", code: r.code, small: `From ${code}`, plus: 0, minus: r.total })),
  ];
  const order = (k: string) => (k[0] === "b" ? 1 : k[0] === "r" ? 0 : 2);
  list.sort((a, b) => a.day.localeCompare(b.day) || a.at.getTime() - b.at.getTime() || order(a.key) - order(b.key));
  let after = 0;
  return list.map((e) => ({ ...e, after: (after += e.plus - e.minus) }));
}

/* ---------- Taking money ---------- */
export const openBillsOf = (db: DB, branchId: number, customerId: number) =>
  db.select({ id: t.bills.id, code: t.bills.code, day: t.bills.day, total: t.bills.total, due: t.bills.due, dueDay: t.bills.dueDay, kind: t.bills.kind }).from(t.bills).where(and(eq(t.bills.branchId, branchId), eq(t.bills.customerId, customerId), gt(t.bills.due, 0))).orderBy(asc(t.bills.day), asc(t.bills.id));
/** Money for open bills: first the one it was given for, then the oldest. What is too much is kept as advance. */
export async function takePayment(tx: Tx, who: Who, needShift: boolean, x: { customerId: number; amount: number; mode: string; ref?: string; note?: string; day?: string; billId?: number | null }) {
  const day = x.day || today();
  if (day > today()) throw new Stop("The day cannot be in the future.", { field: "day" });
  await dayOpen(tx, who.branchId, day);
  const [who2] = await tx.select().from(c).where(and(eq(c.id, x.customerId), eq(c.branchId, who.branchId))).for("update");
  if (!who2) throw new Stop("Choose the customer again.");
  const bills = await openBillsOf(tx, who.branchId, who2.id), { parts, left } = oldestFirst([...bills.filter((b) => b.id === x.billId), ...bills.filter((b) => b.id !== x.billId)], x.amount);
  // Cash of today lies in a drawer, and the drawer is counted in the evening
  const shift = x.mode === "cash" && day === today() ? await openShift(tx, who.id, who.branchId) : null;
  if (x.mode === "cash" && day === today() && needShift && !shift) throw new Stop("Open your shift first. The cash goes into its drawer.", { ask: "shift" });
  const pay = await addPayment(tx, who, { dir: "in", kind: parts.length ? "due" : "advance", mode: x.mode, amount: x.amount, ref: x.ref, note: x.note, day, customerId: who2.id, shiftId: shift?.id, billId: parts.length === 1 && !left ? parts[0].id : null, to: parts.map((p) => ({ billId: p.id, amount: p.amount })) });
  for (const p of parts) await tx.update(t.bills).set({ paid: sql`${t.bills.paid} + ${p.amount}`, due: sql`${t.bills.due} - ${p.amount}` }).where(eq(t.bills.id, p.id));
  if (left) await tx.update(c).set({ advance: sql`${c.advance} + ${left}` }).where(eq(c.id, who2.id));
  return { pay, customer: who2, left, still: bills.reduce((a, b) => a + b.due, 0) - (x.amount - left) };
}
