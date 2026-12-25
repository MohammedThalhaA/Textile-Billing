import { beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { endShift, moveCash, shiftList, shiftSums, startShift } from "@/server/cash";
import { saveCustomer } from "@/server/customers";
import { billList, billOf, paperOf, returnOnly, returnShape, saleShape, sell, type SaleSent } from "@/server/selling";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, set: Settings, n = 0;
type P = Awaited<ReturnType<typeof s.product>>;
let shirt: P, belt: P;
const by = () => s.till, boss = () => ({ ...s.till, boss: { id: s.owner.id, name: "Owner" } });
/** A bill from the counter, all in one transaction as in the program */
const bill = (x: Partial<SaleSent>, who: Parameters<typeof sell>[1] = by(), over: Settings = set) =>
  s.db.transaction((tx) => sell(tx, who, over, saleShape.parse({ key: `test-key-${++n}`, customerId: null, name: "", phone: "", lines: [], pays: [], total: 0, note: "", transport: "", lr: "", dueDay: "", ...x })));
const cash = (amount: number, mode: "cash" | "upi" | "credit" | "advance" | "card" = "cash") => ({ mode, amount, ref: "" });
const one = (p: P, i = 0, more = {}) => ({ variantId: p.v[i].id, qty: 1, note: "", ...more });
const customer = async (id: number) => (await s.db.select().from(t.customers).where(eq(t.customers.id, id)))[0];

beforeAll(async () => {
  s = await shop();
  set = structuredClone(standard);
  shirt = await s.product("Oxford shirt", [["38", 5], ["40", 10], ["42", 1]], 149900, 78000);
  belt = await s.product("Belt", [["34", 10]], 64900, 30000);
});

describe("shift", () => {
  test("no bill before the shift is open", async () => {
    await expect(bill({ lines: [one(shirt)], pays: [cash(149900)], total: 149900 })).rejects.toMatchObject({ ask: "shift" });
    await startShift(s.db, s.till, { opening: 100000, counterId: s.c1.id });
    await expect(startShift(s.db, s.till, { opening: 0, counterId: s.c2.id })).rejects.toThrow("open shift already");
    await expect(startShift(s.db, s.who, { opening: 0, counterId: s.c1.id })).rejects.toThrow("Cashier has a shift open");
    await expect(startShift(s.db, s.who, { opening: 0, counterId: s.c3.id })).rejects.toThrow("Choose the counter");
  });
});

describe("a bill", () => {
  test("takes the stock out, keeps the money and gets the next number", async () => {
    const r = await bill({ lines: [one(shirt, 1, { qty: 2 }), one(belt)], pays: [cash(200000, "upi"), cash(164700)], total: 364700 });
    expect(r.code).toBe("SM-0001");
    expect(await s.stock(shirt.v[1].id)).toBe(8);
    const b = (await billOf(s.db, { id: r.id }))!;
    expect(b).toMatchObject({ total: 364700, paid: 364700, due: 0, cost: 186000, counterId: s.c1.id });
    expect(b.pays.map((p) => [p.mode, p.amount, p.code])).toEqual([["upi", 200000, "SM-0001"], ["cash", 164700, "SM-0001"]]);
    expect(b.lines).toHaveLength(2);
    expect((await billList(s.db, s.a.id, { q: "1" })).rows[0]).toMatchObject({ code: "SM-0001", modes: ["cash", "upi"] });
    expect((await billList(s.db, s.a.id, { q: `http://x/b/${r.token}` })).all).toBe(1);
  });
  test("the code of a piece finds the bills it was sold with", async () => {
    const code = shirt.v[1].barcode, found = await billList(s.db, s.a.id, { q: code });
    expect(found.rows.map((b) => b.code)).toEqual(["SM-0001"]);
    expect(found.piece).toBe("Oxford shirt, Sky, 40");
    expect((await billOf(s.db, { id: found.rows[0].id }))!.lines.map((l) => l.barcode)).toContain(code);
    // Not sold yet, and not a piece at all
    expect(await billList(s.db, s.a.id, { q: shirt.v[0].barcode })).toMatchObject({ all: 0, piece: "Oxford shirt, Sky, 38" });
    expect(await billList(s.db, s.a.id, { q: "Nobody" })).toMatchObject({ all: 0, piece: "" });
    // Each branch has its own pieces
    expect(await billList(s.db, s.b.id, { q: code })).toMatchObject({ all: 0, piece: "" });
  });
  test("sent twice, saved once", async () => {
    const x = { key: "the-same-bill", lines: [one(belt)], pays: [cash(64900)], total: 64900 };
    const a = await bill(x), b = await bill(x);
    expect(b.id).toBe(a.id);
    expect(await s.stock(belt.v[0].id)).toBe(8);
  });
  test("not more than there is, also in two lines, and nothing is saved then", async () => {
    await expect(bill({ lines: [one(shirt, 2), one(shirt, 2)], pays: [cash(299800)], total: 299800 })).rejects.toThrow("Only 1 left of Oxford shirt, Sky, 42.");
    expect(await s.stock(shirt.v[2].id)).toBe(1);
    const free = structuredClone(set); free.rules.sellZero = true;
    await bill({ lines: [one(shirt, 2, { qty: 2 })], pays: [cash(299800)], total: 299800 }, by(), free);
    expect(await s.stock(shirt.v[2].id)).toBe(-1);
    await s.db.update(t.variants).set({ stock: 1 }).where(eq(t.variants.id, shirt.v[2].id));
  });
  test("the payment has to fit, and the total on the screen too", async () => {
    await expect(bill({ lines: [one(belt)], pays: [cash(60000)], total: 64900 })).rejects.toThrow("₹649.00 is to pay, but ₹600.00 is entered.");
    await expect(bill({ lines: [one(belt)], pays: [cash(60000)], total: 60000 })).rejects.toMatchObject({ ask: "fresh" });
  });
  test("a product of another branch cannot be sold here", async () => {
    const other = await s.product("Shirt there", [["M", 5]], 100000, 50000, s.there);
    await expect(bill({ lines: [one(other)], pays: [cash(100000)], total: 100000 })).rejects.toThrow("not there any more");
  });
  test("an item before its stock is in needs the bill of the supplier", async () => {
    const temp = { name: "Printed shirt", size: "40", supplier: "Sample Garments", invoice: "SG/2218", cost: 56000, price: 109900 };
    const r = await bill({ lines: [{ variantId: null, qty: 1, note: "", temp }], pays: [cash(109900)], total: 109900 });
    expect((await billOf(s.db, { id: r.id }))!.lines[0]).toMatchObject({ supplierBill: "Sample Garments, SG/2218", cost: 56000, size: "40" });
    expect(saleShape.safeParse({ key: "12345678", customerId: null, name: "", phone: "", lines: [{ variantId: null, qty: 1, note: "", temp: { ...temp, invoice: "" } }], pays: [], total: 0, note: "", transport: "", lr: "", dueDay: "" }).success).toBe(false);
  });
});

describe("what needs a manager", () => {
  test("a large discount, a changed price, below cost", async () => {
    const x = { lines: [one(belt)], pays: [cash(58000)], billOff: { kind: "final" as const, value: 58000 }, total: 58000 };
    await expect(bill(x)).rejects.toMatchObject({ ask: "pin", message: "A discount above 10% needs the PIN of a manager." });
    const r = await bill(x, boss());
    expect((await billOf(s.db, { id: r.id }))!.boss).toBe("Owner");
    await expect(bill({ lines: [one(belt, 0, { price: 60000 })], pays: [cash(60000)], total: 60000 })).rejects.toThrow("A changed price");
    await expect(bill({ lines: [one(belt, 0, { off: { kind: "percent", value: 6000 } })], pays: [cash(25960)], total: 26000 })).rejects.toThrow("Selling below cost");
    // 10 percent is still free
    await bill({ lines: [one(belt, 0, { off: { kind: "percent", value: 1000 } })], pays: [cash(58400)], total: 58400 });
  });
});

describe("customers", () => {
  let arun: Awaited<ReturnType<typeof saveCustomer>>;
  test("a new number makes a customer, who gets points", async () => {
    await expect(bill({ phone: "90000 00001", lines: [one(shirt)], pays: [cash(149900)], total: 149900 })).rejects.toMatchObject({ ask: "customer" });
    const r = await bill({ name: "Arun", phone: "90000 00001", lines: [one(shirt)], pays: [cash(149900)], total: 149900 });
    expect(r.points).toBe(14);
    [arun] = await s.db.select().from(t.customers);
    expect(arun).toMatchObject({ name: "Arun", phone: "9000000001", points: 14 });
  });
  test("points are used, but not more than there are", async () => {
    await expect(bill({ customerId: arun.id, points: 15, lines: [one(belt)], pays: [cash(63400)], total: 63400 })).rejects.toThrow("Arun has 14 points.");
    const r = await bill({ customerId: arun.id, points: 14, lines: [one(belt)], pays: [cash(63500)], total: 63500 });
    expect(r.points).toBe(6);
  });
  test("credit only up to the limit, which only a manager sets", async () => {
    const x = { customerId: arun.id, lines: [one(shirt)], pays: [cash(49900), cash(100000, "credit")], total: 149900 };
    await expect(bill({ ...x, customerId: null })).rejects.toThrow("Credit needs a customer");
    await expect(bill(x)).rejects.toThrow("no credit limit yet");
    await expect(saveCustomer(s.db, s.till, { id: arun.id, kind: "retail", name: "Arun", phone: arun.phone, limit: 150000 })).rejects.toThrow("Only a manager");
    await saveCustomer(s.db, s.who, { id: arun.id, kind: "retail", name: "Arun", phone: arun.phone, limit: 150000 });
    const r = await bill(x);
    expect((await billOf(s.db, { id: r.id }))).toMatchObject({ paid: 49900, due: 100000 });
    await expect(bill(x)).rejects.toThrow("Arun may owe ₹1,500. ₹1,000 is open already.");
  });
  test("an advance is used up to what is held", async () => {
    await s.db.update(t.customers).set({ advance: 50000 }).where(eq(t.customers.id, arun.id));
    await expect(bill({ customerId: arun.id, lines: [one(belt)], pays: [cash(64900, "advance")], total: 64900 })).rejects.toThrow("The advance of Arun is ₹500.");
    await bill({ customerId: arun.id, lines: [one(belt)], pays: [cash(50000, "advance"), cash(14900)], total: 64900 });
    expect((await customer(arun.id)).advance).toBe(0);
  });

  test("what comes back reduces an open amount first, then it is paid back or kept", async () => {
    const list = await billList(s.db, s.a.id, { customerId: arun.id, only: "due" });
    const old = (await billOf(s.db, { id: list.rows[0].id }))!, before = await s.stock(shirt.v[0].id);
    const x = (qty: number, how: "refund" | "advance" = "refund") => returnShape.parse({ billId: old.id, lines: [{ lineId: old.lines[0].id, qty, good: true, reason: "Size does not fit" }], rest: { how, mode: "cash", ref: "" } });
    await expect(returnOnly(s.db, by(), set, x(2))).rejects.toThrow("Only 1 of Oxford shirt is left");
    const r = await s.db.transaction((tx) => returnOnly(tx, by(), set, x(1, "advance")));
    expect(r).toMatchObject({ code: "SM-R-0001", total: 149900, left: 49900 });
    expect(await billOf(s.db, { id: old.id })).toMatchObject({ due: 0, credited: 100000, total: 149900 });
    expect((await customer(arun.id)).advance).toBe(49900);
    expect(await s.stock(shirt.v[0].id)).toBe(before + 1);
    await expect(returnOnly(s.db, by(), set, x(1))).rejects.toThrow("came back already");
  });
});

describe("exchange", () => {
  test("the customer pays the difference", async () => {
    const a = await bill({ lines: [one(belt, 0, { qty: 2 })], pays: [cash(129800)], total: 129800 }), old = (await billOf(s.db, { id: a.id }))!;
    const back = { billId: a.id, lines: [{ lineId: old.lines[0].id, qty: 1, good: false, reason: "Stitching problem" }] };
    await expect(bill({ back, lines: [one(shirt)], pays: [cash(149900)], total: 149900 })).rejects.toThrow("₹850.00 is to pay");
    const before = await s.stock(belt.v[0].id);
    const r = await bill({ back, lines: [one(shirt)], pays: [cash(85000)], total: 149900 });
    const b = (await billOf(s.db, { id: r.id }))!;
    expect(b).toMatchObject({ total: 149900, paid: 149900, due: 0 });
    expect(b.pays.map((p) => [p.mode, p.amount])).toEqual([["cash", 85000], ["return", 64900]]);
    expect(paperOf(b).back).toMatchObject({ total: 64900, bill: old.code });
    // The damaged belt is not back on the shelf, but in the list of damaged goods
    expect(await s.stock(belt.v[0].id)).toBe(before);
    expect(await s.db.select().from(t.damages)).toMatchObject([{ qty: 1, reason: "Stitching problem", status: "kept" }]);
  });
  test("when more comes back than goes out, the rest is paid back", async () => {
    const a = await bill({ lines: [one(shirt)], pays: [cash(149900)], total: 149900 }), old = (await billOf(s.db, { id: a.id }))!;
    const back = { billId: a.id, lines: [{ lineId: old.lines[0].id, qty: 1, good: true, reason: "Did not like it" }] };
    const r = await bill({ back, rest: { how: "refund", mode: "cash", ref: "" }, lines: [one(belt)], pays: [], total: 64900 });
    expect(r).toMatchObject({ toPay: 0, giveBack: 85000 });
    await expect(bill({ back, rest: { how: "advance", mode: "cash", ref: "" }, lines: [one(belt)], pays: [], total: 64900 })).rejects.toThrow("came back already");
  });
  test("after the days for exchange a manager has to agree", async () => {
    const a = await bill({ lines: [one(belt)], pays: [cash(64900)], total: 64900 }), old = (await billOf(s.db, { id: a.id }))!;
    await s.db.update(t.bills).set({ day: addDays(today(), -9) }).where(eq(t.bills.id, a.id));
    const x = returnShape.parse({ billId: a.id, lines: [{ lineId: old.lines[0].id, qty: 1, good: true, reason: "Other" }], rest: { how: "refund", mode: "upi", ref: "" } });
    await expect(returnOnly(s.db, by(), set, x)).rejects.toMatchObject({ ask: "pin", message: expect.stringContaining("9 days old") });
    expect((await s.db.transaction((tx) => returnOnly(tx, boss(), set, x))).left).toBe(64900);
  });
});

describe("offers and late bills", () => {
  test("an offer that runs today comes off by itself", async () => {
    await s.db.insert(t.offers).values([{ branchId: s.a.id, name: "Belt 20%", type: "product", rule: { value: 2000, productIds: [belt.id] }, from: today(), to: today() }, { branchId: s.a.id, name: "Old", type: "percent", rule: { value: 9000 }, from: "2026-01-01", to: "2026-01-02" }]);
    const r = await bill({ lines: [one(belt), one(shirt)], pays: [cash(201800)], total: 201800 });
    const b = (await billOf(s.db, { id: r.id }))!;
    expect(b.offers).toMatchObject([{ name: "Belt 20%", amount: 12980 }]);
    expect(b.lines.map((l) => l.share)).toEqual([12980, 0]);
  });
  test("a late bill stands on its own day, and its cash is not in the drawer of today", async () => {
    const x = { late: { day: addDays(today(), -1), time: "21:35", reason: "Power cut" }, lines: [one(shirt)], pays: [cash(149900)], total: 149900 };
    await expect(bill(x)).rejects.toThrow("Only a manager");
    const r = await bill(x, s.who);
    expect(await billOf(s.db, { id: r.id })).toMatchObject({ day: addDays(today(), -1), late: true, shiftId: null, note: "Power cut" });
  });
});

describe("the drawer", () => {
  test("adds up, and a difference needs a reason", async () => {
    const [shift] = await shiftList(s.db, s.a.id, { userId: s.till.id });
    await moveCash(s.db, s.till, { dir: "in", amount: 50000, reason: "Change" });
    await moveCash(s.db, s.till, { dir: "out", amount: 35000, reason: "Tea" });
    await expect(moveCash(s.db, s.till, { dir: "out", amount: 99999999, reason: "Tea" })).rejects.toThrow("should be in the drawer");
    const c = (await shiftSums(s.db, [shift.id])).get(shift.id)!;
    const pays = await s.db.select().from(t.payments).where(eq(t.payments.shiftId, shift.id));
    const sum = (dir: string) => pays.filter((p) => p.mode === "cash" && p.dir === dir).reduce((a, p) => a + p.amount, 0);
    expect(c.expected).toBe(100000 + sum("in") - sum("out") + 50000 - 35000);
    expect(c.refunds).toBe(85000);
    await expect(endShift(s.db, s.till, { id: shift.id, counted: c.expected - 5000, notes: {}, reason: "" })).rejects.toThrow("₹50 is missing");
    const r = await endShift(s.db, s.till, { id: shift.id, counted: c.expected - 5000, notes: { 500: 1 }, reason: "Change given twice" });
    expect(r.diff).toBe(-5000);
    await expect(bill({ lines: [one(belt)], pays: [cash(51900)], total: 51900 })).rejects.toMatchObject({ ask: "shift" });
  });
  test("nothing is added to a closed day", async () => {
    await s.db.insert(t.dayCloses).values({ branchId: s.a.id, day: today(), userId: s.who.id });
    await expect(startShift(s.db, s.till, { opening: 0, counterId: s.c1.id })).rejects.toThrow("Today is closed already.");
    await expect(bill({ lines: [one(belt)], pays: [cash(51900)], total: 51900 })).rejects.toThrow("Today is closed already.");
  });
});
