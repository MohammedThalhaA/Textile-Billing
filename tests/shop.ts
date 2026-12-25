import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "@/db/schema";
import { open, t, type DB } from "@/db";
import { ensureCategory, saveProduct } from "@/server/products";
import type { Seller } from "@/server/selling";
/** The empty database is made once in each test file, every shop starts from a copy of it */
let empty: Promise<Blob> | undefined;
const make = async () => { const db = await open("memory://"); return ((db as unknown as { $client: PGlite }).$client.dumpDataDir("none")); };
const copy = async () => drizzle(await PGlite.create({ loadDataDir: await (empty ??= make()) }), { schema }) as unknown as DB;
/** A small shop in the memory of the computer, for tests */
export async function shop() {
  const db: DB = await copy();
  const [a, b] = await db.insert(t.branches).values([{ name: "Main", code: "SM" }, { name: "Market", code: "MR" }]).returning();
  const [c1, c2, c3] = await db.insert(t.counters).values([{ branchId: a.id, name: "Counter 1", code: "C1" }, { branchId: a.id, name: "Counter 2", code: "C2" }, { branchId: b.id, name: "Counter 1", code: "C1" }]).returning();
  const [owner, cashier, other] = await db.insert(t.users).values([{ name: "Owner", role: "owner" }, { name: "Cashier", role: "cashier", branchId: a.id }, { name: "Other", role: "manager", branchId: b.id }]).returning();
  const who: Seller = { id: owner.id, branchId: a.id, name: "Owner", role: "owner", bigDiscount: true, counterId: c1.id }, till: Seller = { id: cashier.id, branchId: a.id, name: "Cashier", role: "cashier", bigDiscount: false, counterId: c1.id }, there: Seller = { id: other.id, branchId: b.id, name: "Other", role: "manager", bigDiscount: true, counterId: c3.id };
  const product = async (name: string, sizes: [string, number][], price = 100000, cost = 60000, by = who, more: Partial<Parameters<typeof saveProduct>[2]> = {}) => {
    const p = await saveProduct(db, by, { name, code: "", categoryId: await ensureCategory(db, by.branchId, "Shirts"), subcategoryId: null, brand: "", fabric: "", pattern: "", fit: "", unit: "pcs", description: "", offer: 0, supplierId: null, variants: sizes.map(([size, opening]) => ({ size, colour: "Sky", sku: "", barcode: "", cost, price, mrp: price, wholesale: 0, reorder: 2, opening })), ...more });
    const v = await db.query.variants.findMany({ where: (v, { eq }) => eq(v.productId, p.id), orderBy: (v, { asc }) => asc(v.sort) });
    return { ...p, v };
  };
  const stock = async (id: number) => (await db.query.variants.findFirst({ where: (v, { eq }) => eq(v.id, id) }))!.stock;
  return { db, a, b, c1, c2, c3, owner, cashier, who, till, there, product, stock };
}
