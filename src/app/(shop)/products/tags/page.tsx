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
  const productId = Number(one(q.product)) || 0, purchaseId = Number(one(q.purchase)) || 0;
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
  return <Page title="Price tags" tools={from ? <span className="soft">From purchase {from}</span> : null}><Tags start={start} shop={set.shop.name} look={set.tags} /></Page>;
}
