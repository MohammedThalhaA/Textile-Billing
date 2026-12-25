import { and, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { many, num, rs, short } from "@/lib/format";
import { may, need } from "@/server/core";
import { categoryList, productList, variantsOfProducts } from "@/server/products";
import { Btn, Empty, link, Named, one, Page, Pager, Picks, State, Table, Tiles, ToolLink, Tools, type Query, type Tile } from "@/ui/parts";
import { Find } from "@/ui/form";
import { SizeMatrix } from "../products/matrix";
import { StockTabs } from "./tabs";

export const metadata: Metadata = { title: "Stock" };
export default async function Stock({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("products");
  const q = await searchParams;
  const value = me.role !== "cashier" || set.rules.cashierProfit;
  const [cats, list, [s]] = await Promise.all([
    categoryList(db, me.branchId),
    productList(db, me.branchId, { q: one(q.q), categoryId: Number(one(q.cat)) || undefined, only: one(q.only), page: Number(one(q.page)) || 1 }),
    db.select({
      n: sql<number>`coalesce(sum(${t.variants.stock}), 0)::int`, cost: sql<number>`coalesce(sum(greatest(${t.variants.stock}, 0) * ${t.variants.cost}), 0)::float8`, sell: sql<number>`coalesce(sum(greatest(${t.variants.stock}, 0) * ${t.variants.price}), 0)::float8`,
      low: sql<number>`(count(*) filter (where ${t.variants.stock} > 0 and ${t.variants.stock} < ${t.variants.reorder}))::int`, out: sql<number>`(count(*) filter (where ${t.variants.stock} <= 0))::int`,
    }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(eq(t.variants.branchId, me.branchId), eq(t.variants.active, true), eq(t.products.active, true))),
  ]);
  const openId = Number(one(q.id));
  const sizes = await variantsOfProducts(db, openId ? [openId] : []);
  const pick = (name: string, change: Record<string, string | number | null>, on: boolean) => ({ name, href: link("/stock", q, { page: null, id: null, cat: null, only: null, ...change }), on });
  return (
    <Page title="Stock" top={<StockTabs db={db} me={me} set={set} at="stock" />} tools={<><Btn href="/export/stock" icon="sheet" line>Excel</Btn>{may(me, "buy", set) && set.modules.buying ? <Btn href="/purchases/new" icon="plus">Add stock</Btn> : null}</>}>
      <div className="fields gap">
        <Tiles list={[["box", "Pieces in the shop", num(s.n)], ...(value ? [["wallet", "Value at cost", short(s.cost)] satisfies Tile] : []), ["tag", "Value at selling price", short(s.sell)], ["warn", "Low sizes", num(s.low)], ["minus", "Sizes that are out", num(s.out)]]} />
        <Find hint="Name, article number or barcode|Name, article or barcode" />
        <Picks items={[pick("All", {}, !one(q.cat) && !one(q.only)), pick("Low", { only: "low" }, one(q.only) === "low"), pick("Size missing", { only: "missing" }, one(q.only) === "missing"), pick("Sold out", { only: "out" }, one(q.only) === "out"), ...cats.filter((c) => !c.parentId && c.active).map((c) => pick(c.name, { cat: c.id }, one(q.cat) === String(c.id)))]} />
        <Table cols={["Product", "Category", ">Sizes", ">Stock", "Status", ">Tell below", ...(value ? [">Unit cost", ">Value"] : []), "Supplier", "!Actions"]} empty={<Empty icon="box" title="Nothing here">{one(q.q) ? "Try fewer letters." : "Stock comes in with a purchase, an import or the opening stock of a product."}</Empty>} rows={list.rows.map((p) => {
          const stock = p.stock ?? 0, out = p.out ?? 0;
          return {
            key: p.id, on: p.id === openId,
            cells: [<Named key="n" name={p.name} small={p.code} photo={p.photoId} art={p.art} href={link("/stock", q, { id: p.id === openId ? null : p.id })} />, p.category, p.n ?? 0, <strong key="s">{num(stock)}</strong>,
              stock <= 0 ? <State is="late">Out</State> : out ? <State is="due">{many(out, "size")} out</State> : p.low ? <State is="due">{many(p.low, "size")} low</State> : <State>Good</State>, p.reorder ?? 0, ...(value ? [rs(p.unitCost ?? 0), rs(p.cost ?? 0)] : []), p.supplier,
              <Tools key="a">{set.modules.stock ? <ToolLink href={`/stock/ledger?product=${p.id}`} icon="eye" label={`Ledger of ${p.name}`} /> : null}{set.modules.stock && may(me, "stock", set) ? <ToolLink href={`/stock/adjust?product=${p.id}`} icon="edit" label={`Adjust ${p.name}`} /> : null}</Tools>],
            inside: p.id === openId ? <SizeMatrix sizes={sizes} /> : undefined,
          };
        })} />
        <Pager path="/stock" query={q} page={list.page} size={list.size} all={list.all} />
      </div>
    </Page>
  );
}
