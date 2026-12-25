import { and, desc, eq, gte, lte, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { rs, today } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { addPayment, dayOpen, drawerOf } from "./money";
import { log, nextCode } from "./shared";

type Who = { id: number; branchId: number };
export type ExpenseIn = { id?: number | null; day: string; category: string; vendor: string; billNo: string; billDay: string | null; amount: number; mode: string; note: string; drawer: boolean; fileId?: number | null };
const e = t.expenses, p = t.payments;
/** The money of an expense. It carries the number of the expense. */
const moneyOf = async (tx: Tx, branchId: number, code: string) => (await tx.select().from(p).where(and(eq(p.branchId, branchId), eq(p.kind, "expense"), eq(p.code, code))))[0];
/** Cash that was counted in a closed shift stays as it is */
async function counted(tx: Tx, shiftId: number | null) {
  if (!shiftId) return;
  const [s] = await tx.select({ no: t.shifts.no, status: t.shifts.status }).from(t.shifts).where(eq(t.shifts.id, shiftId));
  if (s?.status === "closed") throw new Stop(`This cash was counted in shift ${s.no}, which is closed.`);
}
export async function saveExpense(tx: Tx, who: Who, { id, drawer, fileId, ...x }: ExpenseIn) {
  if (x.day > today()) throw new Stop("The day cannot be in the future.", { field: "day" });
  if (x.amount <= 0) throw new Stop("The amount has to be more than 0.", { field: "amount" });
  if (x.billDay && x.billDay > today()) throw new Stop("The bill date cannot be in the future.", { field: "billDay" });
  await dayOpen(tx, who.branchId, x.day);
  const cash = x.mode === "cash" && drawer;
  // The drawer that is open now belongs to today
  if (cash && x.day !== today()) throw new Stop("Cash comes out of the drawer of today only. Change the date, or switch the drawer off.", { field: "day" });
  if (!id) {
    const n = await nextCode(tx, who.branchId, "expense"), shiftId = await drawerOf(tx, who, { mode: x.mode, drawer });
    const [row] = await tx.insert(e).values({ ...x, ...n, fileId, branchId: who.branchId, userId: who.id }).returning();
    await addPayment(tx, who, { dir: "out", kind: "expense", mode: x.mode, amount: x.amount, ref: x.billNo, note: [x.category, x.vendor].filter(Boolean).join(", "), day: x.day, shiftId, own: n });
    return row;
  }
  const [old] = await tx.select().from(e).where(and(eq(e.id, id), eq(e.branchId, who.branchId))).for("update");
  if (!old || old.void) throw new Stop("This expense is cancelled already.");
  await dayOpen(tx, who.branchId, old.day);
  const pay = await moneyOf(tx, who.branchId, old.code), was = pay?.shiftId ?? null;
  if (was && (old.amount !== x.amount || old.mode !== x.mode || old.day !== x.day || !cash)) await counted(tx, was);
  const shiftId = !cash ? null : was ?? (await drawerOf(tx, who, { mode: x.mode, drawer }));
  const [row] = await tx.update(e).set({ ...x, ...(fileId ? { fileId } : {}) }).where(eq(e.id, id)).returning();
  await tx.update(p).set({ mode: x.mode, amount: x.amount, ref: x.billNo, note: [x.category, x.vendor].filter(Boolean).join(", "), day: x.day, shiftId }).where(eq(p.id, pay.id));
  if (old.amount !== x.amount) await log(tx, who, "Changed an expense", old.code, `${rs(old.amount)} to ${rs(x.amount)}`);
  return row;
}
export async function dropExpense(tx: Tx, who: Who, id: number, reason: string) {
  if (!reason) throw new Stop("Write why it is cancelled.", { field: "reason" });
  const [old] = await tx.select().from(e).where(and(eq(e.id, id), eq(e.branchId, who.branchId))).for("update");
  if (!old || old.void) throw new Stop("This expense is cancelled already.");
  await dayOpen(tx, who.branchId, old.day);
  const pay = await moneyOf(tx, who.branchId, old.code);
  await counted(tx, pay?.shiftId ?? null);
  await tx.update(e).set({ void: true, note: [old.note, `Cancelled: ${reason}`].filter(Boolean).join(". ") }).where(eq(e.id, id));
  if (pay) await tx.update(p).set({ void: true }).where(eq(p.id, pay.id));
  await log(tx, who, "Cancelled an expense", old.code, `${rs(old.amount)}, ${reason}`);
  return old;
}
export async function expenseList(db: DB, branchId: number, x: { from?: string; to?: string; q?: string; category?: string; page?: number; size?: number } = {}) {
  const size = x.size ?? 25, page = Math.max(1, x.page ?? 1), text = x.q?.trim() ?? "", like = `%${text.replace(/[%_\\]/g, "\\$&")}%`;
  const time = and(eq(e.branchId, branchId), x.from ? gte(e.day, x.from) : undefined, x.to ? lte(e.day, x.to) : undefined);
  const on = and(time, x.category ? eq(e.category, x.category) : undefined, text ? or(sql`${e.code} ilike ${like}`, sql`${e.vendor} ilike ${like}`, sql`${e.category} ilike ${like}`, sql`${e.note} ilike ${like}`, sql`${e.billNo} ilike ${like}`) : undefined);
  const sum = sql<number>`coalesce(sum(${e.amount}), 0)::float8`.mapWith(Number);
  const [rows, [n], kinds, modes] = await Promise.all([
    db.select({ e, who: t.users.name, shiftId: sql<number | null>`(select p.shift_id from payments p where p.kind = 'expense' and p.branch_id = expenses.branch_id and p.code = expenses.code limit 1)`, payId: sql<number | null>`(select p.id from payments p where p.kind = 'expense' and p.branch_id = expenses.branch_id and p.code = expenses.code limit 1)` }).from(e).leftJoin(t.users, eq(t.users.id, e.userId)).where(on).orderBy(desc(e.day), desc(e.id)).limit(size).offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(case when ${e.void} then 0 else ${e.amount} end), 0)::float8`.mapWith(Number) }).from(e).where(on),
    db.select({ name: e.category, sum, n: sql<number>`count(*)::int` }).from(e).where(and(time, eq(e.void, false))).groupBy(e.category).orderBy(desc(sum)),
    db.select({ mode: e.mode, sum }).from(e).where(and(time, eq(e.void, false))).groupBy(e.mode).orderBy(desc(sum)),
  ]);
  return { rows: rows.map(({ e, ...r }) => ({ ...e, ...r })), all: n.n, sum: n.sum, kinds, modes, page, size };
}
