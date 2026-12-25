import { and, asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { t } from "@/db";
import { cleanSize, guessMap, toLines } from "@/lib/importing";
import { checkImport, runImport, undoImport } from "@/server/importing";
import { barcodeFree, productList, removeProduct, saveCategory, saveProduct } from "@/server/products";
import { moveStock } from "@/server/shared";
import { fromCsv, readSheet } from "@/server/sheet";
import { shop } from "./shop";

describe("reading a file", () => {
  it("understands sizes as people write them", () => {
    expect(cleanSize("4O")).toEqual({ size: "40", clear: true });
    expect(cleanSize("Lrg").size).toBe("L");
    expect(cleanSize("38.0").size).toBe("38");
    expect(cleanSize("2XL").size).toBe("XXL");
    expect(cleanSize("3Z").clear).toBe(false);
    expect(cleanSize("5-6Y").clear).toBe(true);
  });
  it("guesses the columns", () => {
    const heads = ["Sl No", "Item Name", "Art No", "Brand", "Shade", "38", "40", "42", "Total Qty", "Type", "Pur Rate", "MRP", "Remarks"];
    const row = ["1", "Oxford shirt", "OX-204", "Sample", "Sky", "4", "8", "8", "20", "Slim", "780", "1799", "old"];
    expect(guessMap(heads, [row])).toEqual(["skip", "name", "code", "brand", "colour", "size:38", "size:40", "size:42", "skip", "fit", "cost", "mrp", "skip"]);
    expect(guessMap(["Product Name", "Size", "Barcode", "Qty", "Cost", "Selling Price", "Category Name"], [["a", "M", "1", "2", "3", "4", "Shirts"]])).toEqual(["name", "size", "barcode", "qty", "cost", "price", "category"]);
  });
  it("makes one line for each size, and fills articles that are written only once", () => {
    const wide = toLines({ heads: [], raw: [["OXFORD SHIRT", "4", "0", "8", "780", "1,499"]], first: 2, map: ["name", "size:38", "size:40", "size:42", "cost", "price"], edits: {}, options: {} });
    expect(wide.map((l) => [l.name, l.size, l.qty, l.cost, l.price])).toEqual([["Oxford Shirt", "38", 4, 78000, 149900], ["Oxford Shirt", "42", 8, 78000, 149900]]);
    const long = toLines({ heads: [], raw: [["Polo", "PT-1", "M", "2", "799"], ["", "", "L", "3", ""], ["TOTAL", "", "", "5", ""]], first: 2, map: ["name", "code", "size", "qty", "price"], edits: {}, options: {} });
    expect(long.map((l) => [l.code, l.size, l.qty, l.price, l.bad])).toEqual([["PT-1", "M", 2, 79900, null], ["PT-1", "L", 3, 79900, null]]);
  });
  it("says what is wrong, and a correction repairs it", () => {
    const x = { heads: [], raw: [["Shirt", "40", "", "111"], ["Shirt", "3Z", "900", "112"], ["Other", "40", "900", "111"], ["Ok", "40", "9 rupees", ""]], first: 2, map: ["name", "size", "price", "barcode"], edits: {} as Record<string, string>, options: {} };
    expect(toLines(x).map((l) => l.bad?.field)).toEqual(["price", "size", "barcode", "price"]);
    x.edits = { "0||price": "850", "1||size": "32", "2||barcode": "", "3||price": "9" };
    expect(toLines(x).map((l) => l.bad)).toEqual([null, null, null, null]);
  });
  it("takes the price from the cost or the MRP when it is missing", () => {
    const x = { heads: [], raw: [["Shirt", "500", "1299", ""]], first: 2, map: ["name", "cost", "mrp", "price"], edits: {}, options: { missing: "+90" } };
    expect(toLines(x)[0].price).toBe(95000);
    expect(toLines({ ...x, options: { missing: "mrp" } })[0].price).toBe(129900);
  });
  it("reads CSV with quotes, semicolons and Tamil words", async () => {
    expect(fromCsv(Buffer.from('a;b\r\n"x;1";"say ""hi"""\r\n'))).toEqual([["a", "b"], ["x;1", 'say "hi"']]);
    const r = await readSheet(new File(["My Shop,,\nName,Size,Price\nசட்டை,40,500\n"], "x.csv"));
    expect(r).toEqual({ heads: ["Name", "Size", "Price"], rows: [["சட்டை", "40", "500"]], first: 3 });
    await expect(readSheet(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])], "old.xls"))).rejects.toThrow("save it as .xlsx");
  });
});

describe("products in the shop", () => {
  let s: Awaited<ReturnType<typeof shop>>;
  beforeAll(async () => { s = await shop(); });
  it("gives numbers and barcodes by itself and writes the opening stock into the ledger", async () => {
    const p = await s.product("Oxford shirt", [["38", 4], ["40", 0]]);
    expect(p.code).toBe("OS-001");
    expect(p.v.map((v) => [v.sku, v.stock])).toEqual([["OS-001-SK-38", 4], ["OS-001-SK-40", 0]]);
    expect(p.v[0].barcode).toMatch(/^2\d{9}$/);
    const moves = await s.db.select().from(t.moves).where(eq(t.moves.variantId, p.v[0].id));
    expect(moves).toMatchObject([{ qty: 4, before: 0, after: 4, kind: "opening" }]);
    expect(await barcodeFree(s.db, s.a.id, p.v[0].barcode)).toBe("Oxford shirt");
    expect(await barcodeFree(s.db, s.b.id, p.v[0].barcode)).toBeNull();
  });
  it("does not sell what is not there, and keeps the stock of another branch apart", async () => {
    const p = await s.product("Linen shirt", [["40", 2]]);
    await expect(s.db.transaction((tx) => moveStock(tx as never, s.who, s.a.id, { kind: "sale" }, [{ variantId: p.v[0].id, qty: -3 }]))).rejects.toThrow("Only 2 left");
    await expect(s.db.transaction((tx) => moveStock(tx as never, s.who, s.b.id, { kind: "sale" }, [{ variantId: p.v[0].id, qty: -1 }]))).rejects.toThrow("does not belong");
    expect(await s.stock(p.v[0].id)).toBe(2);
  });
  it("keeps a size that still has stock, and a product with a history", async () => {
    const p = await s.product("Chinos", [["30", 1], ["32", 0]]);
    const row = { ...p, subcategoryId: null, categoryId: p.categoryId!, variants: [{ ...p.v[1], opening: 0 }] };
    await expect(saveProduct(s.db, s.who, row)).rejects.toThrow("still has 1");
    await saveProduct(s.db, s.who, { ...row, variants: [{ ...p.v[0], opening: 0 }] });
    expect((await productList(s.db, s.a.id, { q: "chinos" })).rows[0].n).toBe(1);
    await expect(removeProduct(s.db, s.who, p.id)).rejects.toThrow("Switch it off");
  });
  it("allows two steps of categories only", async () => {
    const main = await saveCategory(s.db, s.who, { id: null, name: "Trousers", parentId: null, description: "", active: true });
    const sub = await saveCategory(s.db, s.who, { id: null, name: "Jeans", parentId: main.id, description: "", active: true });
    await expect(saveCategory(s.db, s.who, { id: null, name: "Slim", parentId: sub.id, description: "", active: true })).rejects.toThrow("Only two steps");
  });
  it("finds with every word: oxford sky 40", async () => {
    expect((await productList(s.db, s.a.id, { q: "oxf sky 40" })).rows.map((r) => r.name)).toEqual(["Oxford shirt"]);
    expect((await productList(s.db, s.a.id, { q: "oxford 99" })).rows).toEqual([]);
  });
});

describe("importing", () => {
  it("brings new products in, adds to what is there, and takes it back", async () => {
    const s = await shop();
    const p = await s.product("Polo", [["M", 5]], 79900, 39000, s.who, { code: "PT-1" });
    const raw = [["Polo", "PT-1", "Sky", "M", "3", "390", "850", ""], ["Polo", "PT-1", "Sky", "L", "4", "390", "850", "890123"], ["Kurta", "", "Cream", "40", "2", "900", "1999", ""], ["Kurta", "", "Cream", "40", "1", "900", "1999", ""], ["Bad", "", "", "40", "1", "900", "", ""]];
    const [x] = await s.db.insert(t.imports).values({ branchId: s.a.id, userId: s.owner.id, name: "list.xlsx", heads: raw[0], raw, map: ["name", "code", "colour", "size", "qty", "cost", "price", "barcode"], options: { first: "2" }, status: "check" }).returning();
    const lines = await checkImport(s.db, x);
    expect(lines.map((l) => l.other)).toEqual([true, false, false, false, false]);
    expect(lines.map((l) => [!!l.was, !!l.product, l.bad?.word])).toEqual([[true, true, undefined], [false, true, undefined], [false, false, undefined], [false, false, undefined], [false, false, "No price"]]);
    // Another price than in the shop: somebody has to say what happens
    await expect(s.db.transaction((tx) => runImport(tx as never, s.who, x))).rejects.toThrow("not the same as in the shop");
    const r = await s.db.transaction((tx) => runImport(tx as never, s.who, { ...x, options: { ...x.options, prices: "own" } }));
    expect(r).toEqual({ products: 1, pieces: 10 });
    // The old pieces keep their barcode and price, the new ones have their own
    expect(await s.stock(p.v[0].id)).toBe(5);
    const lots = await s.db.select().from(t.variants).where(and(eq(t.variants.productId, p.v[0].productId), eq(t.variants.size, "M"))).orderBy(asc(t.variants.id));
    expect(lots.map((l) => [l.price, l.stock, l.old, l.active])).toEqual([[79900, 5, true, true], [85000, 3, false, true]]);
    expect(lots[0].barcode).not.toBe(lots[1].barcode);
    expect((await s.db.select().from(t.variants).where(eq(t.variants.id, p.v[0].id)))[0].price).toBe(79900);
    const kurta = (await s.db.select().from(t.variants).where(eq(t.variants.colour, "Cream")))[0];
    expect(kurta).toMatchObject({ stock: 3, price: 199900, size: "40" });
    const sums = await s.db.select({ v: t.moves.variantId, n: sql<number>`sum(qty)::int` }).from(t.moves).groupBy(t.moves.variantId);
    for (const m of sums) expect(await s.stock(m.v)).toBe(m.n);
    await s.db.transaction((tx) => undoImport(tx as never, s.who, x.id));
    expect(await s.stock(p.v[0].id)).toBe(5);
    expect((await s.db.select().from(t.variants).where(eq(t.variants.id, p.v[0].id)))[0]).toMatchObject({ old: false, active: true, price: 79900 });
    expect((await productList(s.db, s.a.id, { q: "kurta" })).rows).toEqual([]);
  });
  it("adds to the old pieces and changes their price when the shop wants that", async () => {
    const s = await shop();
    const p = await s.product("Polo", [["M", 5]], 79900, 55000, s.who, { code: "PT-1" });
    const raw = [["Polo", "PT-1", "Sky", "M", "3", "650", "899"]];
    const [x] = await s.db.insert(t.imports).values({ branchId: s.a.id, userId: s.owner.id, name: "list.xlsx", heads: raw[0], raw, map: ["name", "code", "colour", "size", "qty", "cost", "price"], options: { first: "2", prices: "all" }, status: "check" }).returning();
    await s.db.transaction((tx) => runImport(tx as never, s.who, x));
    expect((await s.db.select().from(t.variants).where(eq(t.variants.productId, p.v[0].productId))).map((v) => [v.stock, v.cost, v.price])).toEqual([[8, 65000, 89900]]);
  });
  it("cannot be taken back after a sale", async () => {
    const s = await shop();
    const raw = [["Belt", "34", "5", "699"]];
    const [x] = await s.db.insert(t.imports).values({ branchId: s.a.id, userId: s.owner.id, name: "belts.csv", heads: raw[0], raw, map: ["name", "size", "qty", "price"], options: { first: "2" }, status: "check" }).returning();
    await s.db.transaction((tx) => runImport(tx as never, s.who, x));
    const [v] = await s.db.select().from(t.variants);
    await moveStock(s.db, s.who, s.a.id, { kind: "sale" }, [{ variantId: v.id, qty: -1 }]);
    await expect(s.db.transaction((tx) => undoImport(tx as never, s.who, x.id))).rejects.toThrow("was sold or moved");
  });
  it("is quick with a large list", async () => {
    const s = await shop();
    const raw = Array.from({ length: 6000 }, (_, i) => [`Shirt ${Math.floor(i / 6)}`, `A-${Math.floor(i / 6)}`, "Shirts", String(38 + (i % 6) * 2), "3", "400", "899"]);
    const [x] = await s.db.insert(t.imports).values({ branchId: s.a.id, userId: s.owner.id, name: "big.xlsx", heads: raw[0], raw, map: ["name", "code", "category", "size", "qty", "cost", "price"], options: { first: "2" }, status: "check" }).returning();
    const at = Date.now();
    expect(await s.db.transaction((tx) => runImport(tx as never, s.who, x))).toEqual({ products: 1000, pieces: 18000 });
    console.log("6000 rows in", Date.now() - at, "ms");
    expect(Date.now() - at).toBeLessThan(30000);
  });
});
