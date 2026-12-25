import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import type { Role } from "@/db/schema";
import { rs, today } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { dayOpen, openShift } from "./money";
import { log, nextNo } from "./shared";

type Who = { id: number; branchId: number; name: string; role: Role };
export type Shift = typeof t.shifts.$inferSelect;

export async function startShift(tx: Tx, who: Who, x: { opening: number; counterId: number; note?: string }) {
  await dayOpen(tx, who.branchId);
  const [c] = await tx.select().from(t.counters).where(and(eq(t.counters.id, x.counterId), eq(t.counters.branchId, who.branchId)));
  if (!c) throw new Stop("Choose the counter.", { field: "counterId" });
  if (!c.active) throw new Stop(`${c.name} is switched off.`, { field: "counterId" });
  if (await openShift(tx, who.id)) throw new Stop("You have an open shift already.");
  const [there] = await tx.select({ name: t.users.name }).from(t.shifts).innerJoin(t.users, eq(t.users.id, t.shifts.userId)).where(and(eq(t.shifts.counterId, c.id), eq(t.shifts.status, "open")));
  if (there) throw new Stop(`${there.name} has a shift open at ${c.name}. Choose another counter, or close that shift first.`, { field: "counterId" });
  const [s] = await tx.insert(t.shifts).values({ branchId: who.branchId, no: await nextNo(tx, who.branchId, "shift"), counterId: c.id, userId: who.id, day: today(), opening: x.opening }).returning();
  await log(tx, who, "Opened a shift", `Shift ${s.no}, ${c.name}`, `${rs(x.opening)}${x.note ? `, ${x.note}` : ""}`);
  return s;
}

export type ShiftSums = { opening: number; sales: number; dues: number; cashIn: number; cashOut: number; refunds: number; paidOut: number; expected: number; bills: number; total: number; credit: number; upi: number; card: number; bank: number };
/** What should lie in the drawer, and what went through it */
export async function shiftSums(db: DB, ids: number[]): Promise<Map<number, ShiftSums>> {
  const out = new Map<number, ShiftSums>();
  if (!ids.length) return out;
  const n = (x: ReturnType<typeof sql>) => sql<number>`coalesce(${x}, 0)::float8`.mapWith(Number);
  const p = t.payments, m = t.cashMoves, b = t.bills;
  const [shifts, pays, moves, bills] = await Promise.all([
    db.select({ id: t.shifts.id, opening: t.shifts.opening }).from(t.shifts).where(inArray(t.shifts.id, ids)),
    db.select({ id: p.shiftId, dir: p.dir, kind: p.kind, mode: p.mode, sum: n(sql`sum(${p.amount})`) }).from(p).where(and(inArray(p.shiftId, ids), eq(p.void, false))).groupBy(p.shiftId, p.dir, p.kind, p.mode),
    db.select({ id: m.shiftId, dir: m.dir, sum: n(sql`sum(${m.amount})`) }).from(m).where(inArray(m.shiftId, ids)).groupBy(m.shiftId, m.dir),
    db.select({ id: b.shiftId, n: n(sql`count(*)`), total: n(sql`sum(${b.total})`), due: n(sql`sum(${b.total} - ${b.paid})`) }).from(b).where(and(inArray(b.shiftId, ids), ne(b.kind, "opening"))).groupBy(b.shiftId),
  ]);
  for (const s of shifts) {
    const pay = (f: (x: (typeof pays)[number]) => boolean) => pays.filter((x) => x.id === s.id && f(x)).reduce((a, x) => a + x.sum, 0);
    const move = (dir: string) => moves.find((x) => x.id === s.id && x.dir === dir)?.sum ?? 0;
    const cash = (x: (typeof pays)[number]) => x.mode === "cash";
    const bill = bills.find((x) => x.id === s.id);
    const r = {
      opening: s.opening, sales: pay((x) => cash(x) && x.kind === "sale"), dues: pay((x) => cash(x) && x.dir === "in" && x.kind !== "sale"), cashIn: move("in"), cashOut: move("out"),
      refunds: pay((x) => cash(x) && x.kind === "refund"), paidOut: pay((x) => cash(x) && x.dir === "out" && x.kind !== "refund"), expected: 0, bills: bill?.n ?? 0, total: bill?.total ?? 0, credit: bill?.due ?? 0,
      upi: pay((x) => x.mode === "upi" && x.dir === "in"), card: pay((x) => x.mode === "card" && x.dir === "in"), bank: pay((x) => x.mode === "bank" && x.dir === "in"),
    };
    r.expected = r.opening + r.sales + r.dues + r.cashIn - r.cashOut - r.refunds - r.paidOut;
    out.set(s.id, r);
  }
  return out;
}

/** Cash that goes into the drawer or out of it without a bill */
export async function moveCash(tx: Tx, who: Who, x: { dir: "in" | "out"; amount: number; reason: string; note?: string }) {
  const s = await openShift(tx, who.id, who.branchId);
  if (!s) throw new Stop("Open your shift first.");
  if (x.dir === "out") {
    const left = (await shiftSums(tx, [s.id])).get(s.id)!.expected;
    if (x.amount > left) throw new Stop(`Only ${rs(left)} should be in the drawer.`, { field: "amount" });
  }
  const [m] = await tx.insert(t.cashMoves).values({ branchId: who.branchId, shiftId: s.id, userId: who.id, ...x, note: x.note ?? "" }).returning();
  await log(tx, who, x.dir === "in" ? "Put cash in" : "Took cash out", `Shift ${s.no}`, `${rs(x.amount)}, ${x.reason}`);
  return m;
}

/** Closes a shift. A manager may close the forgotten shift of somebody else. */
export async function endShift(tx: Tx, who: Who, x: { id: number; counted: number; notes: Record<string, number>; reason: string }) {
  const [s] = await tx.select().from(t.shifts).where(and(eq(t.shifts.id, x.id), eq(t.shifts.branchId, who.branchId))).for("update");
  if (!s) throw new Stop("This shift is not there.");
  if (s.status === "closed") throw new Stop("This shift is closed already.");
  if (s.userId !== who.id && who.role !== "owner" && who.role !== "manager") throw new Stop("Only a manager can close the shift of somebody else.");
  const { expected } = (await shiftSums(tx, [s.id])).get(s.id)!;
  const diff = x.counted - expected;
  if (diff && !x.reason) throw new Stop(`${rs(Math.abs(diff))} ${diff < 0 ? "is missing" : "is too much"}. Please write why.`, { field: "reason" });
  // Those who answer for the cash have looked at it themselves
  const own = who.role !== "cashier";
  await tx.update(t.shifts).set({ status: "closed", expected, counted: x.counted, notes: x.notes, reason: x.reason, closedAt: new Date(), ...(own ? { reviewedBy: who.id, reviewedAt: new Date() } : {}) }).where(eq(t.shifts.id, s.id));
  await log(tx, who, "Closed a shift", `Shift ${s.no}`, diff ? `${rs(diff)} different: ${x.reason}` : "The cash matches");
  return { ...s, expected, counted: x.counted, diff };
}
export async function reviewShift(tx: Tx, who: Who, id: number) {
  if (who.role !== "owner" && who.role !== "manager") throw new Stop("Only a manager can approve a shift.");
  const [s] = await tx.update(t.shifts).set({ reviewedBy: who.id, reviewedAt: new Date() }).where(and(eq(t.shifts.id, id), eq(t.shifts.branchId, who.branchId), eq(t.shifts.status, "closed"))).returning();
  if (!s) throw new Stop("This shift is not closed yet.");
  await log(tx, who, "Approved a shift", `Shift ${s.no}`);
  return s;
}

/** Shifts with their numbers, the newest first */
export async function shiftList(db: DB, branchId: number, x: { id?: number; userId?: number; day?: string; from?: string; to?: string; open?: boolean; limit?: number } = {}) {
  const s = t.shifts;
  const rows = await db.select({ shift: s, who: t.users.name, counter: t.counters.name, boss: sql<string | null>`(select u.name from users u where u.id = shifts.reviewed_by)` }).from(s)
    .innerJoin(t.users, eq(t.users.id, s.userId)).innerJoin(t.counters, eq(t.counters.id, s.counterId))
    .where(and(eq(s.branchId, branchId), x.id ? eq(s.id, x.id) : undefined, x.userId ? eq(s.userId, x.userId) : undefined, x.day ? eq(s.day, x.day) : undefined, x.from ? sql`${s.day} >= ${x.from}` : undefined, x.to ? sql`${s.day} <= ${x.to}` : undefined, x.open ? eq(s.status, "open") : undefined))
    .orderBy(desc(s.id)).limit(x.limit ?? 30);
  const sums = await shiftSums(db, rows.map((r) => r.shift.id));
  return rows.map(({ shift, ...r }) => ({ ...shift, ...r, sums: sums.get(shift.id)! }));
}
