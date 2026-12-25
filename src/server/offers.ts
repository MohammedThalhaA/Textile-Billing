import { and, asc, eq, gt, gte, inArray, lte, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import type { OfferRule } from "@/db/schema";
import { cutOf, type LiveOffer } from "@/lib/bill";
import { day, oneOf, paise, someId, text, whole, yes, z } from "@/lib/fields";
import { rs, toPaise, today } from "@/lib/format";
import { kindList, stateOf, type OfferState } from "@/lib/offers";
import { Stop } from "@/lib/stop";
import { log } from "./shared";

/** Offers that run on this day at this counter */
export async function offersNow(db: DB, branchId: number, day: string, counterId: number | null): Promise<LiveOffer[]> {
  const list = await db.select().from(t.offers).where(and(eq(t.offers.branchId, branchId), eq(t.offers.status, "on"), lte(t.offers.from, day), gte(t.offers.to, day))).orderBy(asc(t.offers.id));
  return list.filter((o) => !o.counterIds.length || (counterId !== null && o.counterIds.includes(counterId))).map(({ id, name, type, rule, perBill, combine }) => ({ id, name, type, rule, perBill, combine }));
}

/* ---------- Making one ---------- */
const json = <T extends z.ZodType>(shape: T, none: unknown) => z.preprocess((v) => { try { return v ? JSON.parse(String(v)) : none; } catch { return none; } }, shape);
const ids = z.array(z.number().int().positive()).max(200);
const scope = json(z.object({ by: z.enum(["all", "categories", "products"]), categories: ids, products: ids }), { by: "all", categories: [], products: [] });
const list = z.preprocess((v) => [v ?? []].flat().map(Number).filter(Boolean), ids);
export const offerShape = z.object({
  id: someId, name: text("Name", { need: true, max: 60 }), description: text("Description", { max: 200 }), type: oneOf(kindList, "the kind of offer"),
  value: text("How much", { max: 20 }), how: z.enum(["percent", "rupees"]).default("percent"), buy: whole("Buy", { max: 100 }), get: whole("Get", { max: 100 }), min: paise("The amount of the bill"), max: paise("Never more than"),
  slabHow: z.enum(["price", "percent"]).default("price"), slabs: json(z.array(z.object({ qty: z.string().max(5), value: z.string().max(12) })).max(8), []),
  on: scope, gift: scope, from: day("The first day"), to: day("The last day"), perBill: whole("Most per bill", { max: 1000 }), combine: yes,
  "counters[]": list, "branches[]": list, draft: yes,
});
export type OfferIn = z.output<typeof offerShape>;

/** Turns what was typed into the rule that the counter works with */
export function ruleOf(x: OfferIn): OfferRule {
  const percent = (v: string, field = "value") => {
    const n = Math.round(Number(v.replace("%", "").trim()) * 100);
    if (!v || !Number.isFinite(n) || n <= 0 || n > 10000) throw new Stop("Write how many percent come off, from 1 to 100.", { field });
    return n;
  };
  const rupees = (v: string, field = "value") => {
    const n = toPaise(v);
    if (!n || n <= 0) throw new Stop("Write how many rupees.", { field });
    return n;
  };
  const off = (): OfferRule => (x.how === "percent" ? { how: "percent", value: percent(x.value) } : { how: "rupees", value: rupees(x.value) });
  const where = (need?: "categories" | "products"): OfferRule => {
    const by = need ?? x.on.by;
    if (by === "all") return {};
    if (!x.on[by].length) throw new Stop(by === "categories" ? "Choose at least one category." : "Choose at least one product.", { field: "on" });
    return by === "categories" ? { categoryIds: x.on.categories } : { productIds: x.on.products };
  };
  const max: OfferRule = x.max ? { max: x.max } : {};
  switch (x.type) {
    case "percent": return { value: percent(x.value), ...max };
    case "category": return { value: percent(x.value), ...where("categories"), ...max };
    case "product": return { value: percent(x.value), ...where("products"), ...max };
    case "amount": return { value: rupees(x.value), ...where(), ...max };
    case "free": case "cheaper": {
      if (x.buy < 1) throw new Stop("Write how many pieces the customer has to buy.", { field: "buy" });
      if (x.get < 1) throw new Stop("Write how many pieces get the offer.", { field: "get" });
      const g = x.gift, gift: OfferRule = g.by === "all" ? {} : g.by === "categories" ? { freeCategoryIds: g.categories } : { freeProductIds: g.products };
      if (g.by !== "all" && !g[g.by].length) throw new Stop("Choose what is free or cheaper.", { field: "gift" });
      return { buy: x.buy, get: x.get, ...(x.type === "cheaper" ? { value: percent(x.value) } : {}), ...where(), ...gift, ...max };
    }
    case "slabs": {
      const slabs = x.slabs.filter((s) => s.qty.trim() || s.value.trim()).map((s) => {
        const qty = Number(s.qty);
        if (!Number.isInteger(qty) || qty < 1) throw new Stop("Write the number of pieces in each row.", { field: "slabs" });
        return { qty, value: x.slabHow === "price" ? rupees(s.value, "slabs") : percent(s.value, "slabs") };
      });
      if (!slabs.length) throw new Stop("Write at least one row, such as 3 pieces for ₹1,199.", { field: "slabs" });
      if (new Set(slabs.map((s) => s.qty)).size !== slabs.length) throw new Stop("The same number of pieces is there twice.", { field: "slabs" });
      return { how: x.slabHow, slabs: slabs.sort((a, b) => a.qty - b.qty), ...where(), ...max };
    }
    case "min":
      if (!x.min) throw new Stop("Write from which amount on it counts.", { field: "min" });
      { const o = off(); if (o.how === "rupees" && o.value! >= x.min) throw new Stop("This takes off more than the bill.", { field: "value" }); return { ...o, min: x.min, ...where(), ...max }; }
    case "bill": return { ...off(), ...max };
  }
}

type Who = { id: number; branchId: number };
export async function saveOffer(tx: Tx, who: Who, x: OfferIn) {
  const rule = ruleOf(x), o = t.offers;
  if (x.to < x.from) throw new Stop("The last day comes before the first day.", { field: "to" });
  const row = { name: x.name, description: x.description, type: x.type, rule, from: x.from, to: x.to, counterIds: x["counters[]"], perBill: x.perBill, combine: x.combine };
  if (x.id) {
    const [old] = await tx.select().from(o).where(and(eq(o.id, x.id), eq(o.branchId, who.branchId))).for("update");
    if (!old) throw new Stop("This offer is not there any more.");
    const [saved] = await tx.update(o).set({ ...row, status: x.draft ? "draft" : old.status === "draft" ? "on" : old.status }).where(eq(o.id, old.id)).returning();
    await log(tx, who, "Changed an offer", saved.name);
    return { offer: saved, also: [] as string[] };
  }
  if (x.to < today()) throw new Stop("The last day is over already.", { field: "to" });
  const [saved] = await tx.insert(o).values({ ...row, branchId: who.branchId, userId: who.id, status: x.draft ? "draft" : "on" }).returning();
  await log(tx, who, "Made an offer", saved.name);
  const also: string[] = [];
  if (x["branches[]"].length) {
    const [me] = await tx.select({ branchId: t.users.branchId }).from(t.users).where(eq(t.users.id, who.id));
    if (me?.branchId) throw new Stop("Only somebody who works in every branch can start an offer in the others.");
    for (const b of await tx.select().from(t.branches).where(and(inArray(t.branches.id, x["branches[]"]), eq(t.branches.active, true)))) {
      if (b.id === who.branchId) continue;
      const there = await elsewhere(tx, who.branchId, b.id, rule);
      if (!there) throw new Stop(`${b.name} has none of these categories or products. Take the branch out, or make them there first.`, { field: "branches[]" });
      await tx.insert(o).values({ ...row, rule: there, counterIds: [], branchId: b.id, userId: who.id, status: x.draft ? "draft" : "on" });
      also.push(b.name);
    }
  }
  return { offer: saved, also };
}
/** Every branch has its own list. The same category is found by its name, the same product by its article number. */
async function elsewhere(tx: Tx, from: number, to: number, r: OfferRule): Promise<OfferRule | null> {
  const out: OfferRule = { ...r }, c = t.categories, p = t.products;
  for (const key of ["categoryIds", "freeCategoryIds"] as const) {
    if (!r[key]?.length) continue;
    const all = await tx.select().from(c).where(inArray(c.branchId, [from, to]));
    const path = (x: typeof all[number]) => `${all.find((a) => a.id === x.parentId)?.name ?? ""}/${x.name}`.toLowerCase();
    const names = all.filter((x) => r[key]!.includes(x.id)).map(path);
    out[key] = all.filter((x) => x.branchId === to && names.includes(path(x))).map((x) => x.id);
    if (!out[key]!.length) return null;
  }
  for (const key of ["productIds", "freeProductIds"] as const) {
    if (!r[key]?.length) continue;
    const mine = await tx.select({ code: sql<string>`lower(${p.code})` }).from(p).where(and(eq(p.branchId, from), inArray(p.id, r[key]!)));
    const found = mine.length ? await tx.select({ id: p.id }).from(p).where(and(eq(p.branchId, to), inArray(sql`lower(${p.code})`, mine.map((m) => m.code)))) : [];
    out[key] = found.map((x) => x.id);
    if (!found.length) return null;
  }
  return out;
}

const mine = async (tx: Tx, who: Who, id: number) => {
  const [o] = await tx.select().from(t.offers).where(and(eq(t.offers.id, id), eq(t.offers.branchId, who.branchId))).for("update");
  if (!o) throw new Stop("This offer is not there any more.");
  return o;
};
/** Stops an offer for now, or lets it go on */
export async function pauseOffer(tx: Tx, who: Who, id: number) {
  const o = await mine(tx, who, id), status = o.status === "on" ? ("paused" as const) : ("on" as const);
  if (status === "on" && o.to < today()) throw new Stop("This offer is over. Give it a new last day first.");
  await tx.update(t.offers).set({ status }).where(eq(t.offers.id, o.id));
  await log(tx, who, status === "on" ? "Started an offer" : "Paused an offer", o.name);
  return { ...o, status };
}
/** Only an offer that was never used can go. The others stay, because bills carry their names. */
export async function removeOffer(tx: Tx, who: Who, id: number) {
  const o = await mine(tx, who, id);
  const [used] = await tx.select({ id: t.offerUses.id }).from(t.offerUses).where(eq(t.offerUses.offerId, o.id)).limit(1);
  if (used) throw new Stop("This offer is on bills already. Pause it instead.");
  await tx.delete(t.offers).where(eq(t.offers.id, o.id));
  await log(tx, who, "Deleted an offer", o.name);
  return o;
}

/* ---------- Reading ---------- */
export type OfferRow = typeof t.offers.$inferSelect & { state: OfferState; used: number; given: number; sales: number };
const order: OfferState[] = ["active", "planned", "paused", "draft", "over"];
export async function offerRows(db: DB, branchId: number): Promise<OfferRow[]> {
  const o = t.offers, n = (part: ReturnType<typeof sql>) => sql<number>`(${part})::float8`.mapWith(Number);
  const rows = await db.select({
    offer: o, used: n(sql`select count(*) from offer_uses u where u.offer_id = offers.id`), given: n(sql`select coalesce(sum(u.amount), 0) from offer_uses u where u.offer_id = offers.id`),
    sales: n(sql`select coalesce(sum(b.total), 0) from offer_uses u join bills b on b.id = u.bill_id where u.offer_id = offers.id`),
  }).from(o).where(eq(o.branchId, branchId));
  const now = today();
  return rows.map(({ offer, ...r }) => ({ ...offer, ...r, state: stateOf(offer, now) })).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.from.localeCompare(a.from) || b.id - a.id);
}
export type Names = { categories: Record<number, string>; products: Record<number, string> };
/** The names behind the numbers in the rules */
export async function scopeNames(db: DB, branchId: number, rules: OfferRule[]): Promise<Names> {
  const c = await db.select().from(t.categories).where(eq(t.categories.branchId, branchId));
  const need = [...new Set(rules.flatMap((r) => [...(r.productIds ?? []), ...(r.freeProductIds ?? [])]))];
  const p = need.length ? await db.select({ id: t.products.id, name: t.products.name }).from(t.products).where(and(eq(t.products.branchId, branchId), inArray(t.products.id, need))) : [];
  return {
    categories: Object.fromEntries(c.map((x) => [x.id, x.parentId ? `${x.name} (${c.find((a) => a.id === x.parentId)?.name ?? ""})` : x.name])),
    products: Object.fromEntries(p.map((x) => [x.id, x.name])),
  };
}
export type Loss = { id: number; name: string; code: string; cost: number; gets: number };
/** Articles that this offer would sell for less than they cost */
export async function lossesOf(db: DB, branchId: number, o: LiveOffer): Promise<Loss[]> {
  const r = o.rule, v = t.variants, p = t.products;
  if (r.freeCategoryIds?.length || r.freeProductIds?.length) return [];
  const rows = await db.select({ id: p.id, name: p.name, code: p.code, categoryId: p.categoryId, subcategoryId: p.subcategoryId, offer: p.offer, price: v.price, cost: v.cost }).from(v).innerJoin(p, eq(p.id, v.productId))
    .where(and(eq(v.branchId, branchId), eq(v.active, true), eq(p.active, true), gt(v.cost, 0), gt(v.price, 0)));
  const out = new Map<number, Loss>();
  for (const x of rows) {
    if (out.has(x.id)) continue;
    // As many pieces as it needs for the offer to count
    const qty = o.type === "free" || o.type === "cheaper" ? (r.buy ?? 1) + (r.get ?? 1) : o.type === "slabs" ? Math.max(1, ...(r.slabs ?? []).map((s) => s.qty)) : o.type === "min" ? Math.max(1, Math.ceil((r.min ?? 0) / x.price)) : 1;
    const net = qty * x.price - Math.round((qty * x.price * x.offer) / 10000);
    const [cut] = cutOf({ ...o, perBill: 0 }, [{ productId: x.id, categoryId: x.categoryId, subcategoryId: x.subcategoryId, qty, rate: x.price, offer: x.offer }], [net]);
    if (cut && net - cut < x.cost * qty) out.set(x.id, { id: x.id, name: x.name, code: x.code, cost: x.cost, gets: Math.round((net - cut) / qty) });
  }
  return [...out.values()].sort((a, b) => a.gets - a.cost - (b.gets - b.cost));
}
export const lossWords = (l: Loss[]) => l.slice(0, 3).map((x) => `${x.name} (costs ${rs(x.cost)}, sold for ${rs(x.gets)})`).join(", ") + (l.length > 3 ? ` and ${l.length - 3} more` : "");
