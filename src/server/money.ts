import { and, asc, desc, eq, gt, gte, inArray, lte, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { oldestFirst } from "@/lib/bill";
import { rs, showDay, today } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { log, nextCode } from "./shared";

type Who = { id: number; branchId: number };

/** The open shift of a person, or null */
export async function openShift(tx: Tx, userId: number, branchId?: number) {
  const [s] = await tx.select().from(t.shifts).where(and(eq(t.shifts.userId, userId), eq(t.shifts.status, "open"), branchId ? eq(t.shifts.branchId, branchId) : undefined));
  return s ?? null;
}
/** After the day is closed nothing is added to it any more */
export async function dayOpen(tx: Tx, branchId: number, day = today()) {
  const [c] = await tx.select({ id: t.dayCloses.id }).from(t.dayCloses).where(and(eq(t.dayCloses.branchId, branchId), eq(t.dayCloses.day, day)));
  if (c) throw new Stop(`${day === today() ? "Today" : showDay(day)} is closed already.`);
}

export type Pay = {
  dir: "in" | "out"; kind: "sale" | "due" | "advance" | "refund" | "supplier" | "expense"; mode: string; amount: number; ref?: string; note?: string; day?: string;
  customerId?: number | null; supplierId?: number | null; billId?: number | null; returnId?: number | null; shiftId?: number | null;
  /** Money paid with a bill carries the number of that bill */
  own?: { no: number; code: string };
  to?: { billId?: number; purchaseId?: number; amount: number }[];
};
/** Money that came in or went out. Each has its own number. */
export async function addPayment(tx: Tx, who: Who, { to = [], own, ...p }: Pay) {
  if (p.amount <= 0) throw new Stop("The amount has to be more than 0.", { field: "amount" });
  const { no, code } = own ?? (await nextCode(tx, who.branchId, p.kind === "refund" ? "refund" : p.dir === "in" ? "receipt" : "voucher"));
  const [row] = await tx.insert(t.payments).values({ ...p, branchId: who.branchId, userId: who.id, no, code, day: p.day ?? today() }).returning();
  const parts = to.filter((x) => x.amount > 0);
  if (parts.length) await tx.insert(t.allocations).values(parts.map((x) => ({ paymentId: row.id, ...x })));
  return row;
}

/* ---------- Suppliers ---------- */
export async function paySupplier(tx: Tx, who: Who, x: { supplierId: number; amount: number; mode: string; ref?: string; note?: string; purchaseId?: number | null; drawer?: boolean; /** What is more than the open purchases is paid before the goods come */ advance?: boolean }) {
  const [s] = await tx.select().from(t.suppliers).where(and(eq(t.suppliers.id, x.supplierId), eq(t.suppliers.branchId, who.branchId)));
  if (!s) throw new Stop("Choose the supplier again.");
  await dayOpen(tx, who.branchId);
  const open = await tx.select({ id: t.purchases.id, due: t.purchases.due }).from(t.purchases).where(and(eq(t.purchases.supplierId, s.id), gt(t.purchases.due, 0), eq(t.purchases.cancelled, false), x.purchaseId ? eq(t.purchases.id, x.purchaseId) : undefined)).orderBy(asc(t.purchases.day), asc(t.purchases.id)).for("update");
  const owed = open.reduce((a, p) => a + p.due, 0), more = Math.max(0, x.amount - owed), early = x.advance && !x.purchaseId;
  if (more && !early) throw new Stop(`${owed ? `Only ${rs(owed)}` : "Nothing"} is open with ${s.name}.${x.purchaseId ? "" : " Switch the advance on, if the goods come later."}`, { field: "amount" });
  const { parts } = oldestFirst(open, x.amount);
  const shiftId = await drawerOf(tx, who, x);
  const pay = await addPayment(tx, who, { dir: "out", kind: "supplier", mode: x.mode, amount: x.amount, ref: x.ref, note: x.note, supplierId: s.id, shiftId, to: parts.map((p) => ({ purchaseId: p.id, amount: p.amount })) });
  for (const p of parts) await tx.update(t.purchases).set({ paid: sql`${t.purchases.paid} + ${p.amount}`, due: sql`${t.purchases.due} - ${p.amount}` }).where(eq(t.purchases.id, p.id));
  if (more) await tx.update(t.suppliers).set({ advance: sql`${t.suppliers.advance} + ${more}` }).where(eq(t.suppliers.id, s.id));
  return { pay, supplier: s, more };
}
/** Cash that goes out of the drawer belongs to the open shift, so that counting it fits in the evening */
export async function drawerOf(tx: Tx, who: Who, x: { mode: string; drawer?: boolean }) {
  if (x.mode !== "cash" || !x.drawer) return null;
  const s = await openShift(tx, who.id, who.branchId);
  if (!s) throw new Stop("You have no open shift, so the cash cannot come from your drawer.");
  return s.id;
}

/* ---------- A payment that was written down by mistake ---------- */
/** Takes a receipt or a supplier payment back. It stays in the list, crossed out, and the papers are open again. */
export async function dropPayment(tx: Tx, who: Who & { role: string }, id: number, reason: string) {
  if (who.role !== "owner" && who.role !== "manager") throw new Stop("Only a manager can cancel a payment.");
  if (!reason) throw new Stop("Write why it is cancelled.", { field: "reason" });
  const [p] = await tx.select().from(t.payments).where(and(eq(t.payments.id, id), eq(t.payments.branchId, who.branchId))).for("update");
  if (!p || p.void) throw new Stop("This payment is cancelled already.");
  if (p.kind !== "due" && p.kind !== "advance" && p.kind !== "supplier") throw new Stop("Money of a bill is corrected with a return.");
  await dayOpen(tx, who.branchId, p.day);
  if (p.shiftId) {
    const [s] = await tx.select({ no: t.shifts.no, status: t.shifts.status }).from(t.shifts).where(eq(t.shifts.id, p.shiftId));
    if (s?.status === "closed") throw new Stop(`The cash was counted in shift ${s.no}, which is closed. Write the opposite payment instead.`);
  }
  const parts = await tx.select().from(t.allocations).where(eq(t.allocations.paymentId, p.id));
  for (const a of parts) {
    if (a.billId) await tx.update(t.bills).set({ paid: sql`${t.bills.paid} - ${a.amount}`, due: sql`${t.bills.due} + ${a.amount}` }).where(eq(t.bills.id, a.billId));
    if (a.purchaseId) await tx.update(t.purchases).set({ paid: sql`${t.purchases.paid} - ${a.amount}`, due: sql`${t.purchases.due} + ${a.amount}` }).where(eq(t.purchases.id, a.purchaseId));
  }
  const more = p.amount - parts.reduce((a, x) => a + x.amount, 0);
  if (p.customerId && more > 0) {
    const [c] = await tx.select({ advance: t.customers.advance, name: t.customers.name }).from(t.customers).where(eq(t.customers.id, p.customerId)).for("update");
    if (c.advance < more) throw new Stop(`${rs(more)} of it was kept as advance, and ${c.name} has used that already.`);
    await tx.update(t.customers).set({ advance: sql`${t.customers.advance} - ${more}` }).where(eq(t.customers.id, p.customerId));
  }
  if (p.supplierId && more > 0) {
    const [s] = await tx.select({ advance: t.suppliers.advance, name: t.suppliers.name }).from(t.suppliers).where(eq(t.suppliers.id, p.supplierId)).for("update");
    if (s.advance < more) throw new Stop(`${rs(more)} of it was an advance, and a purchase of ${s.name} has used that already.`);
    await tx.update(t.suppliers).set({ advance: sql`${t.suppliers.advance} - ${more}` }).where(eq(t.suppliers.id, p.supplierId));
  }
  await tx.update(t.payments).set({ void: true, note: [p.note, `Cancelled: ${reason}`].filter(Boolean).join(". ") }).where(eq(t.payments.id, p.id));
  await log(tx, who, "Cancelled a payment", p.code, `${rs(p.amount)}, ${reason}`);
  return p;
}

/* ---------- Lists of payments ---------- */
const pays = t.payments;
export type PayQuery = { dir?: "in" | "out"; from?: string; to?: string; q?: string; page?: number; size?: number };
/** Money of customers for open bills or as advance, or money to suppliers. Money of a sale is with its bill. */
export async function payList(db: DB, branchId: number, x: PayQuery) {
  const size = x.size ?? 25, page = Math.max(1, x.page ?? 1), text = x.q?.trim() ?? "", like = `%${text.replace(/[%_\\]/g, "\\$&")}%`;
  const name = sql<string>`coalesce(${t.customers.name}, ${t.suppliers.name}, '')`;
  const on = and(eq(pays.branchId, branchId), x.dir === "out" ? eq(pays.kind, "supplier") : inArray(pays.kind, ["due", "advance"]), x.from ? gte(pays.day, x.from) : undefined, x.to ? lte(pays.day, x.to) : undefined, text ? or(sql`${pays.code} ilike ${like}`, sql`${name} ilike ${like}`, sql`${pays.ref} ilike ${like}`) : undefined);
  const from = <T extends Record<string, unknown>>(what: T) => db.select(what as never).from(pays).leftJoin(t.customers, eq(t.customers.id, pays.customerId)).leftJoin(t.suppliers, eq(t.suppliers.id, pays.supplierId)).where(on);
  const [rows, [n]] = await Promise.all([
    db.select({ p: pays, name, phone: sql<string>`coalesce(${t.customers.phone}, ${t.suppliers.phone}, '')`, who: t.users.name, papers: sql<string | null>`(select string_agg(coalesce(b.code, u.code), ', ' order by a.id) from allocations a left join bills b on b.id = a.bill_id left join purchases u on u.id = a.purchase_id where a.payment_id = payments.id)` })
      .from(pays).leftJoin(t.customers, eq(t.customers.id, pays.customerId)).leftJoin(t.suppliers, eq(t.suppliers.id, pays.supplierId)).leftJoin(t.users, eq(t.users.id, pays.userId)).where(on).orderBy(desc(pays.day), desc(pays.id)).limit(size).offset((page - 1) * size),
    from({ n: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(case when ${pays.void} then 0 else ${pays.amount} end), 0)::float8`.mapWith(Number) }) as unknown as Promise<{ n: number; sum: number }[]>,
  ]);
  return { rows: rows.map(({ p, ...r }) => ({ ...p, ...r, papers: r.papers ?? "" })), all: n.n, sum: n.sum, page, size };
}
/** One receipt or voucher with the papers it has paid */
export async function paymentOf(db: DB, branchId: number, id: number) {
  const [row] = await db.select({ p: pays, customer: t.customers.name, supplier: t.suppliers.name, who: t.users.name,
    open: sql<number | null>`case when payments.customer_id is not null then (select sum(due) from bills where bills.customer_id = payments.customer_id) else (select sum(due) from purchases where purchases.supplier_id = payments.supplier_id and not purchases.cancelled) end::float8`,
    /** The name on the bill, for somebody who is not in the customer list, and the return that the money was for */
    bill: sql<string | null>`(select x.code from bills x where x.id = payments.bill_id)`, named: sql<string | null>`(select nullif(x.customer_name, '') from bills x where x.id = payments.bill_id)`, back: sql<string | null>`(select x.code from returns x where x.id = payments.return_id)` })
    .from(pays).leftJoin(t.customers, eq(t.customers.id, pays.customerId)).leftJoin(t.suppliers, eq(t.suppliers.id, pays.supplierId)).leftJoin(t.users, eq(t.users.id, pays.userId)).where(and(eq(pays.id, id), eq(pays.branchId, branchId)));
  if (!row) return null;
  const { p, ...x } = row, e = t.expenses;
  const [to, [cost]] = await Promise.all([
    db.select({ id: t.allocations.id, amount: t.allocations.amount, code: sql<string>`coalesce(${t.bills.code}, ${t.purchases.code}, '')`, day: sql<string>`coalesce(${t.bills.day}, ${t.purchases.day})::text` }).from(t.allocations).leftJoin(t.bills, eq(t.bills.id, t.allocations.billId)).leftJoin(t.purchases, eq(t.purchases.id, t.allocations.purchaseId)).where(eq(t.allocations.paymentId, id)).orderBy(asc(t.allocations.id)),
    // An expense and its money carry the same number
    p.kind === "expense" ? db.select({ category: e.category, vendor: e.vendor, billNo: e.billNo, billDay: e.billDay, note: e.note }).from(e).where(and(eq(e.branchId, branchId), eq(e.code, p.code))) : [],
  ]);
  /** What the money was for, one row each */
  const rows = cost ? [{ id: 0, code: [cost.category, cost.billNo && `bill ${cost.billNo}`].filter(Boolean).join(", "), day: cost.billDay ?? p.day, amount: p.amount }]
    : p.kind === "refund" ? [{ id: 0, code: [x.back && `Return ${x.back}`, x.bill && `bill ${x.bill}`].filter(Boolean).join(", "), day: p.day, amount: p.amount }] : to;
  return { ...p, note: cost ? cost.note : p.note, name: x.customer ?? x.supplier ?? cost?.vendor ?? x.named ?? "", who: x.who ?? "", open: p.kind === "refund" || x.open == null ? null : Number(x.open), to: rows };
}
