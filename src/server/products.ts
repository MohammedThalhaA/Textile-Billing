import { and, asc, count, eq, inArray, ne, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { many, rs } from "@/lib/format";
import { askWay, samePrice, type Way } from "@/lib/prices";
import { Stop } from "@/lib/stop";
import { guessArt } from "@/ui/art";
import { log, moveStock, nextNo } from "./shared";

type Who = { id: number; branchId: number };

/* ---------- Categories: main and sub, never deeper ---------- */
export async function saveCategory(tx: Tx, who: Who, x: { id: number | null; name: string; parentId: number | null; description: string; active: boolean }) {
  if (x.parentId) {
    const [p] = await tx.select().from(t.categories).where(and(eq(t.categories.id, x.parentId), eq(t.categories.branchId, who.branchId)));
    if (!p) throw new Stop("Choose the main category again.");
    if (p.parentId) throw new Stop("Only two steps are possible: main and sub.");
    if (x.id === x.parentId) throw new Stop("A category cannot belong to itself.");
  }
  const { id, ...row } = x;
  if (!id) return (await tx.insert(t.categories).values({ ...row, branchId: who.branchId }).returning())[0];
  const [old] = await tx.select().from(t.categories).where(and(eq(t.categories.id, id), eq(t.categories.branchId, who.branchId)));
  if (!old) throw new Stop("This category is not there any more.");
  if (row.parentId && !old.parentId) {
    const [k] = await tx.select({ n: count() }).from(t.categories).where(eq(t.categories.parentId, id));
    if (k.n) throw new Stop("This category has subcategories, so it has to stay a main category.");
  }
  const [saved] = await tx.update(t.categories).set(row).where(eq(t.categories.id, id)).returning();
  // Products follow when a subcategory moves to another main category
  if (old.parentId && row.parentId && old.parentId !== row.parentId) await tx.update(t.products).set({ categoryId: row.parentId }).where(eq(t.products.subcategoryId, id));
  return saved;
}
export async function removeCategory(tx: Tx, who: Who, id: number) {
  const [k] = await tx.select({ n: count() }).from(t.categories).where(eq(t.categories.parentId, id));
  if (k.n) throw new Stop("Remove its subcategories first.");
  const [p] = await tx.select({ n: count() }).from(t.products).where(sql`${t.products.categoryId} = ${id} or ${t.products.subcategoryId} = ${id}`);
  if (p.n) throw new Stop(`${many(p.n, "product")} ${p.n === 1 ? "is" : "are"} in this category. Move ${p.n === 1 ? "it" : "them"} first, or switch the category off.`);
  const [gone] = await tx.delete(t.categories).where(and(eq(t.categories.id, id), eq(t.categories.branchId, who.branchId))).returning();
  if (!gone) throw new Stop("This category is not there any more.");
  await log(tx, who, "Deleted a category", gone.name);
}
export const categoryList = (db: DB, branchId: number) => db.select().from(t.categories).where(eq(t.categories.branchId, branchId)).orderBy(asc(t.categories.name));
/** Finds "Shirts" and "Formal", or makes them */
export async function ensureCategory(tx: Tx, branchId: number, name: string, parentId: number | null = null): Promise<number> {
  const same = and(eq(t.categories.branchId, branchId), sql`coalesce(${t.categories.parentId}, 0) = ${parentId ?? 0}`, sql`lower(${t.categories.name}) = ${name.trim().toLowerCase()}`);
  const [there] = await tx.select({ id: t.categories.id }).from(t.categories).where(same);
  if (there) return there.id;
  return (await tx.insert(t.categories).values({ branchId, name: name.trim(), parentId }).returning({ id: t.categories.id }))[0].id;
}

/* ---------- Numbers that the software gives by itself ---------- */
export async function newCode(tx: Tx, branchId: number, name: string) {
  const letters = name.normalize("NFKD").toUpperCase().match(/\b[A-Z]/g)?.slice(0, 2).join("") || "A";
  for (;;) {
    const code = `${letters}-${String(await nextNo(tx, branchId, "article")).padStart(3, "0")}`;
    const [there] = await tx.select({ id: t.products.id }).from(t.products).where(and(eq(t.products.branchId, branchId), sql`lower(${t.products.code}) = ${code.toLowerCase()}`));
    if (!there) return code;
  }
}
/** 10 digits: 2, the branch, a running number. So no code of one branch is ever the code of another. */
export async function newBarcodes(tx: Tx, branchId: number, n: number): Promise<string[]> {
  if (!n) return [];
  const [r] = await tx.insert(t.series).values({ branchId, kind: "barcode", next: n + 1 }).onConflictDoUpdate({ target: [t.series.branchId, t.series.kind], set: { next: sql`${t.series.next} + ${n}` } }).returning({ next: t.series.next });
  return Array.from({ length: n }, (_, i) => `2${String(branchId).padStart(2, "0")}${String(r.next - n + i).padStart(7, "0")}`);
}
const short = (colour: string) => colour.normalize("NFKD").toUpperCase().replace(/[^A-Z0-9 ]/g, "").split(/\s+/).map((w) => w.slice(0, 2)).join("").slice(0, 4);
export function skuOf(code: string, colour: string, size: string, taken: Set<string>) {
  const base = [code, short(colour), size.toUpperCase().replace(/\s+/g, "")].filter(Boolean).join("-");
  let sku = base;
  for (let i = 2; taken.has(sku.toLowerCase()); i++) sku = `${base}-${i}`;
  taken.add(sku.toLowerCase());
  return sku;
}

/* ---------- Products ---------- */
export type VariantIn = { id?: number | null; size: string; colour: string; sku: string; barcode: string; cost: number; price: number; mrp: number; wholesale: number; reorder: number; opening: number };
export type ProductIn = {
  id?: number | null; name: string; code: string; categoryId: number; subcategoryId: number | null; brand: string; fabric: string; pattern: string; fit: string; unit: string; description: string;
  offer: number; supplierId: number | null; photoId?: number | null; bought?: string | null; active?: boolean; variants: VariantIn[];
};
export async function saveProduct(tx: Tx, who: Who, x: ProductIn) {
  if (!x.variants.length) throw new Stop("Add at least one size.");
  const former = new Set(x.id ? (await tx.select({ id: t.variants.id }).from(t.variants).where(and(eq(t.variants.productId, x.id), eq(t.variants.old, true)))).map((v) => v.id) : []);
  const seen = new Set<string>(), keyOf = (v: VariantIn) => `${v.size}|${v.colour}`.toLowerCase();
  x.variants.forEach((v, i) => {
    const what = [v.colour, v.size].filter(Boolean).join(" ") || "This row";
    // Pieces of a former price stand beside the size of today
    if (!v.id || !former.has(v.id)) {
      if (seen.has(keyOf(v))) throw new Stop(`${what} is there twice.`);
      seen.add(keyOf(v));
    }
    if (v.price <= 0) throw new Stop(`${what}: the selling price is missing.`, { field: `price.${i}` });
    if (v.mrp && v.mrp < v.price) throw new Stop(`${what}: the MRP is lower than the selling price.`, { field: `mrp.${i}` });
  });
  const [cat] = await tx.select().from(t.categories).where(and(eq(t.categories.id, x.categoryId), eq(t.categories.branchId, who.branchId)));
  if (!cat || cat.parentId) throw new Stop("Choose the category.", { field: "categoryId" });
  if (x.subcategoryId) {
    const [s] = await tx.select().from(t.categories).where(and(eq(t.categories.id, x.subcategoryId), eq(t.categories.parentId, cat.id)));
    if (!s) x.subcategoryId = null;
  }
  const [old] = x.id ? await tx.select().from(t.products).where(and(eq(t.products.id, x.id), eq(t.products.branchId, who.branchId))) : [];
  if (x.id && !old) throw new Stop("This product is not there any more.");
  const code = x.code.trim() || old?.code || (await newCode(tx, who.branchId, x.name));
  const row = {
    name: x.name, code, categoryId: x.categoryId, subcategoryId: x.subcategoryId, brand: x.brand, fabric: x.fabric, pattern: x.pattern, fit: x.fit, unit: x.unit, description: x.description, offer: x.offer,
    supplierId: x.supplierId, bought: x.bought ?? old?.bought ?? null, active: x.active ?? old?.active ?? true, art: guessArt(`${x.name} ${cat.name}`, x.variants[0].colour), ...(x.photoId ? { photoId: x.photoId } : {}),
  };
  const [p] = old ? await tx.update(t.products).set(row).where(eq(t.products.id, old.id)).returning() : await tx.insert(t.products).values({ ...row, branchId: who.branchId }).returning();

  const now = old ? await tx.select().from(t.variants).where(eq(t.variants.productId, p.id)) : [];
  const keep = new Set(x.variants.map((v) => v.id).filter(Boolean));
  for (const v of now.filter((v) => !keep.has(v.id))) {
    if (v.stock !== 0) throw new Stop(`${[v.colour, v.size].filter(Boolean).join(" ")} still has ${v.stock} in stock and cannot be taken out.`);
    const [m] = await tx.select({ n: count() }).from(t.moves).where(eq(t.moves.variantId, v.id));
    // What was once sold stays for the old bills, but nobody sees it at the counter
    if (m.n) await tx.update(t.variants).set({ active: false }).where(eq(t.variants.id, v.id));
    else await tx.delete(t.variants).where(eq(t.variants.id, v.id));
  }
  const others = await tx.select({ sku: t.variants.sku }).from(t.variants).where(and(eq(t.variants.branchId, who.branchId), sql`lower(${t.variants.sku}) like ${code.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%"}`));
  const taken = new Set(others.map((o) => o.sku.toLowerCase()));
  const codes = await newBarcodes(tx, who.branchId, x.variants.filter((v) => !v.barcode).length);
  const opening: { variantId: number; qty: number; cost: number }[] = [];
  for (const [i, v] of x.variants.entries()) {
    const was = now.find((n) => n.id === v.id);
    if (v.id && !was) throw new Stop("One of the sizes belongs to another product.");
    const vals = { size: v.size, colour: v.colour, cost: v.cost, price: v.price, mrp: v.mrp || v.price, wholesale: v.wholesale, reorder: v.reorder, sort: i, old: !!was?.old && seen.has(keyOf(v)), active: !was?.old || was.stock !== 0, ...(was && was.cost !== v.cost ? { rate: 0 } : {}), sku: v.sku || was?.sku || skuOf(code, v.colour, v.size, taken), barcode: v.barcode || was?.barcode || codes.shift()! };
    if (was) await tx.update(t.variants).set(vals).where(eq(t.variants.id, was.id));
    else {
      const [made] = await tx.insert(t.variants).values({ ...vals, branchId: who.branchId, productId: p.id }).returning({ id: t.variants.id });
      if (v.opening) opening.push({ variantId: made.id, qty: v.opening, cost: v.cost });
    }
  }
  if (opening.length) await moveStock(tx, who, who.branchId, { kind: "opening", ref: "Opening stock" }, opening);
  await log(tx, who, old ? "Changed a product" : "Added a product", `${p.name}, ${p.code}`);
  // Other prices are written down with the old one, so that the owner sees them
  const other = x.variants.flatMap((v) => { const was = now.find((n) => n.id === v.id); return was && was.price && was.price !== v.price ? [{ size: [v.colour, v.size].filter(Boolean).join(" "), was: was.price, price: v.price }] : []; });
  if (other.length) {
    const ways = [...new Set(other.map((o) => `${rs(o.was)} to ${rs(o.price)}`))], all = other.length === now.filter((n) => keep.has(n.id)).length;
    await log(tx, who, "Changed a price", `${p.name}, ${p.code}`, `${ways.slice(0, 3).join(", ")}${all ? ways.length > 1 ? "" : ", all sizes" : `, ${other.slice(0, 6).map((o) => o.size).filter(Boolean).join(", ")}`}`);
  }
  return p;
}

/** One more size of a product that is there already */
export async function addSize(tx: Tx, who: Who, productId: number, v: { size: string; colour: string; cost: number; price: number; mrp: number; wholesale: number; reorder: number }) {
  const [p] = await tx.select().from(t.products).where(and(eq(t.products.id, productId), eq(t.products.branchId, who.branchId)));
  if (!p) throw new Stop("This product is not there any more.");
  const others = await tx.select({ sku: t.variants.sku, sort: t.variants.sort, productId: t.variants.productId }).from(t.variants).where(and(eq(t.variants.branchId, who.branchId), sql`lower(${t.variants.sku}) like ${p.code.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%"}`));
  const [barcode] = await newBarcodes(tx, who.branchId, 1);
  const [made] = await tx.insert(t.variants).values({ ...v, mrp: v.mrp || v.price, branchId: who.branchId, productId, sort: Math.max(-1, ...others.filter((o) => o.productId === productId).map((o) => o.sort)) + 1, sku: skuOf(p.code, v.colour, v.size, new Set(others.map((o) => o.sku.toLowerCase()))), barcode }).returning();
  return made;
}

/** Sizes that a bill has and the product does not have yet. Prices are taken from its other sizes. */
export async function addSizes(tx: Tx, who: Who, productId: number, colour: string, sizes: string[], cost = 0) {
  const all = await tx.select().from(t.variants).where(and(eq(t.variants.productId, productId), eq(t.variants.branchId, who.branchId))).orderBy(asc(t.variants.old), asc(t.variants.sort));
  const near = (v: (typeof all)[number]) => v.colour.toLowerCase() === colour.toLowerCase(), base = all.find((v) => near(v) && v.active) ?? all.find((v) => v.active) ?? all[0];
  if (!base) throw new Stop("This product is not there any more.");
  const hue = all.find(near)?.colour ?? colour;
  for (const size of [...new Set(sizes)].slice(0, 40)) {
    const same = all.filter((v) => near(v) && v.size.toLowerCase() === size.toLowerCase()), was = same.find((v) => v.active && !v.old) ?? same[0];
    // A size that was taken out before comes back
    if (was) { if (!was.active || was.old) await tx.update(t.variants).set({ active: true, old: false }).where(eq(t.variants.id, was.id)); continue; }
    await addSize(tx, who, productId, { size, colour: hue, cost: cost || base.cost, price: base.price, mrp: base.mrp, wholesale: base.wholesale, reorder: base.reorder });
  }
  return hue;
}

/* ---------- One size at more than one price ---------- */
type Lot = typeof t.variants.$inferSelect;
/** Every row of the same article, size and colour, the first one first. They stay locked until everything is saved. */
const lotsOf = (tx: Tx, v: Pick<Lot, "productId" | "size" | "colour">): Promise<Lot[]> =>
  tx.select().from(t.variants).where(and(eq(t.variants.productId, v.productId), sql`lower(${t.variants.size}) = ${v.size.toLowerCase()}`, sql`lower(${t.variants.colour}) = ${v.colour.toLowerCase()}`)).orderBy(asc(t.variants.id)).for("update");
/** This row stands for the size from now on. The one that did so until now is what is left of a former price. */
async function putFirst(tx: Tx, lots: Lot[], id: number) {
  const was = lots.find((l) => !l.old && l.active && l.id !== id);
  if (was) await tx.update(t.variants).set({ old: true, reorder: 0, ordered: 0, orderedOn: null, active: sql`${t.variants.stock} <> 0` }).where(eq(t.variants.id, was.id));
  await tx.update(t.variants).set({ old: false, active: true, ...(was ? { reorder: was.reorder, ordered: was.ordered, orderedOn: was.orderedOn } : {}) }).where(eq(t.variants.id, id));
}
export type Deal = { rate: number; cost: number; price: number; mrp?: number; wholesale?: number };
/**
 * Where the pieces of a delivery go. At the price of pieces that are here they join them. At another price they get a row, and so
 * a barcode, of their own, or all pieces get the new price: that is for the shop to say. coming = what this paper has brought so far.
 */
export async function lotFor(tx: Tx, who: Who, variantId: number, x: Deal, coming: Map<number, number>, way: Way): Promise<{ id: number; fresh: boolean }> {
  const [v] = await tx.select().from(t.variants).where(and(eq(t.variants.id, variantId), eq(t.variants.branchId, who.branchId)));
  if (!v) throw new Stop("One of the products is not there any more. Please search it again.");
  const lots = (await lotsOf(tx, v)).filter((l) => l.old || l.active || l.id === v.id), here = (l: Lot) => l.stock + (coming.get(l.id) ?? 0);
  const now = lots.find((l) => !l.old && l.active) ?? lots.find((l) => l.id === v.id)!;
  // A barcode of long ago, with no piece left, comes back only where every price has its own
  const same = [now, ...lots.filter((l) => l !== now && (way === "own" || here(l) !== 0)).reverse()].find((l) => samePrice(l, x));
  if (!same && way === "ask" && lots.some((l) => here(l) > 0)) throw new Stop(askWay, { ask: "prices" });
  const next = (l: Lot) => ({ cost: x.cost || l.cost, rate: x.rate || l.rate, price: x.price, mrp: Math.max(x.mrp || l.mrp, x.price), wholesale: x.wholesale || l.wholesale });
  const at = same ?? (way === "own" && here(now) > 0 ? null : now);
  if (at) {
    await tx.update(t.variants).set(next(at)).where(eq(t.variants.id, at.id));
    if (!same && way === "all") for (const l of lots) if (l !== at && here(l) > 0) await tx.update(t.variants).set(next(l)).where(eq(t.variants.id, l.id));
    await putFirst(tx, lots, at.id);
    return { id: at.id, fresh: false };
  }
  const [p] = await tx.select({ code: t.products.code }).from(t.products).where(eq(t.products.id, now.productId));
  const taken = await tx.select({ sku: t.variants.sku }).from(t.variants).where(and(eq(t.variants.branchId, who.branchId), sql`lower(${t.variants.sku}) like ${p.code.toLowerCase().replace(/[%_\\]/g, "\\$&") + "%"}`));
  const [barcode] = await newBarcodes(tx, who.branchId, 1);
  const [made] = await tx.insert(t.variants).values({ branchId: who.branchId, productId: now.productId, size: now.size, colour: now.colour, sort: now.sort, wholesaleMin: now.wholesaleMin, ...next(now), barcode, sku: skuOf(p.code, now.colour, now.size, new Set(taken.map((o) => o.sku.toLowerCase()))) }).returning({ id: t.variants.id });
  await putFirst(tx, lots, made.id);
  return { id: made.id, fresh: true };
}
/** A paper was taken back. Where a price came in only with it, the pieces of the price before stand for the size again. */
export async function stepBack(tx: Tx, ids: number[]) {
  if (!ids.length) return;
  const empty = await tx.select().from(t.variants).where(and(inArray(t.variants.id, ids), eq(t.variants.old, false), eq(t.variants.stock, 0), sql`not exists (select 1 from moves m where m.variant_id = variants.id and m.kind not in ('purchase', 'cancel', 'import', 'undo'))`));
  for (const v of empty) {
    const lots = await lotsOf(tx, v), before = lots.filter((l) => l.old && l.stock !== 0).at(-1);
    if (before) await putFirst(tx, lots, before.id);
  }
}

export async function removeProduct(tx: Tx, who: Who, id: number) {
  const [p] = await tx.select().from(t.products).where(and(eq(t.products.id, id), eq(t.products.branchId, who.branchId)));
  if (!p) throw new Stop("This product is not there any more.");
  const [m] = await tx.select({ n: count() }).from(t.moves).innerJoin(t.variants, eq(t.variants.id, t.moves.variantId)).where(eq(t.variants.productId, id));
  if (m.n) throw new Stop("This product has a history of stock and bills. Switch it off instead of deleting it.");
  await tx.delete(t.products).where(eq(t.products.id, id));
  await log(tx, who, "Deleted a product", `${p.name}, ${p.code}`);
}
export async function switchProduct(tx: Tx, who: Who, id: number, active: boolean) {
  const [p] = await tx.update(t.products).set({ active }).where(and(eq(t.products.id, id), eq(t.products.branchId, who.branchId))).returning();
  if (!p) throw new Stop("This product is not there any more.");
  await log(tx, who, active ? "Switched a product on" : "Switched a product off", `${p.name}, ${p.code}`);
}

/* ---------- Finding ---------- */
const words = (q: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
const like = (w: string) => `%${w.replace(/[%_\\]/g, "\\$&")}%`;
/** Every word has to fit somewhere: "oxford sky 40" */
export const productFits = (q: string) => {
  const list = words(q);
  return list.length ? and(...list.map((w) => sql`(${t.products.name} ilike ${like(w)} or ${t.products.code} ilike ${like(w)} or ${t.products.brand} ilike ${like(w)} or ${t.products.fabric} ilike ${like(w)} or exists (select 1 from ${t.variants} v where v.product_id = products.id and (lower(v.size) = ${w} or v.colour ilike ${like(w)} or v.barcode = ${w} or v.sku ilike ${like(w)})))`)) : undefined;
};
export type ProductRow = Awaited<ReturnType<typeof productList>>["rows"][number];
export async function productList(db: DB, branchId: number, x: { q?: string; categoryId?: number; only?: string; page?: number; size?: number; order?: "name" | "stock" }) {
  const size = x.size ?? 30, page = Math.max(1, x.page ?? 1);
  const main = db.$with("main_cat").as(db.select({ id: t.categories.id, name: sql<string>`${t.categories.name}`.as("main_name") }).from(t.categories));
  const sums = db.$with("sums").as(
    db.select({
      productId: t.variants.productId, stock: sql<number>`sum(${t.variants.stock})::int`.as("stock"), n: sql<number>`count(*)::int`.as("n"), out: sql<number>`(count(*) filter (where ${t.variants.stock} <= 0))::int`.as("n_out"),
      low: sql<number>`(count(*) filter (where ${t.variants.stock} > 0 and ${t.variants.stock} < ${t.variants.reorder}))::int`.as("n_low"), colours: sql<number>`(count(distinct ${t.variants.colour}) filter (where ${t.variants.colour} <> ''))::int`.as("colours"),
      sizes: sql<number>`count(distinct ${t.variants.size})::int`.as("sizes"), cost: sql<number>`sum(greatest(${t.variants.stock}, 0) * ${t.variants.cost})::float8`.as("cost_all"), sell: sql<number>`sum(greatest(${t.variants.stock}, 0) * ${t.variants.price})::float8`.as("sell_all"),
      reorder: sql<number>`max(${t.variants.reorder})::int`.as("reorder"), lowest: sql<number>`min(${t.variants.price})::float8`.as("lowest"), unitCost: sql<number>`max(${t.variants.cost})::float8`.as("unit_cost"),
    }).from(t.variants).where(and(eq(t.variants.branchId, branchId), eq(t.variants.active, true))).groupBy(t.variants.productId),
  );
  const where = and(
    eq(t.products.branchId, branchId), x.only === "off" ? eq(t.products.active, false) : eq(t.products.active, true), productFits(x.q ?? ""),
    x.categoryId ? sql`(${t.products.categoryId} = ${x.categoryId} or ${t.products.subcategoryId} = ${x.categoryId})` : undefined,
    x.only === "missing" ? sql`${sums.out} > 0 and ${sums.stock} > 0` : x.only === "out" ? sql`coalesce(${sums.stock}, 0) <= 0` : x.only === "low" ? sql`${sums.low} > 0` : undefined,
  );
  const q = db.with(main, sums).select({
    id: t.products.id, name: t.products.name, code: t.products.code, brand: t.products.brand, fabric: t.products.fabric, fit: t.products.fit, art: t.products.art, photoId: t.products.photoId, offer: t.products.offer, bought: t.products.bought, active: t.products.active,
    category: main.name, sub: t.categories.name, supplier: t.suppliers.name, stock: sums.stock, n: sums.n, out: sums.out, low: sums.low, colours: sums.colours, sizes: sums.sizes, cost: sums.cost, sell: sums.sell, reorder: sums.reorder, lowest: sums.lowest, unitCost: sums.unitCost,
    all: sql<number>`(count(*) over())::int`,
  }).from(t.products).leftJoin(sums, eq(sums.productId, t.products.id)).leftJoin(main, eq(main.id, t.products.categoryId)).leftJoin(t.categories, eq(t.categories.id, t.products.subcategoryId)).leftJoin(t.suppliers, eq(t.suppliers.id, t.products.supplierId))
    .where(where).orderBy(...(x.order === "stock" ? [asc(sql`coalesce(${sums.stock}, 0)`)] : []), asc(t.products.name), asc(t.products.id)).limit(size).offset((page - 1) * size);
  const rows = await q;
  return { rows, all: rows[0]?.all ?? 0, page, size };
}
export const variantsOfProducts = (db: DB, ids: number[]) =>
  ids.length ? db.select().from(t.variants).where(and(inArray(t.variants.productId, ids), eq(t.variants.active, true))).orderBy(asc(t.variants.sort), asc(t.variants.old), asc(t.variants.id)) : Promise.resolve([] as (typeof t.variants.$inferSelect)[]);

/** Is this barcode free in the branch? */
export async function barcodeFree(tx: Tx, branchId: number, barcode: string, variantId = 0) {
  const [v] = await tx.select({ name: t.products.name }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(eq(t.variants.branchId, branchId), eq(t.variants.barcode, barcode), ne(t.variants.id, variantId)));
  return v ? v.name : null;
}
