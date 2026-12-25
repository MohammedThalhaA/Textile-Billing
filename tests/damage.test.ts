import { beforeEach, describe, expect, test } from "vitest";
import { today } from "@/lib/format";
import { cancelPurchase, createPurchase, purchaseOf, saveSupplier, supplierLedger, supplierList } from "@/server/buying";
import { closeReturn, damageList, gotReplacement, noteDamage, sendBack, settleDamage, supplierReturnList } from "@/server/damage";
import { shop } from "./shop";

type Shop = Awaited<ReturnType<typeof shop>>;
type P = Awaited<ReturnType<Shop["product"]>>;
let s: Shop;

describe("damaged goods and the supplier", () => {
  let shirt: P, sup: { id: number };
  const damage = (qty: number, i = 0) => s.db.transaction((tx) => noteDamage(tx, s.who, { kind: "damaged", variantId: shirt.v[i].id, qty, reason: "Stain", supplierId: null, day: today(), note: "" }));
  const buy = (invoice: string, qty: number) => createPurchase(s.db, s.who, { supplierId: sup.id, invoice, invoiceDay: today(), day: today(), lines: [{ variantId: shirt.v[1].id, billed: qty, received: qty, rate: 78000, off: 0, price: 0 }], off: 0, other: 0, note: "", paid: 0, mode: "bank", ref: "", drawer: false });
  const open = async () => (await supplierList(s.db, s.a.id))[0];
  beforeEach(async () => {
    s = await shop();
    sup = await saveSupplier(s.db, s.who, { id: null, name: "Sample Garments", phone: "9876543210", email: "", address: "", limit: 0, note: "", active: true });
    shirt = await s.product("Oxford shirt", [["38", 5], ["40", 10]], 149900, 78000, s.who, { supplierId: sup.id });
  });
  test("a damaged piece leaves the stock, and comes back when it is repaired", async () => {
    const d = await damage(2);
    expect([d.code, d.supplierId, d.cost]).toEqual(["SM-D-0001", sup.id, 78000]);
    expect(await s.stock(shirt.v[0].id)).toBe(3);
    await expect(damage(4)).rejects.toThrow("Only 3 left");
    await settleDamage(s.db, s.who, d.id, "fixed");
    expect(await s.stock(shirt.v[0].id)).toBe(5);
    await expect(settleDamage(s.db, s.who, d.id, "written")).rejects.toThrow("not in the shop any more");
    const e = await damage(1);
    await settleDamage(s.db, s.who, e.id, "written");
    expect((await damageList(s.db, s.a.id)).map((x) => [x.code, x.article, x.status])).toEqual([["SM-D-0002", shirt.code, "written"], ["SM-D-0001", shirt.code, "fixed"]]);
    expect((await damageList(s.db, s.a.id, { only: "kept" })).length).toBe(0);
  });
  test("new pieces come for the old ones, in parts, and even one more than asked", async () => {
    const d = await damage(2);
    const r = await sendBack(s.db, s.who, { supplierId: sup.id, want: "replace", note: "", damageIds: [d.id], lines: [{ variantId: shirt.v[1].id, qty: 3, reason: "Wrong colour" }] });
    expect([r.code, r.pieces, r.value, r.status]).toEqual(["SM-SR-0001", 5, 390000, "open"]);
    // The damaged ones had left before, the good ones leave now
    expect([await s.stock(shirt.v[0].id), await s.stock(shirt.v[1].id)]).toEqual([3, 7]);
    await expect(sendBack(s.db, s.who, { supplierId: sup.id, want: "replace", note: "", damageIds: [d.id], lines: [] })).rejects.toThrow("not in the shop any more");
    const [a, b] = await supplierReturnList(s.db, s.a.id);
    await gotReplacement(s.db, s.who, { lineId: a.id, qty: 1 });
    expect((await supplierReturnList(s.db, s.a.id))[0].ret.status).toBe("part");
    await gotReplacement(s.db, s.who, { lineId: b.id, qty: 3 });
    expect((await gotReplacement(s.db, s.who, { lineId: a.id, qty: 2 })).more).toBe(1);
    expect((await supplierReturnList(s.db, s.a.id))[0].ret.status).toBe("done");
    expect([await s.stock(shirt.v[0].id), await s.stock(shirt.v[1].id)]).toEqual([6, 10]);
    expect((await damageList(s.db, s.a.id))[0].status).toBe("settled");
    await expect(gotReplacement(s.db, s.who, { lineId: a.id, qty: 1 })).rejects.toThrow("finished already");
    expect((await open()).due).toBe(0);
  });
  test("credit makes the oldest open bill smaller, the rest is used by the next purchase", async () => {
    const first = await buy("A/1", 1), second = await buy("A/2", 1);
    await sendBack(s.db, s.who, { supplierId: sup.id, want: "credit", note: "", damageIds: [(await damage(3)).id], lines: [] });
    expect([(await purchaseOf(s.db, s.a.id, first.id))!.due, (await purchaseOf(s.db, s.a.id, second.id))!.due]).toEqual([0, 0]);
    expect(await open()).toMatchObject({ due: 0, advance: 78000 });
    const third = await buy("A/3", 2);
    expect([third.credited, third.due]).toEqual([78000, 78000]);
    expect(await open()).toMatchObject({ due: 78000, advance: 0 });
    expect((await supplierLedger(s.db, sup.id)).at(-1)!.after).toBe(78000);
    // Cancelling it gives the credit back
    await cancelPurchase(s.db, s.who, third.id);
    expect(await open()).toMatchObject({ due: 0, advance: 78000 });
    expect((await supplierLedger(s.db, sup.id)).at(-1)!.after).toBe(-78000);
  });
  test("no new pieces come: the rest becomes credit or is lost", async () => {
    const bought = await buy("B/1", 4), d = await damage(2);
    await sendBack(s.db, s.who, { supplierId: sup.id, want: "replace", note: "", damageIds: [d.id], lines: [] });
    const [x] = await supplierReturnList(s.db, s.a.id);
    await gotReplacement(s.db, s.who, { lineId: x.id, qty: 1 });
    expect((await closeReturn(s.db, s.who, { id: x.returnId, how: "credit" })).value).toBe(78000);
    expect((await purchaseOf(s.db, s.a.id, bought.id))!.due).toBe(4 * 78000 - 78000);
    await expect(closeReturn(s.db, s.who, { id: x.returnId, how: "lost" })).rejects.toThrow("finished already");
    await expect(sendBack(s.db, s.who, { supplierId: sup.id, want: "credit", note: "", damageIds: [], lines: [] })).rejects.toThrow("Choose what goes back");
  });
});

