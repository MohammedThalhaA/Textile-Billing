import { and, asc, eq, sql } from "drizzle-orm";
import { t, type DB } from "@/db";

export type Item = {
  id: number; productId: number; name: string; code: string; size: string; colour: string; sku: string; barcode: string; price: number; mrp: number; wholesale: number; wholesaleMin: number; stock: number;
  offer: number; art: string; photoId: number | null; fit: string; categoryId: number | null; subcategoryId: number | null; cost: number;
};
const cols = {
  id: t.variants.id, productId: t.variants.productId, name: t.products.name, code: t.products.code, size: t.variants.size, colour: t.variants.colour, sku: t.variants.sku, barcode: t.variants.barcode, price: t.variants.price, mrp: t.variants.mrp,
  wholesale: t.variants.wholesale, wholesaleMin: t.variants.wholesaleMin, stock: t.variants.stock, offer: t.products.offer, art: t.products.art, photoId: t.products.photoId, fit: t.products.fit, categoryId: t.products.categoryId, subcategoryId: t.products.subcategoryId, cost: t.variants.cost,
};
/** Search at the counter: a scanned code first, else every word has to fit: "oxford sky 40" */
export async function findItems(db: DB, branchId: number, q: string, limit = 40): Promise<{ exact: boolean; items: Item[] }> {
  const text = q.trim();
  const on = and(eq(t.variants.branchId, branchId), eq(t.variants.active, true), eq(t.products.active, true));
  const from = () => db.select(cols).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId));
  if (!text) return { exact: false, items: [] };
  const hit = await from().where(and(on, sql`(${t.variants.barcode} = ${text} or lower(${t.variants.sku}) = ${text.toLowerCase()})`)).limit(1);
  if (hit.length) return { exact: true, items: hit };
  const words = text.toLowerCase().split(/\s+/).slice(0, 6);
  const fits = words.map((w) => { const l = `%${w.replace(/[%_\\]/g, "\\$&")}%`; return sql`(${t.products.name} ilike ${l} or ${t.products.code} ilike ${l} or ${t.products.brand} ilike ${l} or ${t.variants.colour} ilike ${l} or lower(${t.variants.size}) = ${w} or ${t.variants.barcode} like ${l})`; });
  const items = await from().where(and(on, ...fits)).orderBy(sql`(${t.products.name} ilike ${words[0].replace(/[%_\\]/g, "\\$&") + "%"}) desc`, asc(t.products.name), asc(t.products.id), asc(t.variants.sort)).limit(limit);
  return { exact: false, items };
}
export const itemsOf = (db: DB, branchId: number, x: { productId?: number; ids?: number[] }): Promise<Item[]> =>
  db.select(cols).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId))
    .where(and(eq(t.variants.branchId, branchId), eq(t.variants.active, true), x.productId ? eq(t.variants.productId, x.productId) : undefined, x.ids ? (x.ids.length ? sql`${t.variants.id} in ${x.ids}` : sql`false`) : undefined)).orderBy(asc(t.products.name), asc(t.variants.sort), asc(t.variants.id));
