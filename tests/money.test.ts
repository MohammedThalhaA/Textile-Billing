import { beforeAll, describe, expect, test } from "vitest";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { endShift, shiftSums, startShift } from "@/server/cash";
import { dropExpense, expenseList, saveExpense, type ExpenseIn } from "@/server/expenses";
import { addUp, backReasons, backSums, byCashier, cameBack, conditions, dayRows, everyDay, exchanges, refunds, storeCredit } from "@/server/reports";
import { returnOnly, returnShape, saleShape, sell } from "@/server/selling";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, shirt: Awaited<ReturnType<typeof s.product>>, shift: { id: number };
const set = standard as unknown as Settings, day = today();
const tea = (x: Partial<ExpenseIn> = {}): ExpenseIn => ({ day, category: "Tea and snacks", vendor: "Tea shop", billNo: "", billDay: null, amount: 35000, mode: "cash", note: "", drawer: true, ...x });
const sale = (qty: number, pays: { mode: string; amount: number }[], key: string, more: object = {}) => saleShape.parse({ key: `test-key-${key}`, kind: "retail", customerId: null, name: "Arun", phone: "9000000009", lines: [{ variantId: shirt.v[0].id, qty, price: null, off: null, note: "", temp: null }], billOff: null, points: 0, pays: pays.map((p) => ({ ...p, ref: "" })), total: qty * 100000, note: "", dueDay: "", transport: "", lr: "", late: null, back: null, rest: { how: "refund", mode: "cash", ref: "" }, ...more });
beforeAll(async () => {
  s = await shop();
  shirt = await s.product("Casual shirt", [["40", 50], ["42", 50]]);
  shift = await startShift(s.db, s.who, { opening: 100000, counterId: s.c1.id });
});
describe("expenses", () => {
  test("cash out of the drawer is missing there, other money is not", async () => {
    const a = await saveExpense(s.db, s.who, tea());
    await saveExpense(s.db, s.who, tea({ category: "Rent", mode: "bank", amount: 3500000 }));
    await saveExpense(s.db, s.who, tea({ amount: 10000, drawer: false }));
    expect(a.code).toBe("SM-EX-0001");
    expect((await shiftSums(s.db, [shift.id])).get(shift.id)).toMatchObject({ paidOut: 35000, expected: 65000 });
    const list = await expenseList(s.db, s.a.id, { from: day, to: day });
    expect(list).toMatchObject({ all: 3, sum: 3545000 });
    expect(list.kinds.map((k) => [k.name, k.sum])).toEqual([["Rent", 3500000], ["Tea and snacks", 45000]]);
  });
  test("a change goes into the drawer too, and cancelling gives the cash back", async () => {
    const [first] = (await expenseList(s.db, s.a.id, {})).rows.filter((x) => x.code === "SM-EX-0001");
    await saveExpense(s.db, s.who, { ...tea({ amount: 30000 }), id: first.id });
    expect((await shiftSums(s.db, [shift.id])).get(shift.id)!.expected).toBe(70000);
    await expect(dropExpense(s.db, s.who, first.id, "")).rejects.toThrow("Write why");
    await dropExpense(s.db, s.who, first.id, "written twice");
    expect((await shiftSums(s.db, [shift.id])).get(shift.id)!.expected).toBe(100000);
    expect(await expenseList(s.db, s.a.id, {})).toMatchObject({ all: 3, sum: 3510000 });
  });
  test("no day in the future, and cash of another day is not in the drawer", async () => {
    await expect(saveExpense(s.db, s.who, tea({ day: addDays(day, 1) }))).rejects.toThrow("future");
    await expect(saveExpense(s.db, s.who, tea({ day: addDays(day, -1) }))).rejects.toThrow("drawer of today");
    await expect(saveExpense(s.db, s.till, tea())).rejects.toThrow("no open shift");
  });
});
describe("reports", () => {
  let first: { id: number };
  test("sales, returns and profit of a day", async () => {
    first = await sell(s.db, s.who, set, sale(3, [{ mode: "upi", amount: 300000 }], "a"));
    const [line] = await s.db.query.billLines.findMany({ where: (l, { eq }) => eq(l.billId, first.id) });
    await returnOnly(s.db, s.who, set, returnShape.parse({ billId: first.id, lines: [{ lineId: line.id, qty: 1, good: true, reason: "Size does not fit" }], rest: { how: "refund", mode: "upi", ref: "" } }));
    const [d] = await dayRows(s.db, s.a.id, day, day);
    expect(d).toMatchObject({ bills: 1, gross: 300000, returns: 100000, net: 200000, cost: 180000, backCost: 60000, profit: 80000, pieces: 3, backs: 1, backPieces: 1 });
  });
  test("an exchange, a damaged piece and store credit", async () => {
    const [line] = await s.db.query.billLines.findMany({ where: (l, { eq }) => eq(l.billId, first.id) });
    await sell(s.db, s.who, set, sale(1, [], "b", { lines: [{ variantId: shirt.v[1].id, qty: 1, price: null, off: null, note: "", temp: null }], back: { billId: first.id, lines: [{ lineId: line.id, qty: 1, good: true, reason: "Size does not fit" }] } }));
    await returnOnly(s.db, s.who, set, returnShape.parse({ billId: first.id, lines: [{ lineId: line.id, qty: 1, good: false, reason: "Stitching problem" }], rest: { how: "advance", mode: "cash", ref: "" } }));
    expect(await backSums(s.db, s.a.id, day, day)).toMatchObject({ n: 3, total: 300000, refund: 100000, advance: 100000, swaps: 1, gross: 400000 });
    expect((await exchanges(s.db, s.a.id, day, day))[0]).toMatchObject({ old: "SM-0001", fresh: "SM-0002", bought: 100000, back: 100000, used: 100000, refund: 0 });
    expect((await refunds(s.db, s.a.id, day, day)).map((x) => [x.back, x.amount, x.mode])).toEqual([["SM-R-0001", 100000, "upi"]]);
    expect((await cameBack(s.db, s.a.id, day, day)).map((x) => [x.code, x.condition, x.qty])).toEqual([["SM-R-0003", "damaged", 1], ["SM-R-0002", "good", 1], ["SM-R-0001", "good", 1]]);
    expect(await backReasons(s.db, s.a.id, day, day)).toMatchObject({ why: [{ name: "Size does not fit", n: 2 }, { name: "Stitching problem", n: 1 }], what: [{ name: "Casual shirt", n: 3 }] });
    expect((await conditions(s.db, s.a.id, day, day)).map((x) => [x.condition, x.qty, x.cost])).toEqual([["good", 2, 120000], ["damaged", 1, 60000]]);
    expect(await storeCredit(s.db, s.a.id)).toMatchObject([{ phone: "9000000009", given: 100000, used: 0, left: 100000 }]);
    const [c] = await storeCredit(s.db, s.a.id);
    await sell(s.db, s.who, set, sale(1, [{ mode: "advance", amount: 60000 }, { mode: "upi", amount: 40000 }], "c", { customerId: c.id }));
    expect(await storeCredit(s.db, s.a.id)).toMatchObject([{ given: 100000, used: 60000, left: 40000 }]);
  });
  test("each person with what was sold and taken back, and days without a sale", async () => {
    expect(await byCashier(s.db, s.a.id, day, day)).toMatchObject([{ name: "Owner", bills: 3, gross: 500000, backs: 3, returns: 300000, net: 200000 }]);
    const days = everyDay(await dayRows(s.db, s.a.id, addDays(day, -6), day), addDays(day, -6), day);
    expect(days).toHaveLength(7);
    expect(addUp(days)).toMatchObject({ bills: 3, net: 200000, profit: 80000 });
    expect(await dayRows(s.db, s.b.id, day, day)).toEqual([]);
  });
  test("cash that was counted in a closed shift stays as it is", async () => {
    const x = await saveExpense(s.db, s.who, tea());
    await endShift(s.db, s.who, { id: shift.id, counted: 65000, notes: {}, reason: "" });
    await expect(dropExpense(s.db, s.who, x.id, "wrong")).rejects.toThrow("counted in shift");
    await expect(saveExpense(s.db, s.who, { ...tea({ amount: 1000 }), id: x.id })).rejects.toThrow("counted in shift");
    await saveExpense(s.db, s.who, { ...tea({ note: "for the staff" }), id: x.id });
  });
});
