import { beforeAll, describe, expect, test } from "vitest";
import { standard, type Settings } from "@/lib/rules";
import { startShift, shiftSums } from "@/server/cash";
import { customerLedger, customerList, saveCustomer, takePayment } from "@/server/customers";
import { dropPayment } from "@/server/money";
import { saleShape, sell, returnOnly, returnShape } from "@/server/selling";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>;
const set = standard as unknown as Settings;
let shirt: Awaited<ReturnType<typeof s.product>>, rahul: number;
const sale = (qty: number, pays: { mode: string; amount: number }[], key: string) => saleShape.parse({ key: `test-key-${key}`, kind: "retail", customerId: rahul, name: "", phone: "", lines: [{ variantId: shirt.v[0].id, qty, price: null, off: null, note: "", temp: null }], billOff: null, points: 0, pays: pays.map((p) => ({ ...p, ref: "" })), total: qty * 100000, note: "", dueDay: "", transport: "", lr: "", late: null, back: null, rest: { how: "refund", mode: "cash", ref: "" } });
beforeAll(async () => {
  s = await shop();
  shirt = await s.product("Casual shirt", [["40", 20]]);
  await startShift(s.db, s.who, { opening: 0, counterId: s.c1.id });
  rahul = (await saveCustomer(s.db, s.who, { kind: "retail", name: "rahul dev", phone: "9000000001", limit: 1000000, measures: { Shirt: "42", Waist: "" }, opening: 50000 })).id;
});
describe("customers", () => {
  test("a name typed in small letters gets its capitals, empty measures are left out", async () => {
    const { rows } = await customerList(s.db, s.a.id, { q: "rahul" });
    expect(rows[0]).toMatchObject({ name: "Rahul Dev", measures: { Shirt: "42" }, due: 50000, bought: 0, openBills: 1 });
    expect((await customerList(s.db, s.a.id, { wears: "42" })).all).toBe(1);
    expect((await customerList(s.db, s.b.id, {})).all).toBe(0);
  });
  test("pays the oldest bill first, and the rest is kept as advance", async () => {
    await sell(s.db, s.who, set, sale(2, [{ mode: "credit", amount: 200000 }], "k1"));
    const a = await takePayment(s.db, s.who, true, { customerId: rahul, amount: 120000, mode: "cash" });
    expect(a).toMatchObject({ left: 0, still: 130000 });
    const b = await takePayment(s.db, s.who, true, { customerId: rahul, amount: 150000, mode: "upi", ref: "utr" });
    expect(b).toMatchObject({ left: 20000, still: 0 });
    expect((await customerList(s.db, s.a.id, {})).rows[0]).toMatchObject({ due: 0, advance: 20000 });
  });
  test("cash of a due is in the drawer", async () => {
    const [shift] = await s.db.query.shifts.findMany();
    expect((await shiftSums(s.db, [shift.id])).get(shift.id)).toMatchObject({ dues: 120000, expected: 120000 });
  });
  test("the statement ends with what is open less the advance, also after a return", async () => {
    const x = await sell(s.db, s.who, set, sale(1, [{ mode: "upi", amount: 80000 }, { mode: "advance", amount: 20000 }], "k2"));
    const line = (await s.db.query.billLines.findFirst({ where: (l, { eq }) => eq(l.billId, x.id) }))!;
    await returnOnly(s.db, s.who, set, returnShape.parse({ billId: x.id, lines: [{ lineId: line.id, qty: 1, good: true, reason: "Size does not fit" }], rest: { how: "advance", mode: "cash", ref: "" } }));
    const list = await customerLedger(s.db, s.a.id, rahul), now = (await customerList(s.db, s.a.id, {})).rows[0];
    expect(now).toMatchObject({ due: 0, advance: 100000 });
    expect(list.at(-1)!.after).toBe(-100000);
    expect(list.map((e) => e.what)).toEqual(["Open from before", "Bill", "Payment", "Payment", "Bill", "Paid", "Came back"]);
  });
  test("a payment written down by mistake is taken back, unless its advance is used", async () => {
    await sell(s.db, s.who, set, sale(1, [{ mode: "credit", amount: 100000 }], "k3"));
    const { pay } = await takePayment(s.db, s.who, true, { customerId: rahul, amount: 130000, mode: "bank" });
    await expect(dropPayment(s.db, s.till, pay.id, "wrong person")).rejects.toThrow("Only a manager");
    await dropPayment(s.db, s.who, pay.id, "wrong person");
    expect((await customerList(s.db, s.a.id, { only: "due" })).rows[0]).toMatchObject({ due: 100000, advance: 100000 });
    await expect(dropPayment(s.db, s.who, pay.id, "again")).rejects.toThrow("cancelled already");
  });
  test("cash needs an open shift, and no day in the future", async () => {
    await expect(takePayment(s.db, s.till, true, { customerId: rahul, amount: 1000, mode: "cash" })).rejects.toThrow("Open your shift first");
    await expect(takePayment(s.db, s.who, true, { customerId: rahul, amount: 1000, mode: "upi", day: "2999-01-01" })).rejects.toThrow("future");
  });
});
