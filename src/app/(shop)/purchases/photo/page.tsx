import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { t } from "@/db";
import { today } from "@/lib/format";
import { may, need } from "@/server/core";
import { categoryList } from "@/server/products";
import { Reader } from "./reader";

export const metadata: Metadata = { title: "Read a bill photo" };
/** Reading a long bill takes its time. Cloud servers would stop earlier without this. */
export const maxDuration = 120;
export default async function BillPhoto() {
  const { me, set, db } = await need("buy", "photo");
  const [suppliers, cats] = await Promise.all([db.select({ id: t.suppliers.id, name: t.suppliers.name }).from(t.suppliers).where(and(eq(t.suppliers.branchId, me.branchId), eq(t.suppliers.active, true))).orderBy(asc(t.suppliers.name)), categoryList(db, me.branchId)]);
  return <Reader suppliers={suppliers} cats={cats.filter((c) => !c.parentId && c.active).map((c) => c.name)} today={today()} canAdd={may(me, "products.edit", set)} canPeople={may(me, "people", set)} />;
}
