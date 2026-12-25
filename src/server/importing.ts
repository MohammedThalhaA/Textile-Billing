import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { many, today } from "@/lib/format";
import { articleKey, lineKey, toLines, type Line, type Options } from "@/lib/importing";
import { Stop } from "@/lib/stop";
import { guessArt } from "@/ui/art";
import { ensureCategory, newBarcodes, skuOf } from "./products";
import { log } from "./shared";

type Who = { id: number; branchId: number };
export type ImportRow = typeof t.imports.$inferSelect;
type There = { id: number; productId: number; name: string; code: string; brand: string; colour: string; size: string; barcode: string; sku: string; stock: number; art: string; photoId: number | null; active: boolean };
export type Checked = Line & { was: There | null; product: There | null };

/** The rows of the file, cleaned, beside what the shop has already */
export async function checkImport(db: DB, x: ImportRow): Promise<Checked[]> {
  const lines = toLines({ heads: x.heads, raw: x.raw, first: Number(x.options.first) || 2, map: x.map, edits: x.edits, options: x.options as Options });
  const have: There[] = await db.select({
    id: t.variants.id, productId: t.products.id, name: t.products.name, code: t.products.code, brand: t.products.brand, colour: t.variants.colour, size: t.variants.size, barcode: t.variants.barcode, sku: t.variants.sku, stock: t.variants.stock, art: t.products.art, photoId: t.products.photoId, active: t.variants.active,
  }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(eq(t.variants.branchId, x.branchId));
  const byCode = new Map(have.map((h) => [h.barcode, h])), byKey = new Map<string, There>(), byArticle = new Map<string, There>();
  for (const h of have) for (const k of [{ ...h }, { ...h, code: "" }]) { byKey.set(lineKey(k), h); byArticle.set(articleKey(k), h); }
  return lines.map((l) => {
    const scanned = l.barcode ? byCode.get(l.barcode) : undefined;
    const same = byKey.get(lineKey(l));
    const product = scanned ?? byArticle.get(articleKey(l)) ?? null;
    if (scanned && l.code && scanned.code.toLowerCase() !== l.code.toLowerCase()) return { ...l, was: null, product: null, bad: l.bad ?? { field: "barcode", word: `Barcode belongs to ${scanned.name}` } };
    return { ...l, was: scanned ?? same ?? null, product };
  });
}

const chunks = <T,>(list: T[], n = 400) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

export async function runImport(tx: Tx, who: Who, x: ImportRow) {
  const b = who.branchId, o = x.options as Options;
  const all = await checkImport(tx, x);
  const lines = all.filter((l) => !l.bad);
  if (!lines.length) throw new Stop("No row is ready yet.");
  const ref = x.name.slice(0, 60);

  /* 1. Categories */
  const cats = new Map<string, number>();
  const category = async (name: string, parent: number | null = null) => {
    const k = `${parent ?? 0}|${name.toLowerCase()}`;
    if (!cats.has(k)) cats.set(k, await ensureCategory(tx, b, name, parent));
    return cats.get(k)!;
  };

  /* 2. Articles that are not here yet */
  const fresh = new Map<string, Checked[]>();
  for (const l of lines) if (!l.product) fresh.set(articleKey(l), [...(fresh.get(articleKey(l)) ?? []), l]);
  const nameless = [...fresh.values()].filter((g) => !g[0].code);
  const codes = await freeCodes(tx, b, nameless.map((g) => g[0].name));
  const rows: { key: string; row: typeof t.products.$inferInsert }[] = [];
  for (const [key, g] of fresh) {
    const f = g[0], cat = await category(f.category || o.category || "Other"), sub = f.sub ? await category(f.sub, cat) : null;
    rows.push({ key, row: { branchId: b, name: f.name, code: f.code || codes[nameless.indexOf(g)], categoryId: cat, subcategoryId: sub, brand: f.brand, fabric: f.fabric, pattern: f.pattern, fit: f.fit, unit: f.unit, description: f.description, offer: f.offer, bought: today(), art: guessArt(`${f.name} ${f.category}`, f.colour) } });
  }
  const made = new Map<string, { id: number; code: string }>();
  for (const part of chunks(rows)) {
    const back = await tx.insert(t.products).values(part.map((p) => p.row)).returning({ id: t.products.id, code: t.products.code });
    const ids = new Map(back.map((r) => [r.code.toLowerCase(), r]));
    for (const p of part) made.set(p.key, ids.get(p.row.code.toLowerCase())!);
  }

  /* 3. Sizes that are not here yet. The same size twice in the file becomes one. */
  const sizes = new Map<string, { l: Checked; qty: number; productId: number; code: string }>();
  const add = new Map<number, { qty: number; l: Checked }>();
  for (const l of lines) {
    if (l.was) { const a = add.get(l.was.id); add.set(l.was.id, { qty: (a?.qty ?? 0) + l.qty, l }); continue; }
    const p = l.product ? { id: l.product.productId, code: l.product.code } : made.get(articleKey(l))!;
    const k = `${p.id}|${l.colour.toLowerCase()}|${l.size.toLowerCase()}`, s = sizes.get(k);
    if (s) s.qty += l.qty; else sizes.set(k, { l, qty: l.qty, productId: p.id, code: p.code });
  }
  const skus = new Set((await tx.select({ sku: t.variants.sku }).from(t.variants).where(eq(t.variants.branchId, b))).map((v) => v.sku.toLowerCase()));
  const list = [...sizes.values()], barcodes = await newBarcodes(tx, b, list.filter((s) => !s.l.barcode).length), sort = new Map<number, number>();
  const stock: { id: number; qty: number }[] = [];
  for (const part of chunks(list)) {
    const vals = part.map(({ l, productId, code }) => {
      const n = sort.get(productId) ?? 0;
      sort.set(productId, n + 1);
      return { branchId: b, productId, size: l.size, colour: l.colour, sku: skuOf(code, l.colour, l.size, skus), barcode: l.barcode || barcodes.shift()!, cost: l.cost, price: l.price, mrp: l.mrp, wholesale: l.wholesale, reorder: l.reorder, sort: n };
    });
    const back = new Map((await tx.insert(t.variants).values(vals).returning({ id: t.variants.id, sku: t.variants.sku })).map((r) => [r.sku, r.id]));
    part.forEach((s, i) => { if (s.qty) stock.push({ id: back.get(vals[i].sku)!, qty: s.qty }); });
  }

  /* 4. What was here already */
  if (o.stock !== "no") for (const [id, a] of add) if (a.qty) stock.push({ id, qty: a.qty });
  if (o.prices === "yes") for (const [id, { l }] of add) await tx.update(t.variants).set({ price: l.price, mrp: l.mrp, ...(l.cost ? { cost: l.cost } : {}), ...(l.wholesale ? { wholesale: l.wholesale } : {}) }).where(eq(t.variants.id, id));
  const back = [...add].filter(([, a]) => a.l.was && !a.l.was.active).map(([id]) => id);
  if (back.length) await tx.update(t.variants).set({ active: true }).where(inArray(t.variants.id, back));

  await moveMany(tx, who, { kind: "import", ref, refId: x.id }, stock);
  const pieces = stock.reduce((a, s) => a + s.qty, 0);
  const result = JSON.stringify({ products: made.size, sizes: list.length, there: add.size, pieces, left: all.length - lines.length });
  await tx.update(t.imports).set({ status: "done", result, doneAt: new Date(), products: [...made.values()].map((m) => m.id) }).where(eq(t.imports.id, x.id));
  await log(tx, who, "Imported products", x.name, `${made.size} new, ${many(pieces, "piece")}`);
  return { products: made.size, pieces };
}

/** Many stock numbers at once, with one ledger row for each. Only for sizes that appear once in the list. */
async function moveMany(tx: Tx, who: Who, about: { kind: string; ref: string; refId: number }, list: { id: number; qty: number }[]) {
  for (const part of chunks([...list].sort((a, b) => a.id - b.id))) {
    const by = sql.join(part.map((p) => sql`(${p.id}::int, ${p.qty}::int)`), sql`, `);
    await tx.execute(sql`with new(id, qty) as (values ${by}), up as (update ${t.variants} v set stock = v.stock + new.qty from new where v.id = new.id and v.branch_id = ${who.branchId} returning v.id, v.stock, v.cost, new.qty)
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
  for (const part of chunks([...news])) await tx.delete(t.moves).where(inArray(t.moves.variantId, part));
  for (const part of chunks(x.products)) await tx.delete(t.products).where(inArray(t.products.id, part));
  await tx.update(t.imports).set({ status: "undone", products: [] }).where(eq(t.imports.id, id));
  await log(tx, who, "Took an import back", x.name);
  return x.products.length;
}
