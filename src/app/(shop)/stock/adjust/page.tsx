import { and, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { num, when } from "@/lib/format";
import { need } from "@/server/core";
import { itemsOf } from "@/server/items";
import { Empty, Named, one, Page, Table, type Query } from "@/ui/parts";
import { Adjust } from "./adjust";

export const metadata: Metadata = { title: "Stock adjustment" };
export default async function StockAdjustment({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("stock", "stock");
  const productId = Number(one((await searchParams).product)) || 0;
  const [items, before] = await Promise.all([
    productId ? itemsOf(db, me.branchId, { productId }) : [],
    db.select({ m: t.moves, name: t.products.name, size: t.variants.size, colour: t.variants.colour, who: t.users.name }).from(t.moves).innerJoin(t.variants, eq(t.variants.id, t.moves.variantId)).innerJoin(t.products, eq(t.products.id, t.variants.productId)).leftJoin(t.users, eq(t.users.id, t.moves.userId))
      .where(and(eq(t.moves.branchId, me.branchId), eq(t.moves.kind, "adjust"))).orderBy(desc(t.moves.id)).limit(25),
  ]);
  return (
    <Page title="Stock adjustment">
      <Adjust key={items.map((i) => `${i.id}:${i.stock}`).join()} items={items}>
        <h3 className="title">Done before</h3>
        <Table cols={["Number", "Product", "Reason", ">Before", ">After", ">Change", "Who"]} empty={<Empty icon="edit" title="Nothing adjusted yet">Corrections of the stock are listed here.</Empty>} rows={before.map(({ m, ...p }) => ({
          key: m.id, cells: [<Named key="n" name={m.ref} small={when(m.at)} />, [p.name, p.colour, p.size].filter(Boolean).join(", "), m.reason, num(m.before), num(m.after), <strong key="c" className={m.qty < 0 ? "minus" : ""}>{m.qty > 0 ? "+" : ""}{num(m.qty)}</strong>, p.who],
        }))} />
      </Adjust>
    </Page>
  );
}
