import "server-only";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { many, today } from "@/lib/format";
import { articleKey, askSupplier, lineKey, supplierChosen, toLines, type Line, type Options } from "@/lib/importing";
import { askWay, samePrice, wayOf } from "@/lib/prices";
import { Stop } from "@/lib/stop";
import { guessArt } from "@/ui/art";
import { ensureCategory, lotFor, newBarcodes, skuOf, stepBack } from "./products";
import { log } from "./shared";

type Who = { id: number; branchId: number };
export type ImportRow = typeof t.imports.$inferSelect;
type There = { id: number; productId: number; name: string; code: string; brand: string; colour: string; size: string; barcode: string; sku: string; stock: number; art: string; photoId: number | null; active: boolean; cost: number; rate: number; price: number; old: boolean };
/** other = at another price than the pieces that are in the shop, or than the same size further up in the file */
export type Checked = Line & { was: There | null; product: There | null; other: boolean };
const dealOf = (l: Line) => ({ rate: l.cost, cost: l.cost, price: l.price });

/** The rows of the file, cleaned, beside what the shop has already */
export async function checkImport(db: DB, x: ImportRow): Promise<Checked[]> {
  const lines = toLines({ heads: x.heads, raw: x.raw, first: Number(x.options.first) || 2, map: x.map, edits: x.edits, options: x.options as Options });
  const have: There[] = await db.select({
    id: t.variants.id, productId: t.products.id, name: t.products.name, code: t.products.code, brand: t.products.brand, colour: t.variants.colour, size: t.variants.size, barcode: t.variants.barcode, sku: t.variants.sku, stock: t.variants.stock, art: t.products.art, photoId: t.products.photoId, active: t.variants.active, cost: t.variants.cost, rate: t.variants.rate, price: t.variants.price, old: t.variants.old,
  }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(t.variants.branchId, x.branchId));
  // The row of today is read last, so that it is the one that is found
  const rank = (h: There) => (h.old ? 0 : 2) + (h.active ? 1 : 0);
  have.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  const byCode = new Map(have.map((h) => [h.barcode, h])), byKey = new Map<string, There>(), byArticle = new Map<string, There>();
  for (const h of have) for (const k of [{ ...h }, { ...h, code: "" }]) { byKey.set(lineKey(k), h); byArticle.set(articleKey(k), h); }
  const famOf = (article: string | number, l: { colour: string; size: string }) => `${article}|${l.colour}|${l.size}`.toLowerCase();
  const lots = new Map<string, { cost: number; rate: number; price: number; stock: number }[]>();
  for (const h of have) if (h.active) { const k = famOf(h.productId, h); lots.set(k, [...(lots.get(k) ?? []), { cost: h.cost, rate: h.rate, price: h.price, stock: h.stock }]); }
  return lines.map((l) => {
    const scanned = l.barcode ? byCode.get(l.barcode) : undefined;
    const same = byKey.get(lineKey(l));
    const product = scanned ?? byArticle.get(articleKey(l)) ?? null;
    if (scanned && l.code && scanned.code.toLowerCase() !== l.code.toLowerCase()) return { ...l, was: null, product: null, other: false, bad: l.bad ?? { field: "barcode", word: `Barcode belongs to ${scanned.name}` } };
    const was = scanned ?? same ?? null, k = was ? famOf(was.productId, was) : famOf(product?.productId ?? articleKey(l), l), mine = lots.get(k) ?? [];
    // A list of prices alone counts for what is sold out as well
    const other = !l.bad && mine.some((m) => m.stock > 0 || (!!was && x.options.stock === "no")) && !mine.some((m) => samePrice(m, dealOf(l)));
    if (!l.bad && !other && l.qty > 0) lots.set(k, [...mine, { ...dealOf(l), stock: l.qty }]);
    return { ...l, was, product, other };
  });
}

const chunks = <T,>(list: T[], n = 400) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** The supplier with this name. It is made when it is not here yet, as a category is. */
async function ensureSupplier(tx: Tx, branchId: number, name: string) {
  const [there] = await tx.select({ id: t.suppliers.id }).from(t.suppliers).where(and(eq(t.suppliers.branchId, branchId), sql`lower(${t.suppliers.name}) = ${name.toLowerCase()}`)).orderBy(asc(t.suppliers.id)).limit(1);
  return there?.id ?? (await tx.insert(t.suppliers).values({ branchId, name }).returning({ id: t.suppliers.id }))[0].id;
}
async function chosenSupplier(tx: Tx, branchId: number, choice = ""): Promise<number | null> {
  if (!supplierChosen(choice)) return null;
  if (choice.startsWith("new:")) return ensureSupplier(tx, branchId, choice.slice(4).trim());
  const [s] = await tx.select({ id: t.suppliers.id }).from(t.suppliers).where(and(eq(t.suppliers.id, Number(choice)), eq(t.suppliers.branchId, branchId)));
  return s?.id ?? null;
}

/** ask: every product has to come from a supplier. Not so in shops that have switched suppliers off. */
export async function runImport(tx: Tx, who: Who, x: ImportRow, ask = false) {
  const b = who.branchId, o = x.options as Options;
  const all = await checkImport(tx, x);
  const lines = all.filter((l) => !l.bad);
  if (!lines.length) throw new Stop("No row is ready yet.");
  const way = wayOf(o.prices);
  if (way === "ask" && lines.some((l) => l.other)) throw new Stop(askWay);
  const ref = x.name.slice(0, 60);

  /* 1. Categories */
  const cats = new Map<string, number>();
  const category = async (name: string, parent: number | null = null) => {
    const k = `${parent ?? 0}|${name.toLowerCase()}`;
    if (!cats.has(k)) cats.set(k, await ensureCategory(tx, b, name, parent));
    return cats.get(k)!;
  };

  const nobody = lines.some((l) => !l.supplier), whole = nobody ? await chosenSupplier(tx, b, o.supplier) : null;
  if (ask && nobody && !whole) throw new Stop(askSupplier);
  const makers = new Map<string, number>();
  const maker = async (l: Line) => {
    const k = l.supplier.toLowerCase();
    if (!k) return whole;
    if (!makers.has(k)) makers.set(k, await ensureSupplier(tx, b, l.supplier));
    return makers.get(k)!;
  };

  /* 2. Articles that are not here yet */
  const fresh = new Map<string, Checked[]>();
  for (const l of lines) if (!l.product) fresh.set(articleKey(l), [...(fresh.get(articleKey(l)) ?? []), l]);
  const nameless = [...fresh.values()].filter((g) => !g[0].code);
  const codes = await freeCodes(tx, b, nameless.map((g) => g[0].name));
  const rows: { key: string; row: typeof t.products.$inferInsert }[] = [];
  for (const [key, g] of fresh) {
    const f = g[0], cat = await category(f.category || o.category || "Other"), sub = f.sub ? await category(f.sub, cat) : null;
    rows.push({ key, row: { branchId: b, name: f.name, code: f.code || codes[nameless.indexOf(g)], categoryId: cat, subcategoryId: sub, brand: f.brand, fabric: f.fabric, pattern: f.pattern, fit: f.fit, unit: f.unit, description: f.description, offer: f.offer, supplierId: await maker(f), bought: today(), art: guessArt(`${f.name} ${f.category}`, f.colour) } });
  }
  const made = new Map<string, { id: number; code: string }>();
  for (const part of chunks(rows)) {
    const back = await tx.insert(t.products).values(part.map((p) => p.row)).returning({ id: t.products.id, code: t.products.code });
    const ids = new Map(back.map((r) => [r.code.toLowerCase(), r]));
    for (const p of part) made.set(p.key, ids.get(p.row.code.toLowerCase())!);
  }

  /* 3. Sizes that are not here yet. The same size twice in the file becomes one, unless its two prices shall stay apart. */
  type Fresh = { l: Checked; qty: number; productId: number; code: string; barcode: string; sort: number; old: boolean };
  const sizes = new Map<string, Fresh[]>(), here = lines.filter((l) => l.was), sort = new Map<number, number>();
  for (const l of lines) {
    if (l.was) continue;
    const p = l.product ? { id: l.product.productId, code: l.product.code } : made.get(articleKey(l))!;
    const k = `${p.id}|${l.colour.toLowerCase()}|${l.size.toLowerCase()}`, there = sizes.get(k) ?? [];
    const s = way === "own" ? there.find((s) => !s.qty || samePrice(dealOf(s.l), dealOf(l))) : there[0];
    if (s) { if (l.other || !s.qty) s.l = l; s.qty += l.qty; continue; }
    if (!there.length) sort.set(p.id, (sort.get(p.id) ?? -1) + 1);
    // One barcode cannot stand for two prices: the later one gets its own
    const taken = !!l.barcode && there.some((s) => s.barcode === l.barcode);
    for (const s of there) s.old = true;
    sizes.set(k, [...there, { l, qty: l.qty, productId: p.id, code: p.code, barcode: taken ? "" : l.barcode, sort: sort.get(p.id)!, old: false }]);
  }
  const skus = new Set((await tx.select({ sku: t.variants.sku }).from(t.variants).where(eq(t.variants.branchId, b))).map((v) => v.sku.toLowerCase()));
  const list = [...sizes.values()].flat(), barcodes = await newBarcodes(tx, b, list.filter((s) => !s.barcode).length);
  const stock = new Map<number, number>(), put = (id: number, qty: number) => stock.set(id, (stock.get(id) ?? 0) + qty);
  for (const part of chunks(list)) {
    const vals = part.map(({ l, productId, code, barcode, sort, old, qty }) => ({ branchId: b, productId, size: l.size, colour: l.colour, sku: skuOf(code, l.colour, l.size, skus), barcode: barcode || barcodes.shift()!, cost: l.cost, rate: l.cost, price: l.price, mrp: l.mrp, wholesale: l.wholesale, reorder: old ? 0 : l.reorder, sort, old, active: !old || qty > 0 }));
    const back = new Map((await tx.insert(t.variants).values(vals).returning({ id: t.variants.id, sku: t.variants.sku })).map((r) => [r.sku, r.id]));
    part.forEach((s, i) => { if (s.qty) put(back.get(vals[i].sku)!, s.qty); });
  }

  /* 4. What was here already */
  const own: number[] = [], touched = new Set<number>();
  for (const l of here) {
    const id = l.was!.id, deal = { ...dealOf(l), mrp: x.map.includes("mrp") ? l.mrp : 0, wholesale: l.wholesale };
    const alike = samePrice(l.was!, deal) && !touched.has(id);
    if (o.stock === "no" || !l.qty) { if (way === "all" && (l.other || (!alike && l.was!.stock <= 0))) { touched.add(id); await lotFor(tx, who, id, deal, stock, way); } continue; }
    if (alike) { put(id, l.qty); continue; }
    touched.add(id);
    const lot = await lotFor(tx, who, id, deal, stock, way);
    if (lot.fresh) own.push(lot.id);
    put(lot.id, l.qty);
  }
  // An article that had no supplier until now gets this one
  const of = new Map<number, number[]>();
  for (const [productId, l] of new Map(lines.flatMap((l) => (l.product ? [[l.product.productId, l] as const] : [])))) {
    const s = await maker(l);
    if (s) { if (!of.has(s)) of.set(s, []); of.get(s)!.push(productId); }
  }
  for (const [supplierId, ids] of of) for (const part of chunks(ids)) await tx.update(t.products).set({ supplierId }).where(and(inArray(t.products.id, part), isNull(t.products.supplierId)));
  const back = [...new Set(here.filter((l) => !l.was!.active && !l.was!.old).map((l) => l.was!.id))];
  if (back.length) await tx.update(t.variants).set({ active: true }).where(inArray(t.variants.id, back));

  await moveMany(tx, who, { kind: "import", ref, refId: x.id }, [...stock].map(([id, qty]) => ({ id, qty })));
  const pieces = [...stock.values()].reduce((a, n) => a + n, 0);
  const result = JSON.stringify({ products: made.size, sizes: list.length, there: new Set(here.map((l) => l.was!.id)).size, pieces, left: all.length - lines.length, own });
  await tx.update(t.imports).set({ status: "done", result, doneAt: new Date(), products: [...made.values()].map((m) => m.id) }).where(eq(t.imports.id, x.id));
  await log(tx, who, "Imported products", x.name, `${made.size} new, ${many(pieces, "piece")}`);
  return { products: made.size, pieces };
}

/** Many stock numbers at once, with one ledger row for each. Only for sizes that appear once in the list. */
async function moveMany(tx: Tx, who: Who, about: { kind: string; ref: string; refId: number }, list: { id: number; qty: number }[]) {
  for (const part of chunks([...list].sort((a, b) => a.id - b.id))) {
    const by = sql.join(part.map((p) => sql`(${p.id}::int, ${p.qty}::int)`), sql`, `);
    await tx.execute(sql`with new(id, qty) as (values ${by}), up as (update ${t.variants} v set stock = v.stock + new.qty, active = case when v.old then v.stock + new.qty <> 0 else v.active end from new where v.id = new.id and v.branch_id = ${who.branchId} returning v.id, v.stock, v.cost, new.qty)
      insert into ${t.moves} (branch_id, variant_id, qty, before, after, kind, ref, ref_id, cost, user_id) select ${who.branchId}::int, id, qty, stock - qty, stock, ${about.kind}, ${about.ref}, ${about.refId}::int, cost, ${who.id}::int from up order by id`);
  }
}

async function freeCodes(tx: Tx, branchId: number, names: string[]) {
  if (!names.length) return [];
  const [r] = await tx.insert(t.series).values({ branchId, kind: "article", next: names.length + 1 }).onConflictDoUpdate({ target: [t.series.branchId, t.series.kind], set: { next: sql`${t.series.next} + ${names.length}` } }).returning({ next: t.series.next });
  const used = new Set((await tx.select({ code: t.products.code }).from(t.products).where(eq(t.products.branchId, branchId))).map((p) => p.code.toLowerCase()));
  return names.map((name, i) => {
    const letters = name.normalize("NFKD").toUpperCase().match(/\b[A-Z]/g)?.slice(0, 2).join("") || "A";
    const no = String(r.next - names.length + i).padStart(3, "0");
    let code = `${letters}-${no}`;
    for (let k = 2; used.has(code.toLowerCase()); k++) code = `${letters}-${no}-${k}`;
    used.add(code.toLowerCase());
    return code;
  });
}

export const undoHours = 24;
/** Takes a whole import back, as long as nothing of it was sold or moved */
export async function undoImport(tx: Tx, who: Who, id: number) {
  const [x] = await tx.select().from(t.imports).where(and(eq(t.imports.id, id), eq(t.imports.branchId, who.branchId))).for("update");
  if (!x || x.status !== "done" || !x.doneAt) throw new Stop("This import cannot be taken back.");
  if (Date.now() - x.doneAt.getTime() > undoHours * 36e5) throw new Stop(`An import can be taken back for ${undoHours} hours only.`);
  const mine = and(eq(t.moves.branchId, who.branchId), eq(t.moves.kind, "import"), eq(t.moves.refId, id));
  const moved = await tx.select({ variantId: t.moves.variantId, qty: t.moves.qty, at: t.moves.id }).from(t.moves).where(mine);
  const touched = moved.length || x.products.length ? await tx.select({ name: t.products.name }).from(t.moves).innerJoin(t.variants, eq(t.variants.id, t.moves.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId))
    .where(and(eq(t.moves.branchId, who.branchId), or(sql`${t.moves.kind} <> 'import'`, sql`${t.moves.refId} <> ${id}`), or(
      moved.length ? sql`exists (select 1 from ${t.moves} m where m.variant_id = moves.variant_id and m.kind = 'import' and m.ref_id = ${id} and m.id < moves.id)` : sql`false`,
      x.products.length ? inArray(t.products.id, x.products) : sql`false`))).limit(1) : [];
  if (touched.length) throw new Stop(`${touched[0].name} was sold or moved since then, so the import cannot be taken back as a whole.`);
  // Articles that were here before keep their history; only the pieces go back
  const news = x.products.length ? new Set((await tx.select({ id: t.variants.id }).from(t.variants).where(inArray(t.variants.productId, x.products))).map((v) => v.id)) : new Set<number>();
  await moveMany(tx, who, { kind: "undo", ref: x.name.slice(0, 60), refId: id }, moved.filter((m) => !news.has(m.variantId)).map((m) => ({ id: m.variantId, qty: -m.qty })));
  for (const part of chunks(moved.filter((m) => !news.has(m.variantId)).map((m) => m.variantId))) await stepBack(tx, part);
  for (const part of chunks([...news])) await tx.delete(t.moves).where(inArray(t.moves.variantId, part));
  for (const part of chunks(x.products)) await tx.delete(t.products).where(inArray(t.products.id, part));
  await tx.update(t.imports).set({ status: "undone", products: [] }).where(eq(t.imports.id, id));
  await log(tx, who, "Took an import back", x.name);
  return x.products.length;
}
