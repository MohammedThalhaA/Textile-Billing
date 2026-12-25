import { beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { saveCustomer } from "@/server/customers";
import { addUp, backReasons, barsOf, byBranch, byCashier, byCategory, byCounter, byHour, bySeller, bySize, climb, commissionOf, dayRows, everyDay, hourName, howPaid, pulse, topCustomers, wholesaleSums, type Day } from "@/server/reports";
import { returnOnly, returnShape, saleShape, sell, type SaleSent } from "@/server/selling";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, set: Settings, n = 0;
let shirt: Awaited<ReturnType<typeof s.product>>, belt: Awaited<ReturnType<typeof s.product>>, arun: { id: number }, trader: { id: number };
const day = today(), far = "2099-12-31";
const bill = (x: Partial<SaleSent>, who = s.who) => s.db.transaction((tx) => sell(tx, who, set, saleShape.parse({ key: `report-key-${++n}`, kind: "retail", customerId: null, name: "", phone: "", lines: [], pays: [], total: 0, note: "", ...x })));
const line = (p: typeof shirt, i: number, qty: number, more = {}) => ({ variantId: p.v[i].id, qty, note: "", ...more });
let first: { id: number };

beforeAll(async () => {
  s = await shop();
  set = structuredClone(standard);
  set.rules.needShift = false;
  shirt = await s.product("Oxford shirt", [["38", 40], ["40", 40]], 100000, 60000);
  belt = await s.product("Leather belt", [["34", 40]], 50000, 20000);
  const [cat] = await s.db.insert(t.categories).values({ branchId: s.a.id, name: "Belts" }).returning();
  await s.db.update(t.products).set({ categoryId: cat.id }).where(eq(t.products.id, belt.id));
  arun = await saveCustomer(s.db, s.who, { kind: "retail", name: "Arun", phone: "9000000001" });
  trader = await saveCustomer(s.db, s.who, { kind: "wholesale", name: "Star garments", phone: "9000000002", limit: 5000000 });
  first = await bill({ customerId: arun.id, seller: "Ravi", lines: [line(shirt, 0, 2), line(shirt, 1, 1), line(belt, 0, 1)], pays: [{ mode: "cash", amount: 150000, ref: "" }, { mode: "upi", amount: 200000, ref: "" }], total: 350000 });
  await bill({ seller: "Ravi", lines: [line(shirt, 0, 1)], pays: [{ mode: "card", amount: 100000, ref: "" }], total: 100000 }, s.till);
  await bill({ seller: "Kumar", lines: [line(belt, 0, 2)], pays: [{ mode: "upi", amount: 100000, ref: "" }], total: 100000 });
  await bill({ kind: "wholesale", customerId: trader.id, lines: [line(shirt, 1, 5)], pays: [{ mode: "bank", amount: 200000, ref: "" }, { mode: "credit", amount: 300000, ref: "" }], total: 500000 });
  // One shirt of the first bill comes back
  const l = await s.db.query.billLines.findFirst({ where: (x, { eq }) => eq(x.billId, first.id), orderBy: (x, { asc }) => asc(x.id) });
  await s.db.transaction((tx) => returnOnly(tx, s.who, set, returnShape.parse({ billId: first.id, lines: [{ lineId: l!.id, qty: 1, good: true, reason: "Size does not fit" }], rest: { how: "refund", mode: "upi", ref: "" } })));
});

describe("the day in numbers", () => {
  test("net sales are the bills less what came back, and so is the profit", async () => {
    const all = addUp(await dayRows(s.db, s.a.id, day, day));
    expect(all).toMatchObject({ bills: 4, gross: 1050000, backs: 1, returns: 100000, net: 950000, pieces: 12, backPieces: 1 });
    // Cost: 9 shirts at 600 and 3 belts at 200, one shirt has come back
    expect(all.profit).toBe(950000 - (540000 + 60000 - 60000));
    expect(addUp(await dayRows(s.db, s.a.id, day, day, { kind: "retail" })).net).toBe(450000);
    expect(addUp(await dayRows(s.db, s.b.id, day, day)).net).toBe(0);
  });
  test("how they paid adds up to the bills", async () => {
    const ways = await howPaid(s.db, s.a.id, day, day);
    expect(Object.fromEntries(ways.map((w) => [w.mode, w.amount]))).toEqual({ cash: 150000, upi: 300000, card: 100000, bank: 200000, credit: 300000 });
    expect(ways.reduce((x, w) => x + w.amount, 0)).toBe(1050000);
  });
  test("reasons of the returns", async () => {
    expect((await backReasons(s.db, s.a.id, day, day)).why).toEqual([{ name: "Size does not fit", n: 1, total: 100000 }]);
  });
});

describe("the line of a day", () => {
  const hours = [{ hour: 10, sum: 500 }, { hour: 11, sum: 0 }, { hour: 12, sum: 1500 }];
  test("a whole day climbs from its first hour to its last one", () => {
    expect(climb(hours, 10, 14)).toEqual([[0, 0], [0.25, 500], [0.5, 500], [0.75, 2000], [1, 2000]]);
    expect(climb([], 10, 12)).toEqual([[0, 0], [0.5, 0], [1, 0]]);
  });
  test("today ends now, at what is sold until now", () => {
    expect(climb(hours, 10, 14, { at: 12.5, sum: 1700 })).toEqual([[0, 0], [0.25, 500], [0.5, 500], [0.625, 1700]]);
    expect(climb(hours, 10, 14, { at: 11, sum: 500 })).toEqual([[0, 0], [0.25, 500]]);
    expect(climb([], 10, 14, { at: 10, sum: 0 })).toEqual([[0, 0], [0, 0]]);
  });
});

describe("who and what", () => {
  test("categories and sizes leave out what came back", async () => {
    const cats = await byCategory(s.db, s.a.id, day, day);
    expect(cats.map((c) => [c.name, c.pieces, c.sum])).toEqual([["Shirts", 8, 800000], ["Belts", 3, 150000]]);
    expect(await bySize(s.db, s.a.id, day, day, cats[0].id)).toEqual([{ size: "40", pieces: 6, sum: 600000 }, { size: "38", pieces: 2, sum: 200000 }]);
  });
  test("salespeople: what they sold less what came back of it, and their commission", async () => {
    expect(await bySeller(s.db, s.a.id, day, day)).toEqual([{ name: "Ravi", bills: 2, gross: 450000, returns: 100000, net: 350000 }, { name: "Kumar", bills: 1, gross: 100000, returns: 0, net: 100000 }]);
    // 2 % of ₹3,500 is ₹70, 1.5 % of ₹1,000 is ₹15, and nobody pays back for a day full of returns
    expect([commissionOf(350000, 200), commissionOf(100000, 150), commissionOf(-50000, 200)]).toEqual([7000, 1500, 0]);
  });
  test("cashiers, counters and customers", async () => {
    expect((await byCashier(s.db, s.a.id, day, day)).map((x) => [x.name, x.bills, x.net])).toEqual([["Owner", 3, 850000], ["Cashier", 1, 100000]]);
    expect(await byCounter(s.db, s.a.id, day, day)).toEqual([{ id: s.c1.id, name: "Counter 1", bills: 4, gross: 1050000, pieces: 12 }]);
    expect((await topCustomers(s.db, s.a.id, day, day)).map((c) => [c.name, c.bills, c.sum])).toEqual([["Star garments", 1, 500000], ["Arun", 1, 250000]]);
    expect(await wholesaleSums(s.db, s.a.id, day, day)).toEqual({ n: 1, sales: 500000, due: 300000, paid: 200000 });
  });
  test("every branch stands in its own row", async () => {
    expect((await byBranch(s.db, day, day)).map((x) => [x.name, x.net])).toEqual([["Main", 950000], ["Market", 0]]);
  });
  test("the hours of a shop day are all there, with the empty ones", async () => {
    const hours = await byHour(s.db, s.a.id, day, day);
    expect(hours.reduce((x, h) => x + h.bills, 0)).toBe(4);
    expect(hours.length).toBeGreaterThanOrEqual(12);
    expect(hours.map((h) => h.hour)).toEqual(Array.from({ length: hours.length }, (_, i) => hours[0].hour + i));
    expect(await byHour(s.db, s.b.id, day, day)).toEqual([]);
    expect([hourName(0), hourName(11), hourName(12), hourName(21)]).toEqual(["12 am", "11 am", "12 pm", "9 pm"]);
  });
});

describe("the bars of a chart", () => {
  const one = (d: string, net: number) => ({ day: d, bills: 1, gross: net, off: 0, cost: 0, pieces: 1, backs: 0, returns: 0, backCost: 0, backPieces: 0, net, profit: net }) as Day;
  test("days without a bill are there with nothing", () => {
    expect(everyDay([one("2025-03-02", 500)], "2025-03-01", "2025-03-04").map((d) => d.net).sort()).toEqual([0, 0, 0, 500]);
    expect(barsOf([one("2025-03-02", 500)], "2025-03-01", "2025-03-04", "days").map((b) => [b.name, b.value])).toEqual([["1", 0], ["2", 500], ["3", 0], ["4", 0]]);
  });
  test("weeks begin on the right day and months hold all of their days", () => {
    const days = [one("2025-03-31", 100), one("2025-04-01", 200), one("2025-04-30", 300)];
    expect(barsOf(days, "2025-03-01", "2025-04-30", "months").map((b) => [b.name, b.value, b.tip])).toEqual([["Mar", 100, "March 2025"], ["Apr", 500, "April 2025"]]);
    const weeks = barsOf(days, "2025-03-31", "2025-04-13", "weeks");
    expect(weeks.map((b) => b.value)).toEqual([300, 0]);
    expect(weeks[0].tip).toBe("Week from 31 Mar 2025");
  });
  test("the bar of today says so", () => {
    const bars = barsOf([one(day, 700)], addDays(day, -2), day, "days");
    expect(bars.map((b) => b.now)).toEqual([false, false, true]);
    expect(bars[2]).toMatchObject({ name: "Today", value: 700 });
    expect(day < far).toBe(true);
  });
});

describe("an open dashboard", () => {
  test("hears of each bill, and stays quiet while nothing happens", async () => {
    const before = await pulse(s.db, s.a.id);
    expect(await pulse(s.db, s.a.id)).toBe(before);
    await bill({ lines: [line(belt, 0, 1)], pays: [{ mode: "cash", amount: 50000, ref: "" }], total: 50000 });
    const after = await pulse(s.db, s.a.id);
    expect(after).not.toBe(before);
    expect(await pulse(s.db, s.a.id)).toBe(after);
  });
});
