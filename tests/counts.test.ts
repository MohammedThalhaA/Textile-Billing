import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";
import { t } from "@/db";
import { standard, type Settings } from "@/lib/rules";
import { startShift } from "@/server/cash";
import { countLinesOf, countPiece, countsOf, dropCount, finishCount, startCount } from "@/server/counts";
import { saleShape, sell } from "@/server/selling";
import { shop } from "./shop";

type Shop = Awaited<ReturnType<typeof shop>>;
type P = Awaited<ReturnType<Shop["product"]>>;
let s: Shop, n = 0;
const bill = (id: number, qty: number, price: number) =>
  sell(s.db, s.who, standard as unknown as Settings, saleShape.parse({ key: `test-key-${++n}-x`, customerId: null, name: "", phone: "", lines: [{ variantId: id, qty, note: "" }], pays: [{ mode: "cash", amount: qty * price, ref: "" }], total: qty * price, note: "", transport: "", lr: "", dueDay: "" }));

describe("counting the shelf", () => {
  let shirt: P, belt: P;
  beforeEach(async () => {
    s = await shop();
    shirt = await s.product("Oxford shirt", [["38", 5], ["40", 10], ["42", 0]], 149900, 78000);
    belt = await s.product("Belt", [["34", 4]], 64900, 30000);
    await startShift(s.db, s.who, { opening: 0, counterId: s.c1.id });
  });
  test("what is sold in between is taken into account", async () => {
    const c = await startCount(s.db, s.who, { name: "", categoryId: null });
    expect([c.code, c.name, c.sizes]).toEqual(["SM-C-0001", "The whole shop", 4]);
    for (let i = 0; i < 4; i++) await countPiece(s.db, s.who, { countId: c.id, code: shirt.v[0].barcode });
    await countPiece(s.db, s.who, { countId: c.id, variantId: shirt.v[1].id, set: 10 });
    await countPiece(s.db, s.who, { countId: c.id, variantId: shirt.v[2].id, set: 1, note: "Was in the trial room" });
    // Two more of size 38 are sold after they were counted: 5 in the system and 4 on the shelf, then 3 and 2
    await bill(shirt.v[0].id, 2, 149900);
    expect((await countsOf(s.db, s.a.id))[0]).toMatchObject({ sizes: 4, counted: 3, wrong: 2, pieces: 15, more: 1, less: -1, value: 0, status: "open" });
    const done = await finishCount(s.db, s.who, { id: c.id, missing: false });
    expect([done.sizes, done.wrong, done.value]).toEqual([3, 2, 0]);
    expect([await s.stock(shirt.v[0].id), await s.stock(shirt.v[1].id), await s.stock(shirt.v[2].id), await s.stock(belt.v[0].id)]).toEqual([2, 10, 1, 4]);
    const moves = await s.db.select().from(t.moves).where(eq(t.moves.kind, "count"));
    expect(moves.map((m) => [m.qty, m.ref, m.reason])).toEqual([[-1, "SM-C-0001", "The whole shop"], [1, "SM-C-0001", "Was in the trial room"]]);
    await expect(countPiece(s.db, s.who, { countId: c.id, variantId: shirt.v[1].id, add: 1 })).rejects.toThrow("finished already");
  });
  test("one category only; a piece of another one joins; nobody found it = it is gone", async () => {
    const cat = (await s.db.select().from(t.categories))[0];
    await s.db.update(t.products).set({ categoryId: null }).where(eq(t.products.id, belt.id));
    const c = await startCount(s.db, s.who, { name: "Before Pongal", categoryId: cat.id });
    expect([c.name, c.sizes]).toEqual(["Before Pongal", 3]);
    expect((await countPiece(s.db, s.who, { countId: c.id, code: belt.v[0].barcode })).fresh).toBe(true);
    await expect(countPiece(s.db, s.who, { countId: c.id, code: "nothing" })).rejects.toThrow("Nothing found for nothing");
    await expect(countPiece(s.db, s.there, { countId: c.id, variantId: belt.v[0].id })).rejects.toThrow("not there any more");
    await countPiece(s.db, s.who, { countId: c.id, variantId: belt.v[0].id, set: 4 });
    expect((await countLinesOf(s.db, c.id)).map((l) => [l.name, l.size, l.expected, l.counted])).toEqual([["Belt", "34", 4, 4], ["Oxford shirt", "38", 5, null], ["Oxford shirt", "40", 10, null], ["Oxford shirt", "42", 0, null]]);
    await finishCount(s.db, s.who, { id: c.id, missing: true });
    expect([await s.stock(shirt.v[0].id), await s.stock(shirt.v[1].id), await s.stock(belt.v[0].id)]).toEqual([0, 0, 4]);
  });
  test("a count that is stopped changes nothing", async () => {
    const c = await startCount(s.db, s.who, { name: "", categoryId: null });
    await expect(finishCount(s.db, s.who, { id: c.id, missing: false })).rejects.toThrow("Nothing is counted yet");
    await countPiece(s.db, s.who, { countId: c.id, variantId: shirt.v[0].id, set: 1 });
    await dropCount(s.db, s.who, c.id);
    expect(await s.stock(shirt.v[0].id)).toBe(5);
    await expect(startCount(s.db, s.there, { name: "", categoryId: null })).rejects.toThrow("nothing to count");
  });
});

