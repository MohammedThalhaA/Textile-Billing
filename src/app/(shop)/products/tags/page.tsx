import type { Metadata } from "next";
import { need } from "@/server/core";
import { itemsOf } from "@/server/items";
import { one, Page, type Query } from "@/ui/parts";
import { inArray, and, eq } from "drizzle-orm";
import { t } from "@/db";
import { Tags } from "./tags";

export const metadata: Metadata = { title: "Price tags" };
export default async function PriceTags({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("products", "tags");
  const q = await searchParams;
  const productId = Number(one(q.product)) || 0, purchaseId = Number(one(q.purchase)) || 0, importId = Number(one(q.import)) || 0;
  let start: { item: Awaited<ReturnType<typeof itemsOf>>[number]; n: number }[] = [];
  let from = "";
  if (productId) start = (await itemsOf(db, me.branchId, { productId })).map((item) => ({ item, n: Math.max(1, item.stock) }));
  if (purchaseId) {
    const [p] = await db.select().from(t.purchases).where(and(eq(t.purchases.id, purchaseId), eq(t.purchases.branchId, me.branchId)));
    if (p) {
      const lines = await db.select().from(t.purchaseLines).where(inArray(t.purchaseLines.purchaseId, [p.id]));
      const items = await itemsOf(db, me.branchId, { ids: lines.map((l) => l.variantId) });
      start = items.map((item) => ({ item, n: lines.filter((l) => l.variantId === item.id).reduce((a, l) => a + l.received, 0) }));
      from = p.code;
    }
  }
  // Only what got a new barcode: the other articles of a file have their tags already
  if (importId) {
    const [x] = await db.select({ name: t.imports.name, result: t.imports.result }).from(t.imports).where(and(eq(t.imports.id, importId), eq(t.imports.branchId, me.branchId), eq(t.imports.status, "done")));
    const own: number[] = x ? JSON.parse(x.result).own ?? [] : [];
    if (own.length) {
      const came = await db.select({ id: t.moves.variantId, qty: t.moves.qty }).from(t.moves).where(and(eq(t.moves.branchId, me.branchId), eq(t.moves.kind, "import"), eq(t.moves.refId, importId), inArray(t.moves.variantId, own)));
      start = (await itemsOf(db, me.branchId, { ids: own })).map((item) => ({ item, n: came.filter((m) => m.id === item.id).reduce((a, m) => a + m.qty, 0) }));
      from = x.name;
    }
  }
  return <Page title="Price tags" tools={from ? <span className="soft">From {importId ? "the import" : "purchase"} {from}</span> : null}><Tags start={start} shop={set.shop.name} look={set.tags} /></Page>;
}
