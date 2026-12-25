"use server";

import { and, desc, eq, ne } from "drizzle-orm";
import { t, type Tx } from "@/db";
import { many } from "@/lib/format";
import { askSupplier, guessMap, supplierChosen, targets } from "@/lib/importing";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { checkImport, runImport, undoImport } from "@/server/importing";
import { log } from "@/server/shared";
import { readSheet } from "@/server/sheet";

const mine = async (tx: Tx, who: { branchId: number }, id: number) => {
  const [x] = await tx.select().from(t.imports).where(and(eq(t.imports.id, Number(id) || 0), eq(t.imports.branchId, who.branchId))).for("update");
  if (!x) throw new Stop("This import is not there any more.");
  if (x.status === "done" || x.status === "undone") throw new Stop("This import is finished already.");
  return x;
};
export async function takeFile(form: FormData) {
  return save("products.edit", "import", async (tx, who) => {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new Stop("Choose the file first.");
    const { heads, rows, first } = await readSheet(file);
    // The same columns as last time: the choice of last time
    const [before] = await tx.select({ map: t.imports.map, options: t.imports.options }).from(t.imports).where(and(eq(t.imports.branchId, who.branchId), ne(t.imports.status, "match"), eq(t.imports.heads, heads))).orderBy(desc(t.imports.id)).limit(1);
    const { missing = "", stock = "add", category = "" } = before?.options ?? {};
    const guess = guessMap(heads, rows);
    // Files that came in before the software knew suppliers have that column left out
    const map = before && !before.map.includes("supplier") ? before.map.map((m, i) => (m === "skip" && guess[i] === "supplier" ? "supplier" : m)) : before?.map ?? guess;
    const [x] = await tx.insert(t.imports).values({ branchId: who.branchId, userId: who.id, name: file.name.slice(0, 120), heads, raw: rows, map, options: { first: String(first), missing, stock, category, known: before ? "yes" : "" } }).returning({ id: t.imports.id });
    return { go: `/products/import/${x.id}` };
  });
}
export async function putMap(id: number, map: string[]) {
  return save("products.edit", "import", async (tx, who) => {
    const x = await mine(tx, who, id);
    const clean = x.heads.map((_, i) => { const m = String(map[i] ?? "skip"); return m in targets || /^size:.{1,20}$/.test(m) ? m : "skip"; });
    const twice = clean.find((m, i) => m !== "skip" && clean.indexOf(m) !== i);
    if (twice) throw new Stop(`Two columns stand for "${targets[twice as "name"] ?? twice}". Leave one of them out.`);
    await tx.update(t.imports).set({ map: clean }).where(eq(t.imports.id, x.id));
  });
}
export async function toCheck(id: number, supplier?: string) {
  return save("products.edit", "import", async (tx, who, set) => {
    const x = await mine(tx, who, id);
    if (!x.map.includes("name") && !x.map.includes("code")) throw new Stop("Which column holds the product name?");
    if (!["price", "mrp", "cost"].some((m) => x.map.includes(m))) throw new Stop("Which column holds the price?");
    const options = typeof supplier === "string" ? { ...x.options, supplier: supplier.slice(0, 84) } : x.options;
    if (set.modules.buying && !supplierChosen(options.supplier) && (await checkImport(tx, x)).some((l) => !l.supplier)) throw new Stop(askSupplier);
    await tx.update(t.imports).set({ status: "check", options }).where(eq(t.imports.id, x.id));
    return { go: `/products/import/${x.id}?step=check` };
  });
}
export async function putOption(id: number, options: Record<string, string>) {
  return save("products.edit", "import", async (tx, who) => {
    const x = await mine(tx, who, id);
    const next = { ...x.options };
    for (const k of ["missing", "stock", "prices", "sizes", "category", "supplier"]) if (typeof options[k] === "string") next[k] = options[k].slice(0, k === "supplier" ? 84 : 60);
    await tx.update(t.imports).set({ options: next }).where(eq(t.imports.id, x.id));
  });
}
export async function putCell(id: number, key: string, field: string, value: string) {
  return save("products.edit", "import", async (tx, who) => {
    const x = await mine(tx, who, id);
    if (!/^\d+\|/.test(key) || !["name", "size", "price", "cost", "mrp", "qty", "barcode", "category", "colour"].includes(field)) throw new Stop("This cell cannot be changed.");
    await tx.update(t.imports).set({ edits: { ...x.edits, [`${key}|${field}`.slice(0, 120)]: String(value).slice(0, 120) } }).where(eq(t.imports.id, x.id));
  });
}
export async function doImport(id: number) {
  return save("products.edit", "import", async (tx, who, set) => {
    const x = await mine(tx, who, id);
    const r = await runImport(tx, who, x, set.modules.buying);
    return { say: `${many(r.products, "new product")} and ${many(r.pieces, "piece")} are in.`, go: `/products/import/${x.id}` };
  });
}
export async function takeBack(id: number) {
  return save("products.edit", "import", async (tx, who) => {
    const n = await undoImport(tx, who, Number(id));
    return { say: `The import is taken back${n ? `, ${many(n, "product")} ${n === 1 ? "is" : "are"} out again` : ""}.` };
  });
}
export async function dropImport(id: number) {
  return save("products.edit", "import", async (tx, who) => {
    const x = await mine(tx, who, id);
    await tx.delete(t.imports).where(eq(t.imports.id, x.id));
    await log(tx, who, "Put an import away", x.name);
    return { say: "The file is put away.", go: "/products/import" };
  });
}
