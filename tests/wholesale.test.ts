import { beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { read } from "@/lib/fields";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { startShift } from "@/server/cash";
import { buyerOf, saveCustomer, takePayment } from "@/server/customers";
import { billOf, paperOf, returnOnly, returnShape, saleShape, sell, type SaleSent } from "@/server/selling";
import { buyerPast, buyersSold, creditNotes, dropQuote, itemsSold, quoteList, quotePaper, quoteShape, saveQuote, startAgain, startQuote, stillToCome } from "@/server/wholesale";
import { byArticle } from "@/ui/paper";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, set: Settings, buyer: { id: number }, n = 0;
let shirt: Awaited<ReturnType<typeof s.product>>;
const day = today();
const invoice = (x: Partial<SaleSent>, who = s.who) => s.db.transaction((tx) => sell(tx, who, set, saleShape.parse({ key: `trade-key-${++n}`, kind: "wholesale", customerId: buyer.id, name: "", phone: "", lines: [], pays: [], total: 0, note: "", transport: "", lr: "", dueDay: "", ...x })));
const line = (i: number, qty: number, more = {}) => ({ variantId: shirt.v[i].id, qty, note: "", ...more });

beforeAll(async () => {
  s = await shop();
  set = structuredClone(standard);
  shirt = await s.product("Oxford shirt", [["38", 40], ["40", 40], ["42", 40]], 149900, 78000);
  for (const [i, price] of [105000, 105000, 110000].entries()) await s.db.update(t.variants).set({ wholesale: price, wholesaleMin: 6 }).where(eq(t.variants.id, shirt.v[i].id));
  buyer = await saveCustomer(s.db, s.who, { kind: "wholesale", name: "Star garments", phone: "9000000001", limit: 5000000, address: "1 Sample street", shipping: "Godown 2" });
});

describe("an invoice", () => {
  test("uses the wholesale price of each size, takes no offers and has its own number", async () => {
    await s.db.insert(t.offers).values({ branchId: s.a.id, name: "Half price", type: "percent", rule: { value: 5000 }, from: day, to: day });
    const r = await invoice({ lines: [line(0, 4), line(1, 8), line(2, 4)], pays: [{ mode: "bank", amount: 1000000, ref: "UTR1" }, { mode: "credit", amount: 700000, ref: "" }], total: 1700000, dueDay: addDays(day, 30), transport: "Sample Transport", lr: "77" });
    expect(r).toMatchObject({ code: "SM-W-0001", total: 1700000, due: 700000 });
    expect(await s.stock(shirt.v[1].id)).toBe(32);
    const paper = paperOf((await billOf(s.db, { id: r.id }))!);
    expect(paper).toMatchObject({ kind: "wholesale", transport: "Sample Transport", lr: "77", customer: { shipping: "Godown 2" }, due: 700000 });
    // Two sizes have the same price and stand in one row, the third has another one
    expect(byArticle(paper.lines).map((l) => [l.size, l.qty, l.total])).toEqual([["38\u00a0×\u00a04, 40\u00a0×\u00a08", 12, 1260000], ["42\u00a0×\u00a04", 4, 440000]]);
  });
  test("needs a buyer, and stays inside the credit limit", async () => {
    await expect(invoice({ customerId: null, lines: [line(0, 1)], pays: [{ mode: "credit", amount: 105000, ref: "" }], total: 105000 })).rejects.toMatchObject({ ask: "customer" });
    await expect(invoice({ lines: [line(0, 1, { price: 5000000 })], pays: [{ mode: "credit", amount: 5000000, ref: "" }], total: 5000000 })).rejects.toThrow("Star garments may owe ₹50,000");
    expect(await s.stock(shirt.v[0].id)).toBe(36);
  });
  test("remembers what the buyer has paid for an article", async () => {
    await invoice({ lines: [line(0, 6, { price: 100000 })], pays: [{ mode: "credit", amount: 600000, ref: "" }], total: 600000, dueDay: addDays(day, -3) });
    const past = await buyerPast(s.db, s.a.id, buyer.id);
    expect(past.prices[shirt.id].rate).toBe(100000);
    expect(past.last?.code).toBe("SM-W-0002");
    const again = (await startAgain(s.db, s.a.id, past.last!.id))!;
    // The same pieces, at the price of today
    expect(again.lines).toEqual([{ variantId: shirt.v[0].id, qty: 6, price: null, off: 0 }]);
    expect(again.items.map((i) => i.size)).toEqual(["38", "40", "42"]);
    expect(again.buyer?.name).toBe("Star garments");
    expect(await startAgain(s.db, s.b.id, past.last!.id)).toBeNull();
  });
});

describe("a quotation", () => {
  const ask = (x: Record<string, unknown> = {}) => s.db.transaction((tx) => saveQuote(tx, s.who, set, read(quoteShape, { customerId: buyer.id, until: addDays(day, 14), note: "", lines: [{ variantId: shirt.v[0].id, qty: 10, price: 99000, off: null }, { variantId: shirt.v[2].id, qty: 2, price: null, off: { kind: "percent", value: 1000 } }], ...x })));
  test("keeps the prices, and leaves the stock alone", async () => {
    const before = await s.stock(shirt.v[0].id), q = await ask({ charges: 25000 });
    expect(q).toMatchObject({ code: "SM-Q-0001", pieces: 12, total: 990000 + 198000 + 25000 });
    expect(await s.stock(shirt.v[0].id)).toBe(before);
    const paper = (await quotePaper(s.db, s.a.id, q.id))!;
    expect(paper).toMatchObject({ title: "Quotation", code: "SM-Q-0001", until: addDays(day, 14), charges: 25000, total: q.total, due: 0 });
    // The price of the shop changes, the offered one stays
    await s.db.update(t.variants).set({ wholesale: 120000 }).where(eq(t.variants.id, shirt.v[2].id));
    const start = (await startQuote(s.db, s.a.id, q.id))!;
    expect(start.lines).toEqual([{ variantId: shirt.v[0].id, qty: 10, price: 99000, off: 0 }, { variantId: shirt.v[2].id, qty: 2, price: 110000, off: 22000 }]);
    // Changing it keeps the number
    expect(await ask({ id: q.id, lines: [{ variantId: shirt.v[0].id, qty: 5, price: 99000, off: null }] })).toMatchObject({ id: q.id, code: "SM-Q-0001", total: 495000 });
  });
  test("becomes an invoice once, and cannot be deleted then", async () => {
    const q = (await quoteList(s.db, s.a.id)).rows[0];
    expect(q.state).toBe("open");
    const r = await invoice({ quoteId: q.id, lines: [line(0, 5, { price: 99000 })], pays: [{ mode: "upi", amount: 495000, ref: "" }], total: 495000 });
    const now = await quoteList(s.db, s.a.id);
    expect(now.rows[0]).toMatchObject({ state: "sold", bill: r.code });
    expect(now.open.n).toBe(0);
    expect(await startQuote(s.db, s.a.id, q.id)).toBeNull();
    await expect(s.db.transaction((tx) => dropQuote(tx, s.who, q.id))).rejects.toThrow("has become an invoice");
    const second = await ask({ id: q.id });
    expect(second.code).toBe("SM-Q-0002");
    await s.db.update(t.quotes).set({ until: addDays(day, -1) }).where(eq(t.quotes.id, second.id));
    expect((await quoteList(s.db, s.a.id, { q: "0002" })).rows[0].state).toBe("over");
    await s.db.transaction((tx) => dropQuote(tx, s.who, second.id));
    expect((await quoteList(s.db, s.a.id)).all).toBe(1);
  });
  test("needs goods, a buyer and a day", async () => {
    await expect(ask({ lines: [] })).rejects.toThrow("Add an item first");
    await expect(ask({ customerId: 0 })).rejects.toThrow("Choose the buyer");
    await expect(ask({ until: addDays(day, -1) })).rejects.toThrow("good for some days");
  });
});

describe("money and reports", () => {
  test("a payment goes to the chosen invoice first, then to the oldest", async () => {
    const [first, second] = await s.db.select().from(t.bills).where(eq(t.bills.customerId, buyer.id)).orderBy(t.bills.id);
    expect(await stillToCome(s.db, s.a.id)).toEqual({ sum: 1300000, n: 2, late: 1, lateSum: 600000 });
    await startShift(s.db, s.who, { opening: 0, counterId: s.c1.id });
    await s.db.transaction((tx) => takePayment(tx, s.who, true, { customerId: buyer.id, amount: 650000, mode: "bank", billId: second.id }));
    const due = async (id: number) => (await s.db.select().from(t.bills).where(eq(t.bills.id, id)))[0].due;
    expect([await due(first.id), await due(second.id)]).toEqual([650000, 0]);
    expect((await buyerOf(s.db, s.a.id, buyer.id))?.due).toBe(650000);
  });
  test("goods that come back make a credit note and lower the numbers", async () => {
    const [first] = await s.db.select().from(t.bills).where(eq(t.bills.customerId, buyer.id)).orderBy(t.bills.id), bill = (await billOf(s.db, { id: first.id }))!;
    await s.db.transaction((tx) => returnOnly(tx, s.who, set, returnShape.parse({ billId: bill.id, lines: [{ lineId: bill.lines[0].id, qty: 2, good: true, reason: "Wrong size sent" }, { lineId: bill.lines[1].id, qty: 1, good: false, reason: "Torn seam" }], rest: { how: "refund", mode: "cash", ref: "" } })));
    const notes = await creditNotes(s.db, s.a.id);
    expect(notes).toMatchObject({ all: 1, sum: 315000, rows: [{ bill: "SM-W-0001", buyer: "Star garments", good: 2, damaged: 1, reasons: "Wrong size sent, Torn seam", names: "Oxford shirt" }] });
    expect(await buyersSold(s.db, s.a.id, day, day)).toMatchObject([{ name: "Star garments", bills: 3, sum: 1700000 + 600000 + 495000 - 315000, due: 335000 }]);
    const [item] = await itemsSold(s.db, s.a.id, day, day);
    expect(item).toMatchObject({ sold: 16 + 6 + 5 - 3, sum: 1700000 + 600000 + 495000 - 315000, cost: 24 * 78000 });
  });
});
