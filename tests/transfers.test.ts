import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { t } from "@/db";
import { cancelTransfer, receiveTransfer, saveTransfer, sendTransfer, transferList, transferOf } from "@/server/transfers";
import { shop } from "./shop";

type Shop = Awaited<ReturnType<typeof shop>>;
type P = Awaited<ReturnType<Shop["product"]>>;
let s: Shop;

describe("from one branch to another", () => {
  let shirt: P, there: P;
  beforeEach(async () => {
    s = await shop();
    shirt = await s.product("Oxford shirt", [["38", 5], ["40", 10], ["42", 3]], 149900, 78000);
  });
  const make = (lines: [number, number][], send = true) => s.db.transaction((tx) => saveTransfer(tx, s.who, { toId: s.b.id, note: "", send, lines: lines.map(([i, qty]) => ({ variantId: shirt.v[i].id, qty })) }));
  test("a draft can be changed, and moves nothing until it is sent", async () => {
    const d = await make([[0, 2]], false);
    expect(d.code).toBe("SM-TR-0001");
    expect(await s.stock(shirt.v[0].id)).toBe(5);
    await saveTransfer(s.db, s.who, { id: d.id, toId: s.b.id, note: "In the blue bag", send: false, lines: [{ variantId: shirt.v[1].id, qty: 4 }] });
    // The other branch does not see it yet
    expect((await transferList(s.db, s.b.id)).all).toBe(0);
    expect(await transferOf(s.db, s.a.id, d.id)).toMatchObject({ status: "draft", note: "In the blue bag", pieces: 4 });
    await sendTransfer(s.db, s.who, d.id);
    expect(await s.stock(shirt.v[1].id)).toBe(6);
    expect((await transferList(s.db, s.b.id, { tab: "in" })).rows).toMatchObject([{ id: d.id, pieces: 4, from: "Main", shipper: "Owner" }]);
    await expect(saveTransfer(s.db, s.who, { id: d.id, toId: s.b.id, note: "", send: false, lines: [{ variantId: shirt.v[1].id, qty: 1 }] })).rejects.toThrow("sent already");
  });
  test("not more than there is, not to the own branch, only pieces of the own branch", async () => {
    await expect(make([[0, 6]])).rejects.toThrow("Only 5 left of Oxford shirt, Sky, 38");
    expect((await transferList(s.db, s.a.id)).all).toBe(0);
    await expect(saveTransfer(s.db, s.who, { toId: s.a.id, note: "", send: true, lines: [{ variantId: shirt.v[0].id, qty: 1 }] })).rejects.toThrow("Choose the other branch");
    await expect(saveTransfer(s.db, s.there, { toId: s.a.id, note: "", send: true, lines: [{ variantId: shirt.v[0].id, qty: 1 }] })).rejects.toThrow("not there any more");
    await expect(make([])).rejects.toThrow("at least one piece");
  });
  test("a new article is made only with a price, with its category and a barcode of its own", async () => {
    const tr = await make([[0, 2], [1, 3]]);
    const got = (await transferOf(s.db, s.b.id, tr.id))!;
    expect(got.lines.map((l) => l.place)).toEqual(["new", "new"]);
    const lines = got.lines.map((l) => ({ id: l.id, received: l.qty, reason: "" }));
    await expect(receiveTransfer(s.db, s.there, { id: tr.id, lines })).rejects.toThrow("is new here. Write its selling price");
    await expect(receiveTransfer(s.db, s.who, { id: tr.id, lines })).rejects.toThrow("Only the branch that gets it");
    await s.db.transaction((tx) => receiveTransfer(tx, s.there, { id: tr.id, lines: lines.map((l) => ({ ...l, price: 159900, mrp: 179900 })) }));
    const all = await s.db.select().from(t.products).where(eq(t.products.branchId, s.b.id));
    expect(all).toMatchObject([{ name: "Oxford shirt", code: shirt.code }]);
    const cats = await s.db.select().from(t.categories).where(eq(t.categories.branchId, s.b.id));
    expect(cats.map((c) => c.name)).toEqual(["Shirts"]);
    const sizes = await s.db.select().from(t.variants).where(eq(t.variants.branchId, s.b.id)).orderBy(t.variants.id);
    expect(sizes.map((v) => [v.size, v.stock, v.cost, v.price, v.mrp])).toEqual([["38", 2, 78000, 159900, 179900], ["40", 3, 78000, 159900, 179900]]);
    expect(sizes[0].barcode).not.toBe("");
    // Two branches count on their own, so a barcode alone may be the same, but each piece belongs to one branch only
    expect(await s.stock(shirt.v[0].id)).toBe(3);
    await expect(receiveTransfer(s.db, s.there, { id: tr.id, lines })).rejects.toThrow("in the stock already");
    // The next time it is known: only the stock goes up, the prices stay
    const more = await make([[0, 1], [2, 1]]);
    const next = (await transferOf(s.db, s.b.id, more.id))!;
    expect(next.lines.map((l) => [l.size, l.place])).toEqual([["38", "here"], ["42", "size"]]);
    await receiveTransfer(s.db, s.there, { id: more.id, lines: next.lines.map((l) => ({ id: l.id, received: 1, reason: "", price: 169900 })) });
    const now = await s.db.select().from(t.variants).where(eq(t.variants.branchId, s.b.id)).orderBy(t.variants.id);
    expect(now.map((v) => [v.size, v.stock, v.price])).toEqual([["38", 3, 159900], ["40", 3, 159900], ["42", 1, 169900]]);
    expect(new Set(now.map((v) => v.barcode)).size).toBe(3);
  });
  test("missing pieces need a reason, and those that stayed go back into the stock", async () => {
    there = await s.product("Oxford shirt", [["38", 1], ["40", 0]], 155000, 70000, s.there, { code: shirt.code });
    const tr = await make([[0, 3], [1, 4]]), got = (await transferOf(s.db, s.b.id, tr.id))!;
    expect(got.lines.map((l) => [l.place, l.toVariantId])).toEqual([["here", there.v[0].id], ["here", there.v[1].id]]);
    const [a, b] = got.lines;
    await expect(receiveTransfer(s.db, s.there, { id: tr.id, lines: [{ id: a.id, received: 4, reason: "" }, { id: b.id, received: 4, reason: "" }] })).rejects.toThrow("only 3 pieces were sent");
    await expect(receiveTransfer(s.db, s.there, { id: tr.id, lines: [{ id: a.id, received: 2, reason: "" }, { id: b.id, received: 4, reason: "" }] })).rejects.toThrow("1 piece missing. Choose why");
    const done = await receiveTransfer(s.db, s.there, { id: tr.id, lines: [{ id: a.id, received: 2, reason: "Not in the box" }, { id: b.id, received: 2, reason: "Stayed in the other branch" }] });
    expect([done.got, done.short]).toEqual([4, 3]);
    expect([await s.stock(there.v[0].id), await s.stock(there.v[1].id)]).toEqual([3, 2]);
    expect([await s.stock(shirt.v[0].id), await s.stock(shirt.v[1].id)]).toEqual([2, 8]);
    expect((await s.db.select().from(t.variants).where(eq(t.variants.id, there.v[0].id)))[0].price).toBe(155000);
    // The way back finds the first article again, also with another name
    await s.db.update(t.products).set({ name: "Office shirt", code: "ZZ-9" }).where(eq(t.products.id, there.id));
    const back = await saveTransfer(s.db, s.there, { toId: s.a.id, note: "", send: true, lines: [{ variantId: there.v[0].id, qty: 1 }] });
    expect((await transferOf(s.db, s.a.id, back.id))!.lines).toMatchObject([{ place: "here", toVariantId: shirt.v[0].id }]);
  });
  test("cancelled on the way: everything is back", async () => {
    const tr = await make([[0, 3]]);
    expect(await s.stock(shirt.v[0].id)).toBe(2);
    await expect(cancelTransfer(s.db, s.there, tr.id)).rejects.toThrow("Only the branch that sends it");
    await cancelTransfer(s.db, s.who, tr.id);
    expect(await s.stock(shirt.v[0].id)).toBe(5);
    await expect(cancelTransfer(s.db, s.who, tr.id)).rejects.toThrow("cancelled already");
    expect((await transferList(s.db, s.a.id, { tab: "off" })).all).toBe(1);
  });
});

