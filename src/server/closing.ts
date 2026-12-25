import { and, asc, desc, eq, gte, isNull, lt, lte, ne, notInArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { t, type DB, type Tx } from "@/db";
import type { Role } from "@/db/schema";
import { addDays, many, rs, showDay, today } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { shiftList } from "./cash";
import { addUp, dayRows, howPaid, type Day } from "./reports";
import { log } from "./shared";

type Who = { id: number; branchId: number; name: string; role: Role };
const c = t.dayCloses, b = t.bills;
const big = (x: SQL) => sql<number>`coalesce(sum(${x}), 0)::float8`.mapWith(Number);
const boss = alias(t.users, "boss");
const trusted = (who: Who) => who.role === "owner" || who.role === "manager";

export type Drawers = { opening: number; sales: number; dues: number; cashIn: number; cashOut: number; refunds: number; paidOut: number; expected: number; counted: number | null; open: number };
type Shift = Awaited<ReturnType<typeof shiftList>>[number];
/** All drawers of a day as one. Cash that stays in a drawer from one shift to the next is there only once. */
export function drawers(shifts: Shift[]): Drawers {
  const list = [...shifts].sort((x, y) => x.no - y.no), last = new Map<number, Shift>();
  const all: Drawers = { opening: 0, sales: 0, dues: 0, cashIn: 0, cashOut: 0, refunds: 0, paidOut: 0, expected: 0, counted: 0, open: 0 };
  for (const s of list) {
    const before = last.get(s.counterId), stays = before?.status === "closed" ? Math.min(s.opening, before.counted ?? 0) : 0;
    for (const k of ["sales", "dues", "cashIn", "cashOut", "refunds", "paidOut"] as const) all[k] += s.sums[k];
    all.opening += s.opening - stays;
    all.expected += (s.status === "closed" ? (s.expected ?? 0) : s.sums.expected) - stays;
    if (s.status === "closed") all.counted = (all.counted ?? 0) + (s.counted ?? 0) - stays;
    else all.open++;
    last.set(s.counterId, s);
  }
  if (all.open) all.counted = null;
  return all;
}

/** Everything about one day of a branch, as it stands now */
export async function closingOf(db: DB, branchId: number, day: string) {
  const p = t.payments;
  const [rows, wholesale, shifts, modes, loose, [held], [closed]] = await Promise.all([
    dayRows(db, branchId, day, day), dayRows(db, branchId, day, day, { kind: "wholesale" }), shiftList(db, branchId, { day, limit: 200 }), howPaid(db, branchId, day, day),
    db.select({ dir: p.dir, sum: big(sql`${p.amount}`) }).from(p).where(and(eq(p.branchId, branchId), eq(p.day, day), eq(p.mode, "cash"), eq(p.void, false), isNull(p.shiftId))).groupBy(p.dir),
    db.select({ n: sql<number>`count(*)::int` }).from(t.held).where(eq(t.held.branchId, branchId)),
    db.select({ row: c, by: t.users.name, boss: boss.name }).from(c).innerJoin(t.users, eq(t.users.id, c.userId)).leftJoin(boss, eq(boss.id, c.okBy)).where(and(eq(c.branchId, branchId), eq(c.day, day))),
  ]);
  const side = (dir: string) => loose.find((x) => x.dir === dir)?.sum ?? 0;
  return {
    day, sums: addUp(rows), wholesale: addUp(wholesale), shifts: [...shifts].sort((x, y) => x.no - y.no), cash: drawers(shifts), modes, held: held.n,
    /** Cash that never lay in a drawer: late bills, and what was paid from another purse */
    looseIn: side("in"), looseOut: side("out"),
    closed: closed ? { ...closed.row, by: closed.by, boss: closed.boss } : null,
  };
}
export type Closing = Awaited<ReturnType<typeof closingOf>>;
const paidBy = (x: Closing, mode: string) => x.modes.find((m) => m.mode === mode)?.amount ?? 0;

/**
 * Closes a day. Nothing is added to it after that, except a late bill by a manager.
 * upi and card are what the phone and the card machine say, when somebody has looked.
 */
export async function closeDay(tx: Tx, who: Who, x: { day: string; note: string; upi: number | null; card: number | null }) {
  if (x.day > today()) throw new Stop("This day has not come yet.");
  const d = await closingOf(tx, who.branchId, x.day);
  if (d.closed) throw new Stop(`${showDay(x.day)} is closed already.`);
  const open = d.shifts.find((s) => s.status === "open");
  if (open) throw new Stop(`Shift ${open.no} of ${open.who} is still open. Close it first.`);
  if (!d.shifts.length && !d.sums.bills && x.day === today()) throw new Stop("Nothing was sold today yet.");
  const wrong = [
    [d.cash.counted! - d.cash.expected, "cash"], [x.upi === null ? 0 : x.upi - paidBy(d, "upi"), "UPI"], [x.card === null ? 0 : x.card - paidBy(d, "card"), "card"],
  ].filter(([n]) => n) as [number, string][];
  if (wrong.length && !x.note) throw new Stop(`${wrong.map(([n, name]) => `${rs(Math.abs(n))} ${name} ${n < 0 ? "is missing" : "is too much"}`).join(", ")}. Please write why.`, { field: "note" });
  const { expected, counted, open: _, ...flows } = d.cash;
  const own = trusted(who), pays = Object.fromEntries(d.modes.map((m) => [m.mode, m.amount]));
  const [row] = await tx.insert(c).values({
    branchId: who.branchId, day: x.day, status: own ? "ok" : "sent", bills: d.sums.bills, gross: d.sums.gross, returns: d.sums.returns, net: d.sums.net, expected, counted: counted ?? 0, profit: d.sums.profit,
    detail: { ...pays, ...flows, pieces: d.sums.pieces, off: d.sums.off, backs: d.sums.backs, ...(x.upi === null ? {} : { upiSeen: x.upi }), ...(x.card === null ? {} : { cardSeen: x.card }) },
    note: x.note, userId: who.id, ...(own ? { okBy: who.id, okAt: new Date() } : {}),
  }).returning();
  // Whoever closes the day and may do so has looked at its shifts too
  if (own) await reviewed(tx, who, x.day);
  await log(tx, who, "Closed the day", showDay(x.day), `Net sales ${rs(row.net)}, ${wrong.length ? `${wrong.map(([n, name]) => `${rs(n)} ${name}`).join(", ")}: ${x.note}` : "everything matches"}`);
  return row;
}
const reviewed = (tx: Tx, who: Who, day: string) => tx.update(t.shifts).set({ reviewedBy: who.id, reviewedAt: new Date() }).where(and(eq(t.shifts.branchId, who.branchId), eq(t.shifts.day, day), eq(t.shifts.status, "closed"), isNull(t.shifts.reviewedAt)));

export async function approveDay(tx: Tx, who: Who, id: number) {
  if (!trusted(who)) throw new Stop("Only a manager can approve a day.");
  const [row] = await tx.update(c).set({ status: "ok", okBy: who.id, okAt: new Date() }).where(and(eq(c.id, id), eq(c.branchId, who.branchId), eq(c.status, "sent"))).returning();
  if (!row) throw new Stop("This day is approved already.");
  await reviewed(tx, who, row.day);
  await log(tx, who, "Approved a day", showDay(row.day));
  return row;
}
/** Closed too early: the shop goes on, and the day is closed once more later */
export async function openDayAgain(tx: Tx, who: Who, id: number, reason: string) {
  if (!trusted(who)) throw new Stop("Only a manager can open a day again.");
  if (!reason) throw new Stop("Write why the day is opened again.", { field: "reason" });
  const [row] = await tx.delete(c).where(and(eq(c.id, id), eq(c.branchId, who.branchId))).returning();
  if (!row) throw new Stop("This day is open already.");
  await log(tx, who, "Opened a closed day again", showDay(row.day), reason);
  return row;
}

/** Days with bills or shifts that nobody has closed, the oldest first. A shop that has never closed a day is asked only for yesterday. */
export async function openDays(db: DB, branchId: number): Promise<string[]> {
  const now = today(), [first] = await db.select({ day: sql<string | null>`min(${c.day})::text` }).from(c).where(eq(c.branchId, branchId));
  const from = [first.day ?? addDays(now, -1), addDays(now, -31)].sort()[1];
  const [bills, shifts, closed] = await Promise.all([
    db.selectDistinct({ day: b.day }).from(b).where(and(eq(b.branchId, branchId), ne(b.kind, "opening"), gte(b.day, from), lt(b.day, now))),
    db.selectDistinct({ day: t.shifts.day }).from(t.shifts).where(and(eq(t.shifts.branchId, branchId), gte(t.shifts.day, from), lt(t.shifts.day, now))),
    db.select({ day: c.day }).from(c).where(and(eq(c.branchId, branchId), gte(c.day, from))),
  ]);
  const done = new Set(closed.map((x) => x.day));
  return [...new Set([...bills, ...shifts].map((x) => x.day))].filter((d) => !done.has(d)).sort();
}

export type Closed = Day & { id: number | null; status: "ok" | "sent" | "open"; expected: number | null; counted: number | null; by: string; boss: string | null; note: string; /** Added after the closing, by a late bill */ later: number };
/** Closed days and forgotten ones, the newest first. Sales are the ones of now, so a late bill is in them. */
export async function closedDays(db: DB, branchId: number, x: { from?: string; to?: string; page?: number; size?: number } = {}): Promise<{ rows: Closed[]; all: number }> {
  const size = x.size ?? 30, mine = and(eq(c.branchId, branchId), x.from ? gte(c.day, x.from) : undefined, x.to ? lte(c.day, x.to) : undefined);
  const [list, [n], forgotten] = await Promise.all([
    db.select({ row: c, by: t.users.name, boss: boss.name }).from(c).innerJoin(t.users, eq(t.users.id, c.userId)).leftJoin(boss, eq(boss.id, c.okBy)).where(mine).orderBy(desc(c.day)).limit(size).offset(((x.page ?? 1) - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(c).where(mine), (x.page ?? 1) === 1 ? openDays(db, branchId) : [],
  ]);
  const lost = forgotten.filter((d) => (!x.from || d >= x.from) && (!x.to || d <= x.to));
  const days = [...list.map((r) => r.row.day), ...lost].sort();
  if (!days.length) return { rows: [], all: 0 };
  const now = new Map((await dayRows(db, branchId, days[0], days[days.length - 1])).map((d) => [d.day, d]));
  const none = addUp([]);
  const rows: Closed[] = [
    ...list.map(({ row, by, boss }) => { const d = now.get(row.day) ?? { ...none, day: row.day }; return { ...d, id: row.id, status: row.status, expected: row.expected, counted: row.counted, by, boss, note: row.note, later: d.net - row.net }; }),
    ...lost.map((day) => ({ ...(now.get(day) ?? { ...none, day }), id: null, status: "open" as const, expected: null, counted: null, by: "", boss: null, note: "", later: 0 })),
  ];
  return { rows: rows.sort((m, k) => k.day.localeCompare(m.day)), all: n.n };
}

/* ---------- What deserves a look ---------- */
/** What was written down on this day, without the everyday things */
export const dull = ["Closed a shift", "Opened a shift", "Approved a shift", "New purchase", "Added a customer", "Paid a supplier", "Signed in", "Started a count", "Added a product"];
export async function checksOf(db: DB, branchId: number, day: string) {
  const at = sql`(${t.audit.at} at time zone 'Asia/Kolkata')::date`;
  const [notes, [numbers], [late], [below], [minus], moves] = await Promise.all([
    db.select({ id: t.audit.id, action: t.audit.action, about: t.audit.about, detail: t.audit.detail, at: t.audit.at, who: t.users.name }).from(t.audit).leftJoin(t.users, eq(t.users.id, t.audit.userId)).where(and(eq(t.audit.branchId, branchId), sql`${at} = ${day}`, notInArray(t.audit.action, dull))).orderBy(asc(t.audit.id)).limit(300),
    // A number that is missing would mean that a bill has disappeared
    db.select({ n: sql<number>`count(*)::int`, first: sql<number | null>`min(${b.no})`, last: sql<number | null>`max(${b.no})` }).from(b).where(and(eq(b.branchId, branchId), eq(b.kind, "retail"), sql`${b.no} between (select min(x.no) from bills x where x.branch_id = ${branchId} and x.kind = 'retail' and x.day = ${day} and not x.late) and (select max(x.no) from bills x where x.branch_id = ${branchId} and x.kind = 'retail' and x.day = ${day} and not x.late)`)),
    db.select({ n: sql<number>`count(*)::int`, sum: big(sql`${b.total}`) }).from(b).where(and(eq(b.branchId, branchId), eq(b.day, day), eq(b.late, true))),
    db.select({ n: sql<number>`count(distinct ${b.id})::int`, sum: big(sql`${t.billLines.cost} * ${t.billLines.qty} - (${t.billLines.total} - ${t.billLines.share})`) }).from(t.billLines).innerJoin(b, eq(b.id, t.billLines.billId)).where(and(eq(b.branchId, branchId), eq(b.day, day), ne(b.kind, "opening"), sql`${t.billLines.cost} * ${t.billLines.qty} > ${t.billLines.total} - ${t.billLines.share}`)),
    db.select({ n: sql<number>`count(*)::int` }).from(t.variants).where(and(eq(t.variants.branchId, branchId), eq(t.variants.active, true), lt(t.variants.stock, 0))),
    db.select({ id: t.cashMoves.id, dir: t.cashMoves.dir, amount: t.cashMoves.amount, reason: t.cashMoves.reason, note: t.cashMoves.note, at: t.cashMoves.at, who: t.users.name }).from(t.cashMoves).innerJoin(t.users, eq(t.users.id, t.cashMoves.userId)).innerJoin(t.shifts, eq(t.shifts.id, t.cashMoves.shiftId)).where(and(eq(t.cashMoves.branchId, branchId), eq(t.shifts.day, day))).orderBy(asc(t.cashMoves.id)),
  ]);
  const gap = numbers.first === null ? 0 : numbers.last! - numbers.first + 1 - numbers.n;
  return { notes, numbers: { ...numbers, gap }, late, below, minus: minus.n, moves };
}

/** The words for the owner's phone */
export function dayWords(shop: string, branch: string, d: Closing, name: (mode: string) => string) {
  const cash = d.cash.counted === null ? 0 : d.cash.counted - d.cash.expected;
  return [
    `${shop}, ${branch}`, `*${showDay(d.day)}*`, "", `Net sales *${rs(d.sums.net)}*`, `${many(d.sums.bills, "bill")}, ${many(d.sums.pieces, "piece")}`, ...(d.sums.returns ? [`Came back ${rs(d.sums.returns)}`] : []), "",
    ...d.modes.map((m) => `${name(m.mode)} ${rs(m.amount)}`), "", ...(d.shifts.length ? [`Cash counted ${rs(d.cash.counted ?? 0)}, ${cash ? `${rs(Math.abs(cash))} ${cash < 0 ? "missing" : "too much"}` : "it matches"}`] : []), ...(d.closed?.note ? [d.closed.note] : []),
  ].join("\n");
}
