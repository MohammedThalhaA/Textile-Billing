import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { t } from "@/db";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { createPurchase, saveSupplier } from "@/server/buying";
import { startShift } from "@/server/cash";
import { bestSellers, markOrdered, orderCount, stockReport, toOrder } from "@/server/moving";
import { saleShape, sell } from "@/server/selling";
import { shop } from "./shop";

type Shop = Awaited<ReturnType<typeof shop>>;
type P = Awaited<ReturnType<Shop["product"]>>;
let s: Shop, n = 0;
const bill = (id: number, qty: number, price: number) =>
  sell(s.db, s.who, standard as unknown as Settings, saleShape.parse({ key: `test-key-${++n}-x`, customerId: null, name: "", phone: "", lines: [{ variantId: id, qty, note: "" }], pays: [{ mode: "cash", amount: qty * price, ref: "" }], total: qty * price, note: "", transport: "", lr: "", dueDay: "" }));

describe("what sells and what to order", () => {
  let shirt: P, belt: P, old: P;
  beforeAll(async () => {
    s = await shop();
    shirt = await s.product("Oxford shirt", [["38", 10], ["40", 9], ["42", 2]], 149900, 78000);
    belt = await s.product("Belt", [["34", 30]], 64900, 30000);
    old = await s.product("Party shirt", [["40", 6]], 99900, 50000);
    await s.db.update(t.variants).set({ reorder: 3 }).where(eq(t.variants.id, shirt.v[2].id));
    await s.db.update(t.products).set({ at: new Date(Date.now() - 120 * 864e5) }).where(eq(t.products.id, old.id));
    await startShift(s.db, s.who, { opening: 0, counterId: s.c1.id });
    await bill(shirt.v[1].id, 8, 149900);
    await bill(belt.v[0].id, 3, 64900);
  });
  test("the list has what is low and what will be out within a week", async () => {
    const list = await toOrder(s.db, s.a.id), low = list.filter((x) => x.low);
    // 8 of size 40 are gone in 30 days, 1 is left: out in 3 days. 42 is below its number.
    expect(low.map((x) => [x.name, x.size, x.stock, x.sold, x.days, x.order])).toEqual([["Oxford shirt", "40", 1, 8, 3, 9], ["Oxford shirt", "42", 2, 0, null, 1]]);
    expect(await orderCount(s.db, s.a.id)).toBe(2);
    expect(list.find((x) => x.name === "Belt")).toMatchObject({ low: false, days: 270 });
  });
  test("what was ordered is not asked for twice, until it comes", async () => {
    await markOrdered(s.db, s.who, [{ id: shirt.v[1].id, qty: 9 }], "Garments");
    expect((await toOrder(s.db, s.a.id)).find((x) => x.size === "40")).toMatchObject({ ordered: 9, orderedOn: today(), order: 0 });
    await expect(markOrdered(s.db, s.there, [{ id: shirt.v[1].id, qty: 7 }], "")).rejects.toThrow("does not belong");
    const sup = await saveSupplier(s.db, s.who, { id: null, name: "Garments", phone: "", email: "", address: "", limit: 0, note: "", active: true });
    await createPurchase(s.db, s.who, { supplierId: sup.id, invoice: "G/1", invoiceDay: today(), day: today(), lines: [{ variantId: shirt.v[1].id, billed: 5, received: 5, rate: 78000, off: 0, price: 0 }], off: 0, other: 0, note: "", paid: 0, mode: "bank", ref: "", drawer: false });
    expect((await toOrder(s.db, s.a.id)).find((x) => x.size === "40")).toMatchObject({ stock: 6, ordered: 4, low: false });
  });
  test("fast, slow and what does not sell at all", async () => {
    const list = await stockReport(s.db, s.a.id, addDays(today(), -29));
    expect(list.map((x) => [x.name, x.pace, x.sold, x.bills, x.stock])).toEqual([["Oxford shirt", "fast", 8, 1, 18], ["Belt", "slow", 3, 1, 27], ["Party shirt", "none", 0, 0, 6]]);
    expect(list[0].sum).toBe(8 * 149900);
    expect(list[2]).toMatchObject({ value: 300000, last: null });
    expect((await bestSellers(s.db, s.a.id, today(), today())).map((x) => [x.name, x.sold])).toEqual([["Oxford shirt", 8], ["Belt", 3]]);
  });
});
