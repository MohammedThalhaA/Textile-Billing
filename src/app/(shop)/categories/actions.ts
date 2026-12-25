"use server";

import { read, someId, text, yes, z } from "@/lib/fields";
import { Stop } from "@/lib/stop";
import { save } from "@/server/core";
import { ensureCategory, removeCategory, saveCategory } from "@/server/products";
import { log } from "@/server/shared";
import { readSheet } from "@/server/sheet";
import { t } from "@/db";
import { eq } from "drizzle-orm";

export async function putCategory(form: FormData) {
  return save("products.edit", null, async (tx, who) => {
    const x = read(z.object({ id: someId, name: text("Category name", { need: true, max: 60 }), parentId: someId, description: text("Description"), active: yes }), form);
    const c = await saveCategory(tx, who, x);
    await log(tx, who, x.id ? "Changed a category" : "Added a category", c.name);
    return { say: `${c.name} is saved.`, go: `/categories?id=${c.id}` };
  });
}
export async function dropCategory(id: number) {
  return save("products.edit", null, async (tx, who) => {
    await removeCategory(tx, who, Number(id));
    return { say: "The category is deleted.", go: "/categories" };
  });
}
/** Columns: Category Name, Parent Category, Status */
export async function importCategories(form: FormData) {
  return save("products.edit", null, async (tx, who) => {
    const file = form.get("file");
    if (!(file instanceof File)) throw new Stop("Choose a file.");
    const { heads, rows } = await readSheet(file);
    const at = (r: RegExp) => heads.findIndex((h) => r.test(h.toLowerCase()));
    const parent = at(/parent|main/), status = at(/status|active/);
    const name = heads.findIndex((h, i) => i !== parent && /categor|name/.test(h.toLowerCase()));
    if (name < 0) throw new Stop('The file needs a column "Category Name".');
    const seen = new Set<string>();
    for (const r of rows) {
      if (!r[name]) continue;
      const p = parent >= 0 ? r[parent] : "";
      const key = `${p}|${r[name]}`.toLowerCase();
      if (seen.has(key)) throw new Stop(`"${r[name]}" is in the file twice.`);
      seen.add(key);
      const id = await ensureCategory(tx, who.branchId, r[name], p ? await ensureCategory(tx, who.branchId, p) : null);
      if (status >= 0 && /inactive|off|no/i.test(r[status])) await tx.update(t.categories).set({ active: false }).where(eq(t.categories.id, id));
    }
    await log(tx, who, "Imported categories", file.name, String(seen.size));
    return { say: `${seen.size} categories are in.` };
  });
}
