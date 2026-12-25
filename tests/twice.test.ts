import { beforeAll, describe, expect, test } from "vitest";
import { count, eq } from "drizzle-orm";
import { afterSaving, newCart, withItem, type Box, type Cart } from "@/app/(shop)/pos/cart";
import { t } from "@/db";
import { newKey } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import type { Stop } from "@/lib/stop";
import { startShift } from "@/server/cash";
import { saveCustomer, takePayment } from "@/server/customers";
import type { Item } from "@/server/items";
import { saleShape, sell, type SaleSent } from "@/server/selling";
import { once } from "@/server/shared";
import { shop } from "./shop";

/* The internet of a shop is not always quick, and sometimes an answer gets lost. No piece may get lost and no money may count twice. */
const item = (id: number) => ({ id, productId: id, name: `Shirt ${id}`, colour: "Sky", size: "40", price: 100000, stock: 9 }) as unknown as Item;
const cart = (...ids: number[]): Cart => ids.reduce((c, id) => withItem(c, item(id)).cart, newCart());
const goods = (c: Cart) => c.lines.map((l) => `${l.qty}x${l.item!.id}`).join(" ");

describe("bills at the counter", () => {
  test("the same piece again is one line, but a changed price keeps its own line", () => {
    const c = cart(1, 2, 1, 1);
    expect(goods(c)).toBe("3x1 1x2");
    const own: Cart = { ...c, lines: c.lines.map((l) => (l.item!.id === 1 ? { ...l, price: 90000 } : l)) };
    expect(goods(withItem(own, item(1)).cart)).toBe("3x1 1x2 1x1");
  });
  test("a saved bill leaves the counter and an empty one is there", () => {
    const a = cart(1), out = afterSaving({ at: 0, carts: [a] }, a.key, true, [], false);
    expect(out.carts).toHaveLength(1);
    expect(out.carts[0]).toMatchObject({ lines: [], send: false });
    expect(out.carts[0].key).not.toBe(a.key);
  });
  test("what is scanned while the bill is saved stands on the next bill", () => {
    const a = cart(1), out = afterSaving({ at: 0, carts: [a] }, a.key, true, [item(5), item(6), item(5)], true);
    expect(out.carts.map(goods)).toEqual(["2x5 1x6"]);
    expect(out.at).toBe(0);
  });
  test("it does not get on the open bill of somebody else", () => {
    const a = cart(1), other = cart(7), box: Box = { at: 0, carts: [a, other] };
    const out = afterSaving(box, a.key, true, [item(5)], true);
    expect(out.carts.map(goods)).toEqual(["1x7", "1x5"]);
    expect(goods(out.carts[out.at])).toBe("1x5");
  });
  test("when the bill was refused it stays in front, and the new piece waits on a bill of its own", () => {
    const a = cart(1), out = afterSaving({ at: 0, carts: [a] }, a.key, false, [item(5)], true);
    expect(out.carts.map(goods)).toEqual(["1x1", "1x5"]);
    expect(out.at).toBe(0);
  });
  test("an empty bill that is open already is used, but not when it has a customer", () => {
    const a = cart(1), out = afterSaving({ at: 0, carts: [a, newCart()] }, a.key, true, [item(5)], true);
    expect(out.carts.map(goods)).toEqual(["1x5"]);
    const b = afterSaving({ at: 0, carts: [a, { ...newCart(), name: "Vijay" }] }, a.key, true, [item(5)], true);
    expect(b.carts.map(goods)).toEqual(["", "1x5"]);
  });
  test("whoever has gone to another bill meanwhile stays there", () => {
    const a = cart(1), b = cart(2), c = cart(3);
    const after = afterSaving({ at: 2, carts: [a, b, c] }, a.key, true, [], true);
    expect(goods(after.carts[after.at])).toBe("1x3");
    const before = afterSaving({ at: 0, carts: [a, b, c] }, c.key, true, [], true);
    expect(goods(before.carts[before.at])).toBe("1x1");
    // The bill is not there any more: nothing else may disappear
    expect(afterSaving({ at: 1, carts: [a, b] }, "gone-long-ago", true, [], true).carts).toHaveLength(2);
  });
});

describe("the same form twice", () => {
  let s: Awaited<ReturnType<typeof shop>>, set: Settings, shirt: Awaited<ReturnType<typeof s.product>>;
  beforeAll(async () => {
    s = await shop();
    set = structuredClone(standard);
    shirt = await s.product("Oxford shirt", [["40", 10]], 149900, 78000);
    await s.db.transaction((tx) => startShift(tx, s.till, { opening: 100000, counterId: s.c1.id, note: "" }));
  });
  const why = (e: unknown) => e as Stop;

  test("money of a customer is written down once", async () => {
    const who = await s.db.transaction((tx) => saveCustomer(tx, s.who, { id: null, kind: "retail", name: "Arun", phone: "9000000101", opening: 500000 }));
    const form = new FormData();
    form.set("once", newKey());
    const pay = () => s.db.transaction(async (tx) => { await once(tx, form); return takePayment(tx, s.till, true, { customerId: who.id, amount: 200000, mode: "upi" }); });
    await pay();
    const e = await pay().then(() => null, why);
    expect(e?.message).toMatch(/saved already/);
    expect(e?.ask).toBe("saved");
    const [n] = await s.db.select({ n: count() }).from(t.payments).where(eq(t.payments.customerId, who.id));
    expect(n.n).toBe(1);
  });
  test("a form that was refused can be sent again with the same key", async () => {
    const key = newKey();
    await expect(s.db.transaction(async (tx) => { await once(tx, key); throw new Error("something was missing"); })).rejects.toThrow("missing");
    await expect(s.db.transaction((tx) => once(tx, key))).resolves.toBeUndefined();
    await expect(s.db.transaction((tx) => once(tx, key))).rejects.toThrow(/saved already/);
  });
  test("without a key, or with a strange one, nothing is stopped", async () => {
    for (const k of [undefined, "", "x", "Not a key!", new FormData()]) for (let i = 0; i < 2; i++) await s.db.transaction((tx) => once(tx, k));
  });

  const bill = (key: string, qty: number) => s.db.transaction((tx) => sell(tx, s.till, set, saleShape.parse({ key, customerId: null, name: "", phone: "", lines: [{ variantId: shirt.v[0].id, qty, note: "" }], pays: [{ mode: "cash", amount: 149900 * qty, ref: "" }], total: 149900 * qty, note: "", transport: "", lr: "", dueDay: "" } satisfies Partial<SaleSent>)));
  test("a bill sent again is the same bill, and its pieces leave the shop once", async () => {
    const a = await bill("lost-answer-1", 1), b = await bill("lost-answer-1", 1);
    expect(b).toMatchObject({ id: a.id, code: a.code, total: 149900 });
    expect(await s.stock(shirt.v[0].id)).toBe(9);
  });
  test("with one more piece it is not taken for the old bill in silence", async () => {
    await expect(bill("lost-answer-1", 2)).rejects.toThrow(/was saved already as SM-0001 with ₹1,499/);
    expect(await s.stock(shirt.v[0].id)).toBe(9);
  });
});
