import { count, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { many, money, rs, shortDay } from "@/lib/format";
import { may, need } from "@/server/core";
import { categoryList, productList, variantsOfProducts } from "@/server/products";
import { Btn, Empty, link, Named, one, Page, Pager, Picks, State, Table, ToolLink, Tools, type Query } from "@/ui/parts";
import { Act, Field, Fields, Find, Opener, Radios, Submit, WindowForm } from "@/ui/form";
import { changePrices, dropProduct, turnProduct } from "./actions";
import { SizeMatrix } from "./matrix";

export const metadata: Metadata = { title: "Product catalogue" };
export default async function Products({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("products");
  const q = await searchParams;
  const edit = may(me, "products.edit", set), profit = me.role !== "cashier" || set.rules.cashierProfit;
  const [cats, list, [any]] = await Promise.all([
    categoryList(db, me.branchId),
    productList(db, me.branchId, { q: one(q.q), categoryId: Number(one(q.cat)) || undefined, only: one(q.only), page: Number(one(q.page)) || 1 }),
    db.select({ n: count() }).from(t.products).where(eq(t.products.branchId, me.branchId)),
  ]);
  const openId = Number(one(q.id)) || (one(q.q) && list.rows.length === 1 ? list.rows[0].id : 0);
  const sizes = await variantsOfProducts(db, openId ? [openId] : []);
  const pick = (name: string, change: Record<string, string | number | null>, on: boolean) => ({ name, href: link("/products", q, { page: null, id: null, cat: null, only: null, ...change }), on });
  const tools = edit ? <>
    {set.modules.tags ? <Btn href="/products/tags" icon="tag" line>Print tags</Btn> : null}
    {set.modules.import ? <Btn href="/products/import" icon="sheet" line>Import</Btn> : null}
    <Opener button="Change prices" icon="rupee" line title="Change many prices" small="Prices go to the full rupee and never above the MRP.">
      <WindowForm action={changePrices}>
        <Radios name="way" label="How" value="up" items={[{ value: "up", name: "Prices up" }, { value: "down", name: "Prices down" }, { value: "offer", name: "Set an offer" }]} />
        <Fields><Field label="Percent*" name="percent" inputMode="decimal" /><Field label="Category" name="categoryId" options={[{ value: "", name: "All products" }, ...cats.map((c) => ({ value: c.id, name: c.parentId ? `${cats.find((m) => m.id === c.parentId)?.name}, ${c.name}` : c.name }))]} /></Fields>
        <Submit>Change the prices</Submit>
      </WindowForm>
    </Opener>
    <Btn href="/products/new" icon="plus">Add product</Btn>
  </> : null;
  return (
    <Page title="Product catalogue" tools={tools}>
      <div className="fields gap">
        <Find hint="Name, article number, brand, colour or barcode|Name, article or barcode" />
        <Picks items={[
          pick("All", {}, !one(q.cat) && !one(q.only)), ...cats.filter((c) => !c.parentId && c.active).map((c) => pick(c.name, { cat: c.id }, one(q.cat) === String(c.id))),
          pick("Size missing", { only: "missing" }, one(q.only) === "missing"), pick("Sold out", { only: "out" }, one(q.only) === "out"), pick("Switched off", { only: "off" }, one(q.only) === "off"),
        ]} />
        {!any.n ? (
          <Empty icon="hanger" title="No products yet" tools={edit ? <>{set.modules.import ? <Btn href="/products/import" icon="sheet">Import from Excel</Btn> : null}<Btn href="/products/new" icon="plus" line>Add the first one</Btn></> : null}>Bring all products in at once from an Excel file, or add them one by one.</Empty>
        ) : (
          <Table cols={["Product name", "Category", "Variants", ">Stock", "Article", ">From", ">Offer", "Bought on", "Status", "!Actions"]} empty={<Empty icon="search" title="Nothing fits">Try fewer letters, or another category.</Empty>} rows={list.rows.map((p) => {
            const open = p.id === openId;
            const stock = p.stock ?? 0;
            return {
              key: p.id, on: open,
              cells: [
                <Named key="n" name={p.name} small={[p.brand, p.fit, p.fabric].filter(Boolean).join(", ")} photo={p.photoId} art={p.art} href={link("/products", q, { id: open ? null : p.id })} />,
                [p.category, p.sub].filter(Boolean).join(" / "), [p.colours ? many(p.colours, "colour") : "", many(p.sizes ?? 0, "size")].filter(Boolean).join(", "), <strong key="s">{stock}</strong>, p.code, rs(p.lowest ?? 0), p.offer ? `${p.offer / 100}%` : "", shortDay(p.bought),
                !p.active ? <State is="off">Switched off</State> : stock <= 0 ? <State is="late">Sold out</State> : p.out ? <State is="due">Size missing</State> : <State>All sizes</State>,
                <Tools key="a">
                  {edit ? <ToolLink href={`/products/${p.id}`} icon="edit" label={`Change ${p.name}`} /> : null}
                  {set.modules.tags ? <ToolLink href={`/products/tags?product=${p.id}`} icon="tag" label="Print tags" /> : null}
                  {edit ? <Act tool={p.active ? "Switch off" : "Switch on"} icon={p.active ? "minus" : "check"} action={turnProduct.bind(null, p.id, !p.active)} ask={p.active ? `"${p.name}" will not be found at the counter any more. Old bills stay as they are.` : undefined} /> : null}
                  {edit && !p.active ? <Act tool="Delete" icon="trash" ask={`"${p.name}" will be deleted for good.`} action={dropProduct.bind(null, p.id)} /> : null}
                </Tools>,
              ],
              inside: open ? (
                <div className="inside-box">
                  <Table cols={["Size", "SKU", "Barcode", ...(profit ? [">Cost"] : []), ">Selling", ">MRP", ">Stock", "Status"]} rows={sizes.map((v) => ({
                    key: v.id,
                    cells: [<strong key="n">{[v.colour, v.size].filter(Boolean).join(" ") || "One size"}</strong>, v.sku, v.barcode, ...(profit ? [money(v.cost)] : []), money(v.price), money(v.mrp), <strong key="q">{v.stock}</strong>, v.old ? <State is="off">Old price</State> : v.stock <= 0 ? <State is="late">Out</State> : v.stock < v.reorder ? <State is="due">Low</State> : <State>In stock</State>],
                  }))} />
                  <SizeMatrix sizes={sizes} />
                </div>
              ) : undefined,
            };
          })} />
        )}
        <Pager path="/products" query={q} page={list.page} size={list.size} all={list.all} />
      </div>
    </Page>
  );
}
