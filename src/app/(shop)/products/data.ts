import { and, asc, eq } from "drizzle-orm";
import { t, type DB } from "@/db";
import { plain } from "@/lib/format";
import { categoryList, variantsOfProducts } from "@/server/products";

export async function editorData(db: DB, branchId: number, id: number) {
  const [cats, suppliers, brands, [p], sizes] = await Promise.all([
    categoryList(db, branchId),
    db.select({ id: t.suppliers.id, name: t.suppliers.name }).from(t.suppliers).where(and(eq(t.suppliers.branchId, branchId), eq(t.suppliers.active, true))).orderBy(asc(t.suppliers.name)),
    db.selectDistinct({ brand: t.products.brand, fabric: t.products.fabric }).from(t.products).where(eq(t.products.branchId, branchId)).limit(300),
    id > 0 ? db.select().from(t.products).where(and(eq(t.products.id, id), eq(t.products.branchId, branchId))) : Promise.resolve([]),
    id > 0 ? variantsOfProducts(db, [id]) : Promise.resolve([]),
  ]);
  return {
    cats: cats.filter((c) => c.active || c.id === p?.categoryId).map((c) => ({ id: c.id, name: c.name, parentId: c.parentId })), suppliers,
    brands: [...new Set(brands.map((b) => b.brand).filter(Boolean))], fabrics: [...new Set(brands.map((b) => b.fabric).filter(Boolean))],
    product: p ? {
      id: p.id, name: p.name, code: p.code, categoryId: p.categoryId, subcategoryId: p.subcategoryId, brand: p.brand, fabric: p.fabric, pattern: p.pattern, fit: p.fit, unit: p.unit, description: p.description, offer: p.offer / 100, supplierId: p.supplierId, photoId: p.photoId, art: p.art,
      rows: sizes.map((v) => ({ id: v.id as number | null, size: v.size, colour: v.colour, sku: v.sku, barcode: v.barcode, cost: plain(v.cost), price: plain(v.price), mrp: plain(v.mrp), wholesale: v.wholesale ? plain(v.wholesale) : "", reorder: String(v.reorder), stock: v.stock, old: v.old })),
    } : null,
  };
}
export type EditorData = Awaited<ReturnType<typeof editorData>>;
