import { beforeAll, describe, expect, test } from "vitest";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { endShift, moveCash, startShift } from "@/server/cash";
import { approveDay, checksOf, closeDay, closedDays, closingOf, dayWords, openDayAgain, openDays } from "@/server/closing";
import { howPaid } from "@/server/reports";
import { returnOnly, returnShape, saleShape, sell } from "@/server/selling";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, shirt: Awaited<ReturnType<typeof s.product>>, n = 0;
const set = standard as unknown as Settings, day = today(), before = addDays(day, -1);
const bill = (total: number, pays: { mode: string; amount: number }[], more: object = {}) => saleShape.parse({ key: `closing-${++n}`, kind: "retail", customerId: null, name: "", phone: "", lines: [{ variantId: shirt.v[0].id, qty: total / 100000, price: null }], total, pays, ...more });
const close = (x: Partial<Parameters<typeof closeDay>[2]> = {}, who = s.who) => s.db.transaction((tx) => closeDay(tx as never, who, { day, note: "", upi: null, card: null, ...x }));
beforeAll(async () => { s = await shop(); shirt = await s.product("Casual shirt", [["40", 90], ["42", 50]]); });

describe("closing a day", () => {
  let first: { id: number }, second: { id: number };
  test("nothing sold and no shift: today is not closed yet", async () => {
    await expect(close()).rejects.toThrow("Nothing was sold today");
    expect(await openDays(s.db, s.a.id)).toEqual([]);
  });
  test("cash that stays in the drawer for the next shift is counted once", async () => {
    first = await startShift(s.db, s.till, { opening: 200000, counterId: s.c1.id });
    await sell(s.db, s.till, set, bill(300000, [{ mode: "cash", amount: 100000 }, { mode: "upi", amount: 200000 }]));
    await moveCash(s.db, s.till, { dir: "out", amount: 20000, reason: "Tea and snacks" });
    await expect(close()).rejects.toThrow("Shift 1 of Cashier is still open");
    await endShift(s.db, s.till, { id: first.id, counted: 275000, notes: {}, reason: "Change given twice" });
    second = await startShift(s.db, s.till, { opening: 275000, counterId: s.c1.id });
    await sell(s.db, s.till, set, bill(100000, [{ mode: "cash", amount: 100000 }]));
    let d = await closingOf(s.db, s.a.id, day);
    expect(d.cash).toMatchObject({ opening: 200000, sales: 200000, cashOut: 20000, expected: 375000 + 5000, counted: null, open: 1 });
    await endShift(s.db, s.till, { id: second.id, counted: 375000, notes: {}, reason: "" });
    d = await closingOf(s.db, s.a.id, day);
    // 2,000 at first, 2,000 sold, 200 out = 3,800. 3,750 is there.
    expect(d.cash).toMatchObject({ expected: 380000, counted: 375000, open: 0 });
  });
  test("credit, what came back and money add up to the bills", async () => {
    await startShift(s.db, s.who, { opening: 0, counterId: s.c2.id });
    const { saveCustomer } = await import("@/server/customers");
    await saveCustomer(s.db, s.who, { name: "Rahul", phone: "9000000001", limit: 500000 } as never).catch(() => null);
    const sold = await sell(s.db, s.who, set, bill(200000, [{ mode: "upi", amount: 50000 }, { mode: "credit", amount: 150000 }], { name: "Rahul", phone: "9000000001" })).catch((e) => e.message);
    const ways = await howPaid(s.db, s.a.id, day, day), sums = (await closingOf(s.db, s.a.id, day)).sums;
    expect(ways.reduce((a, x) => a + x.amount, 0)).toBe(sums.gross);
    if (typeof sold !== "string") expect(ways.find((w) => w.mode === "credit")).toMatchObject({ amount: 150000, n: 1 });
    else throw new Error(sold);
    const { shiftList } = await import("@/server/cash");
    const [mine] = await shiftList(s.db, s.a.id, { userId: s.who.id, open: true });
    await endShift(s.db, s.who, { id: mine.id, counted: 0, notes: {}, reason: "" });
  });
  test("a difference needs a note, also at the card machine and in the UPI app", async () => {
    await expect(close()).rejects.toThrow("₹50 cash is missing");
    await expect(close({ upi: 240000, card: 0 })).rejects.toThrow("₹100 UPI is missing");
  });
  test("a cashier sends it, a manager approves it, and the day is shut", async () => {
    const row = await close({ note: "Change given twice", upi: 250000, card: 0 }, s.till);
    expect(row).toMatchObject({ status: "sent", bills: 3, gross: 600000, net: 600000, expected: 380000, counted: 375000, profit: 600000 - 6 * 60000, okBy: null });
    expect(row.detail).toMatchObject({ upi: 250000, upiSeen: 250000, credit: 150000, cash: 200000, opening: 200000 });
    await expect(sell(s.db, s.who, set, bill(100000, [{ mode: "upi", amount: 100000 }]))).rejects.toThrow("Today is closed already");
    await expect(close({ note: "again" })).rejects.toThrow("is closed already");
    await expect(approveDay(s.db, s.till, row.id)).rejects.toThrow("Only a manager");
    expect(await approveDay(s.db, s.who, row.id)).toMatchObject({ status: "ok", okBy: s.who.id });
    expect((await closingOf(s.db, s.a.id, day)).shifts.every((x) => x.reviewedAt)).toBe(true);
    expect(dayWords("Shop", "Main", await closingOf(s.db, s.a.id, day), (m) => m)).toContain("Cash counted ₹3,750, ₹50 missing");
  });
  test("it can be opened again with a reason", async () => {
    const { rows: [r] } = await closedDays(s.db, s.a.id);
    await expect(openDayAgain(s.db, s.who, r.id!, "")).rejects.toThrow("Write why");
    await openDayAgain(s.db, s.who, r.id!, "One more customer");
    await sell(s.db, s.who, { ...set, rules: { ...set.rules, needShift: false } }, bill(100000, [{ mode: "upi", amount: 100000 }]));
    await close({ note: "Change given twice" });
    expect((await closedDays(s.db, s.a.id)).rows[0]).toMatchObject({ day, status: "ok", gross: 700000, later: 0, by: "Owner", boss: "Owner" });
  });
});
describe("earlier days", () => {
  test("a forgotten day is found, and a late bill is seen after the closing", async () => {
    await sell(s.db, s.who, set, bill(100000, [{ mode: "cash", amount: 100000 }], { late: { day: before, time: "18:30", reason: "No current" } }));
    // Today was the first day that was closed: earlier ones are not asked for
    expect(await openDays(s.db, s.a.id)).toEqual([]);
    await close({ day: before });
    await sell(s.db, s.who, set, bill(200000, [{ mode: "cash", amount: 200000 }], { late: { day: before, time: "19:30", reason: "No current" } }));
    const { rows, all } = await closedDays(s.db, s.a.id);
    expect(all).toBe(2);
    expect(rows[1]).toMatchObject({ day: before, net: 300000, later: 200000 });
    expect(await closingOf(s.db, s.a.id, before)).toMatchObject({ looseIn: 300000, looseOut: 0 });
  });
  test("the checks: numbers without a gap, late bills, and who changed what", async () => {
    const [last] = (await s.db.query.bills.findMany({ orderBy: (b, { desc }) => desc(b.id), limit: 1 }));
    await returnOnly(s.db, s.who, set, returnShape.parse({ key: "closing-back-1", billId: last.id, lines: [{ lineId: (await s.db.query.billLines.findFirst({ where: (l, { eq }) => eq(l.billId, last.id) }))!.id, qty: 1, reason: "Other", good: true }], rest: { how: "refund", mode: "upi", ref: "" } })).catch(() => null);
    const c = await checksOf(s.db, s.a.id, day);
    expect(c.numbers).toMatchObject({ gap: 0 });
    expect(c.moves).toMatchObject([{ dir: "out", amount: 20000, reason: "Tea and snacks" }]);
    expect(c.notes.map((x) => x.action)).toEqual(expect.arrayContaining(["Added a late bill", "Closed the day", "Opened a closed day again"]));
    expect((await checksOf(s.db, s.a.id, before)).late).toMatchObject({ n: 2, sum: 300000 });
  });
});
