"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import { t } from "@/db";
import { day, oneOf, paise, read, text, whole, yes, z } from "@/lib/fields";
import { many } from "@/lib/format";
import { cleanSize, guessMap, toLines } from "@/lib/importing";
import { wayOf } from "@/lib/prices";
import { cleanBill, findArticle, findSupplier, type Match, type ReadBill, type ReadLine } from "@/lib/reading";
import { payModes } from "@/lib/rules";
import { Stop, type Done } from "@/lib/stop";
import { cancelPurchase, createPurchase } from "@/server/buying";
import { db, may, me, problem, save, settings } from "@/server/core";
import { fileIn, keepFile } from "@/server/files";
import { itemsOf, type Item } from "@/server/items";
import { addSizes, ensureCategory, saveProduct } from "@/server/products";
import { articles, mayRead, readBill, readingWord } from "@/server/reading";
import { log, once } from "@/server/shared";
import { readSheet } from "@/server/sheet";

const line = z.object({ variantId: whole("Item", { min: 1 }), billed: whole("Billed"), received: whole("Received"), rate: paise("Buying price"), off: paise("Discount"), price: paise("Selling price") });
const purchase = z.object({
  supplierId: whole("Supplier", { need: true }), invoice: text("Their bill number", { need: true, max: 40 }), invoiceDay: day("Bill date"), day: day("Purchase date"), off: paise("Discount"), other: paise("Transport"), note: text("Note", { max: 300 }),
  paid: paise("Paid now"), mode: oneOf(payModes, "how it is paid"), ref: text("Reference", { max: 60 }), drawer: yes, tags: yes, prices: text("Prices", { max: 10 }),
  lines: z.string().transform((s, c) => { try { return JSON.parse(s); } catch { c.addIssue({ code: "custom", message: "The items could not be read. Please try again." }); return []; } }).pipe(z.array(line).max(2000)),
});
export async function putPurchase(form: FormData) {
  return save("buy", "buying", async (tx, who, set) => {
    await once(tx, form);
    const x = read(purchase, form);
    const fileId = await keepFile(tx, who, form.get("file"), { pdf: true });
    const p = await createPurchase(tx, who, { ...x, prices: wayOf(x.prices), fileId });
    return { say: `${p.code} is saved, ${many(p.pieces, "piece")} are in.${p.fresh ? ` ${many(p.fresh, "size")} got a new barcode for the new price.` : ""}`, go: x.tags && set.modules.tags ? `/products/tags?purchase=${p.id}` : `/purchases?id=${p.id}` };
  });
}
export async function dropPurchase(id: number) {
  return save("buy.cancel", "buying", async (tx, who) => {
    const p = await cancelPurchase(tx, who, Number(id));
    return { say: `${p.code} is cancelled, its pieces are out of the stock.` };
  });
}

/** A new article, without leaving the purchase */
export async function quickProduct(form: FormData) {
  return save<Item[]>("products.edit", null, async (tx, who) => {
    await once(tx, form);
    const x = read(z.object({ name: text("Product name", { need: true, max: 120 }), category: text("Category", { need: true, max: 60 }), brand: text("Brand", { max: 60 }), colours: text("Colours"), sizes: text("Sizes"), cost: paise("Buying price", { min: 1 }), price: paise("Selling price", { min: 1 }), mrp: paise("MRP") }), form);
    const list = (s: string, by: RegExp) => { const l = [...new Set(s.split(by).map((v) => v.trim()).filter(Boolean))]; return l.length ? l : [""]; };
    const p = await saveProduct(tx, who, {
      name: x.name, code: "", categoryId: await ensureCategory(tx, who.branchId, x.category), subcategoryId: null, brand: x.brand, fabric: "", pattern: "", fit: "", unit: "pcs", description: "", offer: 0, supplierId: null,
      variants: list(x.colours, /[,;/]+/).flatMap((colour) => list(x.sizes, /[,;/\s]+/).map((size) => ({ size: cleanSize(size).size, colour, sku: "", barcode: "", cost: x.cost, price: x.price, mrp: x.mrp, wholesale: 0, reorder: 2, opening: 0 }))),
    });
    return { say: `${p.name} is in the shop now as ${p.code}.`, data: await itemsOf(tx, who.branchId, { productId: p.id }) };
  });
}

/** More sizes of an article that the shop has already */
export async function moreSizes(productId: number, colour: string, sizes: string[], cost: number) {
  return save<Item[]>("products.edit", null, async (tx, who) => {
    const x = read(z.object({ productId: whole("Product", { min: 1 }), colour: text("Colour", { max: 40 }), sizes: z.array(text("Size", { max: 20 })).min(1).max(40), cost: whole("Buying price", { max: 1e11 }) }), { productId, colour, sizes, cost });
    const hue = await addSizes(tx, who, x.productId, x.colour, x.sizes, x.cost);
    const data = await itemsOf(tx, who.branchId, { productId: x.productId });
    return { say: `${[data[0].name, hue, x.sizes.filter(Boolean).join(" ")].filter(Boolean).join(", ")} is in the shop now.`, data };
  });
}

/** What stands on a bill or in a file and is not in the shop yet. With a product number only sizes are missing, or with `hue` a whole colour. */
export type Lost = { productId: number | null; hue: boolean; name: string; colour: string; sizes: { size: string; qty: number }[]; cost: number; price: number };
export type Read = { lines: { item: Item; qty: number; cost: number; price: number }[]; lost: Lost[] };
/** Items of a purchase from the Excel file of the supplier. Finds them by barcode, or by article, colour and size. */
export async function readItems(form: FormData) {
  return save<Read>("buy", "buying", async (tx, who) => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new Stop("Choose a file.");
    const { heads, rows, first } = await readSheet(file);
    if (rows.length > 3000) throw new Stop("This file is too long for one purchase.");
    const all = toLines({ heads, raw: rows, first, map: guessMap(heads, rows), edits: {}, options: { sizes: "ok" } }).filter((l) => l.qty > 0);
    if (!all.length) throw new Stop("No item with pieces was found in this file. It needs the columns Article or Barcode, Size, Pieces and Cost.");
    const have = await tx.select({ id: t.variants.id, productId: t.variants.productId, barcode: t.variants.barcode, sku: sql<string>`lower(${t.variants.sku})`, size: sql<string>`lower(${t.variants.size})`, colour: sql<string>`lower(${t.variants.colour})`, code: sql<string>`lower(${t.products.code})`, name: sql<string>`lower(${t.products.name})` })
      .from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(eq(t.variants.branchId, who.branchId), eq(t.variants.active, true))).orderBy(asc(t.variants.old), asc(t.variants.id));
    const found = new Map<number, { qty: number; cost: number; price: number }>(), lost: Read["lost"] = [];
    for (const l of all) {
      const low = (s: string) => s.toLowerCase();
      const hit = (l.barcode && have.find((h) => h.barcode === l.barcode)) || have.find((h) => (l.code ? h.code === low(l.code) || h.sku === low(l.code) : h.name === low(l.name)) && (h.size === low(l.size) || h.sku === low(l.code)) && (!l.colour || h.colour === low(l.colour)));
      if (!hit) {
        const near = have.find((h) => (l.code ? h.code === low(l.code) : h.name === low(l.name))), name = l.name || l.code;
        const was = lost.find((x) => x.productId === (near?.productId ?? null) && x.name === name && x.colour === l.colour);
        if (was) was.sizes.push({ size: l.size, qty: l.qty });
        else lost.push({ productId: near?.productId ?? null, hue: !!near && !!l.colour && !have.some((h) => h.productId === near.productId && h.colour === low(l.colour)), name, colour: l.colour, sizes: [{ size: l.size, qty: l.qty }], cost: l.cost, price: l.price });
        continue;
      }
      const f = found.get(hit.id);
      found.set(hit.id, { qty: (f?.qty ?? 0) + l.qty, cost: l.cost || f?.cost || 0, price: l.price || f?.price || 0 });
    }
    const items = await itemsOf(tx, who.branchId, { ids: [...found.keys()] });
    return { data: { lines: items.map((item) => ({ item, ...found.get(item.id)! })), lost } };
  });
}

/* ---------- The photo of a bill ---------- */
export type Found = Omit<ReadBill, "lines"> & { supplierId: number; lines: (ReadLine & { match: Match | null })[]; items: Item[] };
/** Reading takes half a minute, so it does not stand inside a transaction like everything that is saved */
export async function readPhoto(form: FormData): Promise<Done<Found>> {
  const who = await me();
  if (!who) return { ok: false, error: "You were signed out. Please sign in again." };
  const set = await settings();
  if (!may(who, "buy", set)) return { ok: false, error: "You are not allowed to do this. Please ask the manager." };
  if (!set.modules.photo || !set.modules.buying) return { ok: false, error: "This part is switched off in the settings." };
  try {
    const all = await db(), file = await fileIn(form.get("file"), true);
    if (!file) throw new Stop("Choose a photo or a PDF.");
    await mayRead(all, who.branchId);
    const bill = cleanBill(await readBill(file));
    const [list, suppliers] = await Promise.all([articles(all, who.branchId), all.select({ id: t.suppliers.id, name: t.suppliers.name, phone: t.suppliers.phone }).from(t.suppliers).where(and(eq(t.suppliers.branchId, who.branchId), eq(t.suppliers.active, true)))]);
    const lines = bill.lines.map((l) => ({ ...l, match: findArticle(l, list) }));
    const items = (await Promise.all([...new Set(lines.flatMap((l) => (l.match ? [l.match.productId] : [])))].map((productId) => itemsOf(all, who.branchId, { productId })))).flat();
    await log(all, who, readingWord, bill.invoice, [bill.supplier, many(lines.length, "line")].filter(Boolean).join(", "));
    return { ok: true, data: { ...bill, supplierId: findSupplier(bill, suppliers), lines, items } };
  } catch (e) {
    return problem(e);
  }
}
