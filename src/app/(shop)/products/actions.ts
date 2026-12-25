"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { t } from "@/db";
import { idOf, paise, percentOf, read, someId, text, whole, yes, z } from "@/lib/fields";
import { many } from "@/lib/format";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { keepFile } from "@/server/files";
import { barcodeFree, ensureCategory, removeProduct, saveProduct, switchProduct } from "@/server/products";
import { log, once } from "@/server/shared";

const variant = z.object({
  id: someId, size: text("Size", { max: 20 }), colour: text("Colour", { max: 40 }), sku: text("SKU", { max: 40 }), barcode: text("Barcode", { max: 40 }), cost: paise("Cost"), price: paise("Selling price"), mrp: paise("MRP"), wholesale: paise("Wholesale price"),
  reorder: whole("Tell me below"), opening: whole("Pieces to start with", { max: 100000 }),
});
const product = z.object({
  id: someId, name: text("Product name", { need: true, max: 120 }), code: text("Article number", { max: 30 }), categoryId: text("Category"), newCategory: text("New category", { max: 60 }), subcategoryId: text("Subcategory"), newSub: text("New subcategory", { max: 60 }),
  brand: text("Brand", { max: 60 }), fabric: text("Fabric", { max: 60 }), pattern: text("Pattern", { max: 60 }), fit: text("Fit", { max: 60 }), unit: text("Unit", { need: true, max: 12 }), description: text("Description", { max: 500 }), offer: percentOf("Offer"), supplierId: someId, tags: yes,
  rows: z.string().transform((s, c) => { try { return JSON.parse(s); } catch { c.addIssue({ code: "custom", message: "The sizes could not be read. Please try again." }); return []; } }).pipe(z.array(variant).max(400)),
});
export async function putProduct(form: FormData) {
  return save("products.edit", null, async (tx, who) => {
    await once(tx, form);
    const x = read(product, form);
    let categoryId = Number(x.categoryId) || 0, subcategoryId = Number(x.subcategoryId) || null;
    if (x.categoryId === "new") {
      if (!x.newCategory) throw new Stop("Write the name of the new category.", { field: "newCategory" });
      categoryId = await ensureCategory(tx, who.branchId, x.newCategory);
      subcategoryId = null;
    }
    if (!categoryId) throw new Stop("Choose the category.", { field: "categoryId" });
    if (x.subcategoryId === "new" && x.newSub) subcategoryId = await ensureCategory(tx, who.branchId, x.newSub, categoryId);
    for (const v of x.rows) if (v.barcode) {
      const other = await barcodeFree(tx, who.branchId, v.barcode, v.id ?? 0);
      if (other) throw new Stop(`Barcode ${v.barcode} belongs to ${other}.`);
    }
    const photoId = await keepFile(tx, who, form.get("photo"), { open: true });
    const p = await saveProduct(tx, who, { ...x, categoryId, subcategoryId, photoId, variants: x.rows });
    return { say: `${p.name} is saved.`, go: x.tags ? `/products/tags?product=${p.id}` : `/products?id=${p.id}&q=${encodeURIComponent(p.code)}` };
  });
}
export async function dropProduct(id: number) {
  return save("products.edit", null, async (tx, who) => { await removeProduct(tx, who, Number(id)); return { say: "The product is deleted.", go: "/products" }; });
}
export async function turnProduct(id: number, active: boolean) {
  return save("products.edit", null, async (tx, who) => { await switchProduct(tx, who, Number(id), !!active); return { say: active ? "The product is back." : "The product is switched off. Old bills still show it." }; });
}
export async function putBarcode(form: FormData) {
  return save("products.edit", null, async (tx, who) => {
    const x = read(z.object({ id: idOf("the size"), barcode: text("Barcode", { need: true, max: 40 }) }), form);
    if (!/^[\x21-\x7e]+$/.test(x.barcode)) throw new Stop("This is not a barcode.");
    const [v] = await tx.update(t.variants).set({ barcode: x.barcode }).where(and(eq(t.variants.id, x.id), eq(t.variants.branchId, who.branchId))).returning();
    if (!v) throw new Stop("This size is not there any more.");
    return { say: `${x.barcode} belongs to this size now.` };
  });
}
/** Changes the price of many products at once */
export async function changePrices(form: FormData) {
  return save("products.edit", null, async (tx, who) => {
    await once(tx, form);
    const x = read(z.object({ categoryId: someId, way: z.enum(["up", "down", "offer"]), percent: percentOf("Percent") }), form);
    if (!x.percent && x.way !== "offer") throw new Stop("Write by how many percent.", { field: "percent" });
    const mine = and(eq(t.products.branchId, who.branchId), eq(t.products.active, true), x.categoryId ? sql`(${t.products.categoryId} = ${x.categoryId} or ${t.products.subcategoryId} = ${x.categoryId})` : undefined);
    const list = await tx.select({ id: t.products.id }).from(t.products).where(mine);
    if (!list.length) throw new Stop("No product is in this category.");
    if (x.way === "offer") await tx.update(t.products).set({ offer: x.percent }).where(mine);
    else {
      const k = 10000 + (x.way === "up" ? x.percent : -x.percent);
      // To the full rupee, and never above the MRP
      await tx.update(t.variants).set({ price: sql`least(greatest(round(${t.variants.price} * ${k}::numeric / 1000000) * 100, 100), case when ${t.variants.mrp} > 0 then greatest(${t.variants.mrp}, ${t.variants.price}) else 1e12 end)::bigint` }).where(inArray(t.variants.productId, list.map((p) => p.id)));
    }
    await log(tx, who, "Changed many prices", many(list.length, "product"), `${x.way} ${x.percent / 100}%`);
    return { say: `${many(list.length, "product")} ${list.length === 1 ? "is" : "are"} changed.` };
  });
}
/** Photos named by article number: OX-204.jpg */
export async function putPhoto(form: FormData) {
  return save<{ found: string | null }>("products.edit", null, async (tx, who) => {
    const file = form.get("photo");
    if (!(file instanceof File)) throw new Stop("No photo.");
    const code = file.name.replace(/\.\w+$/, "").trim().toLowerCase();
    const [p] = await tx.select().from(t.products).where(and(eq(t.products.branchId, who.branchId), sql`lower(${t.products.code}) in (${code}, ${code.replace(/[ _-]\d$/, "")})`)).limit(1);
    if (!p) return { data: { found: null } };
    await tx.update(t.products).set({ photoId: await keepFile(tx, who, file, { open: true }) }).where(eq(t.products.id, p.id));
    return { data: { found: p.name } };
  });
}
