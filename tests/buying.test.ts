import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { t } from "@/db";
import { addDays, today } from "@/lib/format";
import { cancelPurchase, createPurchase, purchaseOf, saveSupplier, supplierCredit, supplierLedger, supplierList, type PurchaseIn } from "@/server/buying";
import { dropPayment, paySupplier } from "@/server/money";
import { moveStock } from "@/server/shared";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, sup: { id: number };
const person = { id: null, name: "Garments", phone: "9876543210", email: "", address: "", limit: 0, note: "", active: true };
const base = (x: Partial<PurchaseIn>): PurchaseIn => ({ supplierId: sup.id, invoice: "SG/1", invoiceDay: today(), day: today(), lines: [], off: 0, other: 0, note: "", paid: 0, mode: "bank", ref: "", drawer: false, ...x });
beforeEach(async () => { s = await shop(); sup = await saveSupplier(s.db, s.who, person); });

describe("purchases", () => {
  it("adds stock, sets the new cost and writes down what is owed", async () => {
    const p = await s.product("Oxford", [["38", 2], ["40", 0]]);
    const bought = await createPurchase(s.db, s.who, base({ lines: [{ variantId: p.v[0].id, billed: 10, received: 9, rate: 78000, off: 39000, price: 149900 }, { variantId: p.v[1].id, billed: 5, received: 5, rate: 78000, off: 0, price: 0 }], other: 50000, paid: 100000 }));
    // 10 × 780 − 390 + 5 × 780 + 500
    expect(bought.total).toBe(741000 + 390000 + 50000);
    const [a, b] = await s.db.select().from(t.variants).where(eq(t.variants.productId, p.id)).orderBy(t.variants.id);
    expect([a.stock, a.cost, a.price, a.mrp]).toEqual([11, 74100, 149900, 149900]);
    expect([b.stock, b.cost, b.price]).toEqual([5, 78000, 100000]);
    const full = (await purchaseOf(s.db, s.a.id, bought.id))!;
    expect([full.paid, full.due, full.pays.length]).toEqual([100000, 1081000, 1]);
    expect(full.why).toContain("payment SM-PV-0001 stands against it");
    expect((await supplierList(s.db, s.a.id))[0].due).toBe(1081000);
  });
  it("checks the dates, the bill number and what is paid", async () => {
    const p = await s.product("Oxford", [["38", 0]]), lines = [{ variantId: p.v[0].id, billed: 1, received: 1, rate: 50000, off: 0, price: 0 }];
    await expect(createPurchase(s.db, s.who, base({ lines, invoiceDay: addDays(today(), 1) }))).rejects.toThrow("future");
    await expect(createPurchase(s.db, s.who, base({ lines, day: addDays(today(), -2) }))).rejects.toThrow("before the bill was written");
    await expect(createPurchase(s.db, s.who, base({ lines, paid: 50001 }))).rejects.toThrow("Not more than the total");
    await expect(createPurchase(s.db, s.who, base({ lines: [] }))).rejects.toThrow("at least one item");
    await createPurchase(s.db, s.who, base({ lines }));
    await expect(createPurchase(s.db, s.who, base({ lines, invoice: "sg/1" }))).rejects.toThrow("is in already");
    // The other branch knows neither this supplier nor this product
    await expect(createPurchase(s.db, s.there, base({ lines, invoice: "X" }))).rejects.toThrow("Choose the supplier");
  });
  it("can be cancelled until something is paid or sold", async () => {
    const p = await s.product("Oxford", [["38", 3]]), line = { variantId: p.v[0].id, billed: 5, received: 5, rate: 50000, off: 0, price: 0 };
    const one = await createPurchase(s.db, s.who, base({ lines: [line] }));
    // The 3 older pieces go first, so the purchase is still whole
    await moveStock(s.db, s.who, s.a.id, { kind: "sale" }, [{ variantId: p.v[0].id, qty: -3 }]);
    await cancelPurchase(s.db, s.who, one.id);
    expect(await s.stock(p.v[0].id)).toBe(0);
    await expect(cancelPurchase(s.db, s.who, one.id)).rejects.toThrow("was cancelled");
    const two = await createPurchase(s.db, s.who, base({ lines: [line] }));
    await moveStock(s.db, s.who, s.a.id, { kind: "sale" }, [{ variantId: p.v[0].id, qty: -1 }]);
    // Even when new pieces came in afterwards
    await createPurchase(s.db, s.who, base({ lines: [line], invoice: "SG/9" }));
    await expect(cancelPurchase(s.db, s.who, two.id)).rejects.toThrow("sold already");
    expect((await supplierList(s.db, s.a.id))[0].due).toBe(500000);
  });
  it("pays the oldest purchase first and never more than is open", async () => {
    const p = await s.product("Oxford", [["38", 0]]), lines = [{ variantId: p.v[0].id, billed: 1, received: 1, rate: 50000, off: 0, price: 0 }];
    const old = await createPurchase(s.db, s.who, base({ lines, invoice: "A", invoiceDay: addDays(today(), -9), day: addDays(today(), -8) }));
    const young = await createPurchase(s.db, s.who, base({ lines, invoice: "B" }));
    await expect(paySupplier(s.db, s.who, { supplierId: sup.id, amount: 100001, mode: "bank" })).rejects.toThrow("Only ₹1,000 is open");
    await paySupplier(s.db, s.who, { supplierId: sup.id, amount: 70000, mode: "bank", ref: "UTR1" });
    expect((await purchaseOf(s.db, s.a.id, old.id))!.due).toBe(0);
    expect((await purchaseOf(s.db, s.a.id, young.id))!.due).toBe(30000);
    await expect(paySupplier(s.db, s.who, { supplierId: sup.id, amount: 100, mode: "cash", drawer: true })).rejects.toThrow("no open shift");
    expect((await supplierLedger(s.db, sup.id)).map((e) => e.after)).toEqual([50000, 100000, 30000]);
  });
  it("keeps an advance until the next purchase, and only when it is meant as one", async () => {
    const p = await s.product("Oxford", [["38", 0]]), lines = [{ variantId: p.v[0].id, billed: 1, received: 1, rate: 50000, off: 0, price: 0 }], boss = { ...s.who, role: "owner" };
    await expect(paySupplier(s.db, s.who, { supplierId: sup.id, amount: 30000, mode: "bank" })).rejects.toThrow("Nothing is open with Garments");
    const early = await paySupplier(s.db, s.who, { supplierId: sup.id, amount: 30000, mode: "bank", advance: true });
    expect(early.more).toBe(30000);
    expect(await supplierCredit(s.db, s.a.id)).toBe(30000);
    const wrong = await paySupplier(s.db, s.who, { supplierId: sup.id, amount: 5000, mode: "bank", advance: true });
    await dropPayment(s.db, boss, wrong.pay.id, "Written twice");
    expect((await supplierList(s.db, s.a.id))[0]).toMatchObject({ advance: 30000, due: 0 });
    // The next purchase uses it by itself
    const bought = await createPurchase(s.db, s.who, base({ lines }));
    expect([bought.credited, bought.due]).toEqual([30000, 20000]);
    await expect(dropPayment(s.db, boss, early.pay.id, "Wrong")).rejects.toThrow("has used that already");
    // More than what is open: a part pays the purchase, the rest waits
    expect((await paySupplier(s.db, s.who, { supplierId: sup.id, amount: 60000, mode: "bank", advance: true })).more).toBe(40000);
    expect((await supplierList(s.db, s.a.id))[0]).toMatchObject({ advance: 40000, due: 0 });
    expect((await supplierLedger(s.db, sup.id)).pop()!.after).toBe(-40000);
    // Money for one purchase is never an advance
    await expect(paySupplier(s.db, s.who, { supplierId: sup.id, amount: 100, mode: "bank", purchaseId: bought.id, advance: true })).rejects.toThrow("Nothing is open");
  });
  it("starts with what was owed before the software came", async () => {
    const x = await saveSupplier(s.db, s.who, { ...person, name: "Old", phone: "9876543211", opening: 250000 });
    expect((await supplierLedger(s.db, x.id)).map((e) => [e.what, e.after])).toEqual([["Open from before", 250000]]);
    await paySupplier(s.db, s.who, { supplierId: x.id, amount: 250000, mode: "upi" });
    expect((await supplierList(s.db, s.a.id, "Old"))[0].due).toBe(0);
  });
});
