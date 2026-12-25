import { beforeAll, describe, expect, test } from "vitest";
import { addDays, today } from "@/lib/format";
import { standard, type Settings } from "@/lib/rules";
import { endShift, startShift } from "@/server/cash";
import { saveCustomer } from "@/server/customers";
import { jobs, markSeen, news, newsNow, seenKey, seenOf, waiting } from "@/server/news";
import { returnOnly, returnShape, saleShape, sell, type SaleSent } from "@/server/selling";
import { log } from "@/server/shared";
import { shop } from "./shop";

let s: Awaited<ReturnType<typeof shop>>, set: Settings, n = 0, shirt: Awaited<ReturnType<typeof s.product>>;
const day = today();
const bill = (x: Partial<SaleSent>, who = s.who) => s.db.transaction((tx) => sell(tx, who, set, saleShape.parse({ key: `news-key-${++n}`, kind: "retail", customerId: null, name: "", phone: "", lines: [], pays: [], total: 0, note: "", ...x })));
const names = async (branch = s.a.id, own = set) => (await news(s.db, branch, own)).map((x) => x.name);
const all = () => true;

beforeAll(async () => {
  s = await shop();
  set = structuredClone(standard);
  set.rules.needShift = false;
  shirt = await s.product("Oxford shirt", [["38", 2], ["40", 40]], 100000, 60000);
});

describe("what the notifications tell", () => {
  test("a quiet shop has none", async () => {
    // Making the product is not something to be told about
    expect(await names(s.b.id)).toEqual([]);
  });
  test("a size that is sold out, with the way to order it", async () => {
    const shift = await startShift(s.db, s.till, { opening: 100000, counterId: s.c1.id });
    await bill({ lines: [{ variantId: shirt.v[0].id, qty: 2, note: "" }], pays: [{ mode: "cash", amount: 200000, ref: "" }], total: 200000 }, s.till);
    const out = (await news(s.db, s.a.id, set)).find((x) => x.name.includes("is out"))!;
    expect(out).toMatchObject({ name: "Oxford shirt, Sky, 38 is out", group: "stock", href: "/stock/reorder" });
    expect(out.small).toContain("2 sold in 30 days");
    // And a drawer that does not fit
    await s.db.transaction((tx) => endShift(tx, s.till, { id: shift.id, counted: 295000, notes: {}, reason: "Change given twice" }));
    const short = (await news(s.db, s.a.id, set)).find((x) => x.name.startsWith("Shift"))!;
    expect(short.name).toBe("Shift 1 is ₹50 short");
    expect(short.small).toContain("Change given twice");
  });
  test("a big return, but not a small one", async () => {
    const b = await bill({ lines: [{ variantId: shirt.v[1].id, qty: 6, note: "" }], pays: [{ mode: "upi", amount: 600000, ref: "" }], total: 600000 });
    const l = await s.db.query.billLines.findFirst({ where: (x, { eq }) => eq(x.billId, b.id) });
    const back = (qty: number) => s.db.transaction((tx) => returnOnly(tx, s.who, set, returnShape.parse({ billId: b.id, lines: [{ lineId: l!.id, qty, good: true, reason: "Colour" }], rest: { how: "refund", mode: "upi", ref: "" } })));
    await back(1);
    const some = async () => (await names()).filter((x) => x.startsWith("A return"));
    expect(await some()).toEqual(set.rules.maxReturn <= 100000 ? ["A return of ₹1,000"] : []);
    await back(5);
    expect((await some())[0]).toBe("A return of ₹5,000");
  });
  test("only what is switched on in the settings", async () => {
    const quiet = structuredClone(set);
    for (const k of Object.keys(quiet.tell) as (keyof typeof quiet.tell)[]) quiet.tell[k] = false;
    expect(await names(s.a.id, quiet)).toEqual([]);
    const every = structuredClone(set);
    every.tell.bills = true;
    expect((await names(s.a.id, every)).filter((x) => x.startsWith("Bill"))).toHaveLength(2);
    expect((await names()).filter((x) => x.startsWith("Bill"))).toHaveLength(0);
  });
  test("another branch hears nothing of it", async () => {
    expect(await names(s.b.id)).toEqual([]);
  });
  test("a customer who pays late", async () => {
    const c = await saveCustomer(s.db, s.who, { kind: "retail", name: "Late Person", phone: "9000000055", limit: 500000 });
    await bill({ customerId: c.id, lines: [{ variantId: shirt.v[1].id, qty: 1, note: "" }], pays: [{ mode: "credit", amount: 100000, ref: "" }], total: 100000, dueDay: addDays(day, -2) });
    expect(await names()).toContain("Late Person is late");
    expect((await jobs(s.db, s.who, set, all)).find((j) => j.name === "1 customer pays late")).toMatchObject({ small: "₹1,000 is open", act: "Remind" });
  });
});

describe("the number beside the word", () => {
  test("own actions do not count, seen ones do not either", async () => {
    const other = { ...s.till, branchId: s.a.id };
    await log(s.db, s.who, "Changed the shop settings");
    const list = await news(s.db, s.a.id, set);
    newsNow(s.a.id, list);
    const look = (who: { id: number; role: string; branchId: number }) => waiting(s.db, who, set, { news: true }).then((x) => x.news);
    const mine = await look(s.who), theirs = await look(other);
    expect(theirs).toBeGreaterThan(mine);
    expect(theirs).toBe(list.filter((x) => x.by !== other.id).length);
    await markSeen(s.db, other, list.map((x) => x.key));
    expect(await look(other)).toBe(0);
    // What one person has seen is still new for the other
    expect(await look(s.who)).toBe(mine);
    expect((await seenOf(s.db, other.id, [seenKey(s.a.id, list[0].key), seenKey(s.b.id, list[0].key)])).size).toBe(1);
  });
  test("whoever may not see the notifications gets no number", async () => {
    expect(await waiting(s.db, s.who, set, { news: false })).toEqual({ news: 0 });
  });
});

describe("what waits on the dashboard", () => {
  test("a drawer to check and a birthday", async () => {
    await saveCustomer(s.db, s.who, { kind: "retail", name: "Birthday Person", phone: "9000000056", birthday: `1990-${day.slice(5)}` });
    // Wishes are only offered when the shop has switched them on
    expect((await jobs(s.db, s.who, set, all)).some((j) => j.name.includes("birthday"))).toBe(false);
    const wishing = structuredClone(set);
    wishing.whatsapp.birthday = true;
    const list = await jobs(s.db, s.who, wishing, all), has = (x: string) => list.some((j) => j.name === x);
    expect(has("Shift 1 is ₹50 short")).toBe(true);
    expect(has("Birthday Person has a birthday")).toBe(true);
    expect(await jobs(s.db, s.there, set, all)).toEqual([]);
  });
});
