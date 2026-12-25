import type { Metadata } from "next";
import { today } from "@/lib/format";
import { supplierList } from "@/server/buying";
import { may, need } from "@/server/core";
import { itemsOf } from "@/server/items";
import { openShift } from "@/server/money";
import { categoryList } from "@/server/products";
import { one, type Query } from "@/ui/parts";
import { PurchaseForm } from "./form";

export const metadata: Metadata = { title: "New purchase" };
export default async function NewPurchase({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("buy", "buying"), q = await searchParams;
  // From the order list: ?order=12x4,15x2 are the sizes and pieces that were ordered
  const wanted = new Map(one(q.order).split(",").map((x) => x.split("x").map(Number)).filter(([id, n]) => id > 0 && n > 0).slice(0, 300) as [number, number][]);
  const asked = wanted.size ? await itemsOf(db, me.branchId, { ids: [...wanted.keys()] }) : [];
  const all = (await Promise.all([...new Set(asked.map((i) => i.productId))].map((productId) => itemsOf(db, me.branchId, { productId })))).flat();
  const [suppliers, cats, shift] = await Promise.all([supplierList(db, me.branchId), categoryList(db, me.branchId), openShift(db, me.id, me.branchId)]);
  return <PurchaseForm suppliers={suppliers.map(({ id, name, due, advance }) => ({ id, name, due, advance }))} cats={cats.filter((c) => !c.parentId && c.active).map((c) => c.name)} today={today()} start={Number(one(q.supplier)) || 0} order={asked.length ? { list: asked.map((item) => ({ item, qty: wanted.get(item.id)!, cost: 0, price: 0 })), all } : null} canAdd={may(me, "products.edit", set)} canPeople={may(me, "people", set)} drawer={!!shift} tags={set.modules.tags} damage={set.modules.damage} photos={set.modules.photo} place={me.branchId} />;
}
