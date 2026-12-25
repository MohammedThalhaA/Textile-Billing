import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { t, type DB, type Tx } from "@/db";
import { many, rs } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { log, moveStock, nextCode } from "./shared";

/* Counting the shelf. Bills go on meanwhile: every line remembers what the system said at the moment it was counted,
   and in the end only the difference is moved, not the number itself. */
type Who = { id: number; branchId: number };
const C = t.counts, L = t.countLines, v = t.variants, p = t.products;
export async function startCount(tx: Tx, who: Who, x: { name: string; categoryId: number | null }) {
  const [cat] = x.categoryId ? await tx.select().from(t.categories).where(and(eq(t.categories.id, x.categoryId), eq(t.categories.branchId, who.branchId))) : [];
  if (x.categoryId && !cat) throw new Stop("Choose the category again.", { field: "categoryId" });
  const list = await tx.select({ id: v.id, stock: v.stock, cost: v.cost }).from(v).innerJoin(p, eq(p.id, v.productId)).where(and(eq(v.branchId, who.branchId), eq(v.active, true), eq(p.active, true), cat ? (cat.parentId ? eq(p.subcategoryId, cat.id) : eq(p.categoryId, cat.id)) : undefined));
  if (!list.length) throw new Stop("There is nothing to count here.");
  const [row] = await tx.insert(C).values({ ...(await nextCode(tx, who.branchId, "count")), branchId: who.branchId, name: x.name || cat?.name || "The whole shop", categoryId: cat?.id, userId: who.id }).returning();
  for (let i = 0; i < list.length; i += 1000) await tx.insert(L).values(list.slice(i, i + 1000).map((l) => ({ countId: row.id, variantId: l.id, expected: l.stock, cost: l.cost })));
  await log(tx, who, "Started a count", row.code, row.name);
  return { ...row, sizes: list.length };
}
const openCount = async (tx: Tx, who: Who, id: number, lock = false) => {
  const ask = tx.select().from(C).where(and(eq(C.id, id), eq(C.branchId, who.branchId)));
  const [row] = lock ? await ask.for("update") : await ask;
  if (!row) throw new Stop("This count is not there any more.");
  if (row.status !== "open") throw new Stop("This count is finished already.");
  return row;
};
export type Counted = { id: number; variantId: number; expected: number; counted: number | null; note: string };
/** One beep of the scanner (add 1), or a number that somebody has typed. Pieces of another category join the list. */
export async function countPiece(tx: Tx, who: Who, x: { countId: number; variantId?: number; code?: string; add?: number; set?: number | null; note?: string }): Promise<Counted & { fresh: boolean }> {
  const row = await openCount(tx, who, x.countId), code = x.code?.trim() ?? "";
  const [item] = await tx.select({ id: v.id, stock: v.stock, cost: v.cost }).from(v).where(and(eq(v.branchId, who.branchId), x.variantId ? eq(v.id, x.variantId) : sql`(${v.barcode} = ${code} or lower(${v.sku}) = ${code.toLowerCase()})`));
  if (!item) throw new Stop(code ? `Nothing found for ${code}.` : "This piece is not from this branch.");
  const made = await tx.insert(L).values({ countId: row.id, variantId: item.id, expected: item.stock, cost: item.cost }).onConflictDoNothing().returning({ id: L.id });
  const add = x.add ?? (x.set === undefined && x.note === undefined ? 1 : undefined);
  const [now] = await tx.update(L).set({ ...(x.note !== undefined ? { note: x.note } : {}), ...(add !== undefined || x.set !== undefined ? { expected: item.stock, counted: x.set !== undefined ? x.set : sql`greatest(0, coalesce(${L.counted}, 0) + ${add ?? 0})` } : {}) })
    .where(and(eq(L.countId, row.id), eq(L.variantId, item.id))).returning({ id: L.id, variantId: L.variantId, expected: L.expected, counted: L.counted, note: L.note });
  return { ...now, fresh: made.length > 0 };
}
export async function dropCount(tx: Tx, who: Who, id: number) {
  const row = await openCount(tx, who, id, true);
  await tx.update(C).set({ status: "cancelled", doneAt: new Date(), doneBy: who.id }).where(eq(C.id, id));
  await log(tx, who, "Stopped a count", row.code, row.name);
  return row;
}
/** missing = what nobody has counted is not there */
export async function finishCount(tx: Tx, who: Who, x: { id: number; missing: boolean }) {
  const row = await openCount(tx, who, x.id, true);
  if (x.missing) await tx.update(L).set({ counted: 0, expected: sql`(select ${v.stock} from ${v} where ${v.id} = ${L.variantId})` }).where(and(eq(L.countId, row.id), sql`${L.counted} is null`));
  const lines = await tx.select().from(L).where(and(eq(L.countId, row.id), isNotNull(L.counted)));
  if (!lines.length) throw new Stop("Nothing is counted yet.");
  const wrong = lines.filter((l) => l.counted !== l.expected);
  await moveStock(tx, who, who.branchId, { kind: "count", ref: row.code, refId: row.id, allowBelow: true }, wrong.map((l) => ({ variantId: l.variantId, qty: l.counted! - l.expected, reason: l.note || row.name, cost: l.cost })));
  await tx.update(C).set({ status: "done", doneAt: new Date(), doneBy: who.id }).where(eq(C.id, row.id));
  const value = wrong.reduce((a, l) => a + (l.counted! - l.expected) * l.cost, 0);
  await log(tx, who, "Finished a count", row.code, `${many(lines.length, "size")}, ${wrong.length} wrong, ${rs(value)}`);
  return { ...row, sizes: lines.length, wrong: wrong.length, value };
}

/* ---------- Reading ---------- */
const sums = {
  sizes: sql<number>`count(${L.id})::int`, counted: sql<number>`count(${L.counted})::int`, wrong: sql<number>`(count(*) filter (where ${L.counted} <> ${L.expected}))::int`, pieces: sql<number>`coalesce(sum(${L.counted}), 0)::int`,
  more: sql<number>`coalesce(sum(greatest(${L.counted} - ${L.expected}, 0)), 0)::int`, less: sql<number>`coalesce(sum(least(${L.counted} - ${L.expected}, 0)), 0)::int`, value: sql<number>`coalesce(sum((${L.counted} - ${L.expected}) * ${L.cost}), 0)::float8`.mapWith(Number),
};
export const countsOf = (db: DB, branchId: number, limit = 40) => db.select({ id: C.id, code: C.code, name: C.name, status: C.status, at: C.at, doneAt: C.doneAt, who: t.users.name, ...sums }).from(C).innerJoin(t.users, eq(t.users.id, C.userId)).leftJoin(L, eq(L.countId, C.id)).where(eq(C.branchId, branchId)).groupBy(C.id, t.users.name).orderBy(desc(C.id)).limit(limit);
export const countLinesOf = (db: DB, countId: number) => db.select({ id: L.id, variantId: L.variantId, expected: L.expected, counted: L.counted, note: L.note, cost: L.cost, name: p.name, code: p.code, size: v.size, colour: v.colour, barcode: v.barcode, art: p.art, photoId: p.photoId, category: t.categories.name })
  .from(L).innerJoin(v, eq(v.id, L.variantId)).innerJoin(p, eq(p.id, v.productId)).leftJoin(t.categories, eq(t.categories.id, p.categoryId)).where(eq(L.countId, countId)).orderBy(asc(p.name), asc(p.id), asc(v.colour), asc(v.sort));
export type CountLine = Awaited<ReturnType<typeof countLinesOf>>[number];
