import type { Metadata } from "next";
import { many, money, rs, shortDay, showDay } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { purchaseList, purchaseOf } from "@/server/buying";
import { may, need } from "@/server/core";
import { Btn, Card, Empty, link, Named, Note, one, Page, Pager, Picks, State, Table, ToolLink, Tools, type Query } from "@/ui/parts";
import { Act, Find } from "@/ui/form";
import { dropPurchase } from "./actions";

export const metadata: Metadata = { title: "Purchases" };
const state = (p: { cancelled: boolean; due: number; paid: number }) => (p.cancelled ? <State is="off">Cancelled</State> : !p.due ? <State>Paid</State> : <State is="due">{p.paid ? `${rs(p.due)} to pay` : "To pay"}</State>);
export default async function Purchases({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("buy", "buying");
  const q = await searchParams, only = one(q.only);
  const id = Number(one(q.id)) || 0;
  const list = await purchaseList(db, me.branchId, { q: one(q.q), only, supplierId: Number(one(q.supplier)) || undefined, page: Number(one(q.page)) || 1 });
  const p = id || list.rows[0] ? await purchaseOf(db, me.branchId, id || list.rows[0].id) : null;
  const damage = set.modules.damage && may(me, "stock", set);
  return (
    <Page title="Purchases" tools={<>{set.modules.photo ? <Btn href="/purchases/photo" icon="camera" line>Read a bill photo</Btn> : null}<Btn href="/purchases/new" icon="plus">New purchase</Btn></>}>
      <div className="fields gap">
        <Find hint="Purchase number, their bill number or supplier|Purchase, bill or supplier" />
        <Picks items={[["", "All"], ["open", "To pay"], ["cancelled", "Cancelled"]].map(([k, name]) => ({ name, on: only === k, href: link("/purchases", q, { only: k, page: null, id: null }) }))} />
        <Table cols={["Purchase", "Their bill", "Supplier", ">Goods", ">Total", "Status", "!Actions"]} empty={<Empty icon="truck" title={one(q.q) || only ? "Nothing fits" : "No purchases yet"} tools={<Btn href="/purchases/new" icon="plus">Write the first one</Btn>}>A purchase adds the stock, sets the buying price and writes down what you owe.</Empty>}
          rows={list.rows.map((x) => ({
            key: x.id, on: x.id === p?.id, cells: [<Named key="n" name={x.code} small={showDay(x.day)} href={link("/purchases", q, { id: x.id })} />, <Named key="i" name={x.invoice} small={showDay(x.invoiceDay)} />, x.supplier, rs(x.goods - x.off), <strong key="t">{rs(x.total)}</strong>, state(x),
              <Tools key="a">{set.modules.tags && !x.cancelled ? <ToolLink href={`/products/tags?purchase=${x.id}`} icon="tag" label="Print tags" /> : null}{damage && !x.cancelled ? <ToolLink href={`/stock/damage?tab=send&supplier=${x.supplierId}`} icon="swap" label="Return to the supplier" /> : null}</Tools>],
          }))} />
        <Pager path="/purchases" query={q} page={list.page} size={list.size} all={list.all} />
        {p ? (
          <div className="cols" style={{ "--wide": "2.15fr" } as React.CSSProperties}>
            <Card title={`What came with ${p.code}`} tools={<span className="soft">{p.supplier}, by {p.who}</span>}>
              <Table cols={["Item", ">Billed", ">Received", ">Rate", ">Discount", ">Total", "Stock"]} foot={[many(p.lines.length, "item"), p.lines.reduce((a, l) => a + l.billed, 0), p.lines.reduce((a, l) => a + l.received, 0), "", p.off ? `${money(p.off)} off` : "", money(p.goods), ""]} rows={p.lines.map((l) => ({
                key: l.id, cells: [<Named key="n" name={[l.name, l.colour, l.size].filter(Boolean).join(", ")} small={l.code} photo={l.photoId} art={l.art} />, l.billed, l.received, money(l.rate), l.off ? money(l.off) : "", money(l.total), p.cancelled ? <State key="s" is="off">Taken out</State> : l.received < l.billed ? <State key="s" is="due">{l.billed - l.received} short</State> : <State key="s">Added</State>],
              }))} />
              {p.other ? <p className="soft">Transport and other: {money(p.other)}. Total {money(p.total)}.</p> : null}{p.note ? <p className="soft">{p.note}</p> : null}
            </Card>
            <div className="fields gap">
              <Card title="Paid so far" tools={p.due ? <Btn href={`/suppliers?id=${p.supplierId}`} icon="rupee" line>Pay</Btn> : null}>
                <Table main={1} cols={["Date", "Number", "How", ">Amount"]} empty={<p className="soft">Nothing yet.</p>} foot={["", "", "To pay", rs(p.due)]} rows={p.pays.map((x) => ({ key: x.code, cells: [<span key="d" className="nowrap">{shortDay(x.day)}</span>, x.code, [modeName(x.mode), x.ref].filter(Boolean).join(", "), rs(x.amount)] }))} />
                {p.credited ? <p className="soft">{rs(p.credited)} was paid with your credit there.</p> : null}
              </Card>
              {p.fileId ? <Btn href={`/file/${p.fileId}`} icon="file" line wide>Their bill</Btn> : null}
              {p.why ? <Note icon="lock">{p.why}</Note> : may(me, "buy.cancel", set) ? <Act line wide icon="close" action={dropPurchase.bind(null, p.id)} ask={`${p.code} will be cancelled, and its pieces go out of the stock again. The number stays in the list.`}>Cancel this purchase</Act> : null}
            </div>
          </div>
        ) : null}
      </div>
    </Page>
  );
}
