import { beforeAll, describe, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { nearOffers, type LiveOffer, type SaleLine } from "@/lib/bill";
import { read } from "@/lib/fields";
import { addDays, today } from "@/lib/format";
import { kindList, kindWords, offerSays } from "@/lib/offers";
import { standard, type Settings } from "@/lib/rules";
import { startShift } from "@/server/cash";
import { lossesOf, offerRows, offersNow, offerShape, pauseOffer, removeOffer, ruleOf, saveOffer, scopeNames } from "@/server/offers";
import { ensureCategory } from "@/server/products";
import { saleShape, sell } from "@/server/selling";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, set: Settings, shirts = 0, belts = 0;
let shirt: Awaited<ReturnType<typeof s.product>>;
const day = today(), all = { by: "all", categories: [], products: [] };
const form = (x: Record<string, unknown>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ name: "Offer", type: "percent", from: day, to: addDays(day, 5), ...x })) if (k.endsWith("[]")) (v as unknown as number[]).forEach((i) => f.append(k, String(i))); else f.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  return read(offerShape, f);
};
const make = (x: Record<string, unknown>, who = s.who) => s.db.transaction((tx) => saveOffer(tx, who, form(x)));

beforeAll(async () => {
  s = await shop();
  set = structuredClone(standard);
  shirt = await s.product("Oxford shirt", [["40", 20], ["42", 20]], 100000, 60000);
  shirts = await ensureCategory(s.db, s.a.id, "Shirts");
  belts = await ensureCategory(s.db, s.a.id, "Belts");
  await startShift(s.db, s.till, { opening: 0, counterId: s.c1.id });
});

describe("the form", () => {
  test("becomes the rule of each kind", () => {
    const cats = { by: "categories", categories: [1, 2], products: [] };
    expect(ruleOf(form({ type: "percent", value: "12.5", max: "500" }))).toEqual({ value: 1250, max: 50000 });
    expect(ruleOf(form({ type: "category", value: "10%", on: cats }))).toEqual({ value: 1000, categoryIds: [1, 2] });
    expect(ruleOf(form({ type: "product", value: "10", on: { ...all, by: "products", products: [7] } }))).toEqual({ value: 1000, productIds: [7] });
    expect(ruleOf(form({ type: "amount", value: "100", on: cats }))).toEqual({ value: 10000, categoryIds: [1, 2] });
    expect(ruleOf(form({ type: "free", buy: "2", get: "1", on: cats, gift: { ...all, by: "categories", categories: [3] } }))).toEqual({ buy: 2, get: 1, categoryIds: [1, 2], freeCategoryIds: [3] });
    expect(ruleOf(form({ type: "cheaper", buy: "1", get: "1", value: "50" }))).toEqual({ buy: 1, get: 1, value: 5000 });
    expect(ruleOf(form({ type: "slabs", slabHow: "price", slabs: [{ qty: "3", value: "1,199" }, { qty: "2", value: "899" }, { qty: "", value: "" }] }))).toEqual({ how: "price", slabs: [{ qty: 2, value: 89900 }, { qty: 3, value: 119900 }] });
    expect(ruleOf(form({ type: "min", how: "rupees", value: "300", min: "3999" }))).toEqual({ how: "rupees", value: 30000, min: 399900 });
    expect(ruleOf(form({ type: "bill", how: "percent", value: "5" }))).toEqual({ how: "percent", value: 500 });
  });
  test("says what is missing", () => {
    expect(() => ruleOf(form({ type: "percent", value: "" }))).toThrow("how many percent");
    expect(() => ruleOf(form({ type: "percent", value: "140" }))).toThrow("how many percent");
    expect(() => ruleOf(form({ type: "category", value: "10" }))).toThrow("at least one category");
    expect(() => ruleOf(form({ type: "free", buy: "0", get: "1" }))).toThrow("has to buy");
    expect(() => ruleOf(form({ type: "slabs", slabs: [] }))).toThrow("at least one row");
    expect(() => ruleOf(form({ type: "min", how: "rupees", value: "500", min: "400" }))).toThrow("more than the bill");
    expect(() => form({ name: "" })).toThrow("Name is missing");
    expect(() => form({ type: "magic" })).toThrow("Choose the kind");
  });
  test("every kind has words for the list and one sentence", () => {
    const rules = { percent: { value: 1000 }, category: { value: 1000 }, product: { value: 1000 }, amount: { value: 10000 }, free: { buy: 2, get: 1 }, cheaper: { buy: 1, get: 1, value: 5000 }, slabs: { how: "price", slabs: [{ qty: 3, value: 119900 }] }, min: { how: "rupees", value: 30000, min: 399900 }, bill: { how: "percent", value: 500 } } as const;
    for (const k of kindList) { expect(kindWords(k, rules[k] as never)).toMatch(/\d/); expect(offerSays(k, rules[k] as never, "Shirts", "", 0)).toMatch(/\.$/); }
    expect(kindWords("slabs", rules.slabs as never)).toBe("3 for ₹1,199");
    expect(offerSays("free", { buy: 2, get: 1 }, "Shirts", "Belts", 1)).toBe("With 2 pieces of Shirts on the bill, 1 piece of Belts is free. At most 1 time on one bill.");
    expect(offerSays("percent", { value: 1250 }, "", "", 0)).toContain("costs ₹875.");
  });
});

describe("an offer", () => {
  test("is planned, active, paused, a draft or over", async () => {
    const plan = (await make({ name: "Pongal", value: "10", from: addDays(day, 3), to: addDays(day, 9) })).offer, live = (await make({ name: "Shirts 10%", type: "category", value: "10", on: { ...all, by: "categories", categories: [shirts] } })).offer;
    const draft = (await make({ name: "Later", value: "5", draft: "1" })).offer;
    const state = async () => Object.fromEntries((await offerRows(s.db, s.a.id)).map((o) => [o.name, o.state]));
    expect(await state()).toEqual({ Pongal: "planned", "Shirts 10%": "active", Later: "draft" });
    expect((await offersNow(s.db, s.a.id, day, s.c1.id)).map((o) => o.id)).toEqual([live.id]);
    await s.db.transaction((tx) => pauseOffer(tx, s.who, live.id));
    expect((await state())["Shirts 10%"]).toBe("paused");
    expect(await offersNow(s.db, s.a.id, day, s.c1.id)).toEqual([]);
    await s.db.transaction((tx) => pauseOffer(tx, s.who, live.id));
    // Saving a draft starts it, changing a running one leaves it running
    await make({ id: draft.id, name: "Later", value: "5" });
    expect((await state()).Later).toBe("active");
    await s.db.transaction((tx) => removeOffer(tx, s.who, draft.id));
    await s.db.update(t.offers).set({ from: addDays(day, -9), to: addDays(day, -1) }).where(eq(t.offers.id, plan.id));
    expect((await state()).Pongal).toBe("over");
    await expect(s.db.transaction((tx) => pauseOffer(tx, s.who, plan.id)).then(() => s.db.transaction((tx) => pauseOffer(tx, s.who, plan.id)))).rejects.toThrow("is over");
    await expect(make({ value: "5", from: day, to: addDays(day, -1) })).rejects.toThrow("before the first day");
    await expect(make({ value: "5", from: addDays(day, -5), to: addDays(day, -1) })).rejects.toThrow("over already");
  });
  test("counts on a bill, and the list shows what it has brought", async () => {
    const live = (await offerRows(s.db, s.a.id)).find((o) => o.name === "Shirts 10%")!;
    await s.db.transaction((tx) => sell(tx, s.till, set, saleShape.parse({ key: "offer-key-1", customerId: null, name: "", phone: "", lines: [{ variantId: shirt.v[0].id, qty: 2, note: "" }], pays: [{ mode: "cash", amount: 180000, ref: "" }], total: 180000, note: "", dueDay: "", transport: "", lr: "" })));
    const now = (await offerRows(s.db, s.a.id)).find((o) => o.id === live.id)!;
    expect(now).toMatchObject({ used: 1, given: 20000, sales: 180000 });
    await expect(s.db.transaction((tx) => removeOffer(tx, s.who, live.id))).rejects.toThrow("Pause it instead");
    expect((await scopeNames(s.db, s.a.id, [now.rule])).categories[shirts]).toBe("Shirts");
  });
  test("is only for the counters that were chosen", async () => {
    const o = (await make({ name: "Only counter 2", value: "20", "counters[]": [s.c2.id] })).offer;
    expect((await offersNow(s.db, s.a.id, day, s.c1.id)).some((x) => x.id === o.id)).toBe(false);
    expect((await offersNow(s.db, s.a.id, day, s.c2.id)).some((x) => x.id === o.id)).toBe(true);
    await s.db.transaction((tx) => removeOffer(tx, s.who, o.id));
  });
  test("starts in another branch, where the category has another number", async () => {
    await expect(make({ name: "Both", type: "category", value: "10", on: { ...all, by: "categories", categories: [belts] }, "branches[]": [s.b.id] })).rejects.toThrow("Market has none of these");
    expect((await offerRows(s.db, s.a.id)).some((o) => o.name === "Both")).toBe(false);
    const there = await ensureCategory(s.db, s.b.id, "Belts");
    const r = await make({ name: "Both", type: "category", value: "10", on: { ...all, by: "categories", categories: [belts] }, "branches[]": [s.b.id] });
    expect(r.also).toEqual(["Market"]);
    expect((await offerRows(s.db, s.b.id))[0].rule.categoryIds).toEqual([there]);
    await expect(make({ value: "10", "branches[]": [s.a.id] }, s.there)).rejects.toThrow("works in every branch");
  });
  test("tells which articles would sell below their cost", async () => {
    const o = (type: string, rule: LiveOffer["rule"]): LiveOffer => ({ id: 1, name: type, type, rule, perBill: 0, combine: false });
    expect(await lossesOf(s.db, s.a.id, o("percent", { value: 3000 }))).toEqual([]);
    expect(await lossesOf(s.db, s.a.id, o("percent", { value: 5000 }))).toMatchObject([{ name: "Oxford shirt", cost: 60000, gets: 50000 }]);
    // Buy 1 get 1: each piece brings half
    expect(await lossesOf(s.db, s.a.id, o("free", { buy: 1, get: 1 }))).toMatchObject([{ gets: 50000 }]);
    expect(await lossesOf(s.db, s.a.id, o("free", { buy: 2, get: 1 }))).toEqual([]);
    expect(await lossesOf(s.db, s.a.id, o("slabs", { how: "price", slabs: [{ qty: 3, value: 150000 }] }))).toMatchObject([{ gets: 50000 }]);
  });
});

describe("almost reached", () => {
  const line = (qty: number, categoryId = 1, rate = 100000): SaleLine => ({ productId: categoryId, categoryId, subcategoryId: null, qty, rate, offer: 0 });
  const near = (lines: SaleLine[], type: string, rule: LiveOffer["rule"], perBill = 0) => nearOffers(lines, lines.map((l) => l.qty * l.rate), [{ id: 1, name: "X", type, rule, perBill, combine: false }]).map(({ id: _i, name: _n, type: _t, ...x }) => x);
  test("a free piece that nobody has taken yet", () => {
    expect(near([line(2)], "free", { buy: 2, get: 1 })).toEqual([{ gift: true, pieces: 1 }]);
    expect(near([line(3)], "free", { buy: 2, get: 1 })).toEqual([]);
    expect(near([line(1)], "free", { buy: 2, get: 1 })).toEqual([]);
    expect(near([line(5)], "free", { buy: 2, get: 1 })).toEqual([{ gift: true, pieces: 1 }]);
    expect(near([line(5)], "free", { buy: 2, get: 1 }, 1)).toEqual([]);
    const belt = { buy: 2, get: 1, categoryIds: [1], freeCategoryIds: [2] };
    expect(near([line(2)], "free", belt)).toEqual([{ gift: true, pieces: 1 }]);
    expect(near([line(2), line(1, 2)], "free", belt)).toEqual([]);
    expect(near([line(1)], "free", belt)).toEqual([{ pieces: 1 }]);
  });
  test("one more piece, or some rupees more", () => {
    const three = { how: "price" as const, slabs: [{ qty: 3, value: 119900 }] };
    expect(near([line(2)], "slabs", three)).toEqual([{ pieces: 1 }]);
    expect(near([line(1)], "slabs", three)).toEqual([]);
    expect(near([line(5)], "slabs", three)).toEqual([{ pieces: 1 }]);
    expect(near([line(3)], "slabs", three)).toEqual([]);
    expect(near([line(2)], "slabs", { how: "percent", slabs: [{ qty: 3, value: 1000 }] })).toEqual([{ pieces: 1 }]);
    expect(near([line(3)], "min", { how: "rupees", value: 30000, min: 399900 })).toEqual([{ rupees: 99900 }]);
    expect(near([line(1)], "min", { how: "rupees", value: 30000, min: 399900 })).toEqual([]);
    expect(near([line(4)], "min", { how: "rupees", value: 30000, min: 399900 })).toEqual([]);
    expect(near([], "min", { how: "rupees", value: 30000, min: 399900 })).toEqual([]);
  });
});
