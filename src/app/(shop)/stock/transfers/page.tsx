import { and, eq, ne } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { many, money, num, showDay, when } from "@/lib/format";
import { need } from "@/server/core";
import { transferList, transferOf, type FullTransfer } from "@/server/transfers";
import { Act } from "@/ui/form";
import { Btn, Desk, Empty, link, Named, Note, one, Page, Pager, Panel, State, Sums, Table, Tabs, ToolLink, Tools, type Query } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { cancelIt, sendIt } from "./actions";
import { Receive } from "./receive";
import { Way } from "./way";

export const metadata: Metadata = { title: "Stock transfer" };
export default async function Transfers({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("stock", "transfer");
  const q = await searchParams, tab = one(q.tab), id = Number(one(q.id)) || 0;
  const [list, open, others] = await Promise.all([transferList(db, me.branchId, { tab, page: Number(one(q.page)) || 1 }), id ? transferOf(db, me.branchId, id) : null, db.select({ id: t.branches.id }).from(t.branches).where(and(eq(t.branches.active, true), ne(t.branches.id, me.branchId))).limit(1)]);
  const c = list.counts, go = (k: string) => link("/stock/transfers", {}, { tab: k });
  const state = (x: { status: string; toId: number; pieces: number; got: number | null }) =>
    x.status === "draft" ? <State is="off">Draft</State> : x.status === "transit" ? (x.toId === me.branchId ? <State is="late">To receive</State> : <State is="due">On the way</State>) : x.status === "cancelled" ? <State is="off">Cancelled</State> : (x.got ?? 0) < x.pieces ? <State is="due">Completed, {x.pieces - (x.got ?? 0)} missing</State> : <State>Completed</State>;
  const table = (
    <>
      <Tabs items={[{ name: "All", href: go(""), on: !tab }, { name: "To receive", href: go("in"), on: tab === "in", n: c.in }, { name: "On the way", href: go("out"), on: tab === "out", n: c.out }, ...(c.draft || tab === "draft" ? [{ name: "Drafts", href: go("draft"), on: tab === "draft", n: c.draft }] : []), { name: "Completed", href: go("done"), on: tab === "done" }, { name: "Cancelled", href: go("off"), on: tab === "off" }]} />
      <Table cols={["Transfer", "From", "To", ">Pieces", "Made by", "Status", "!Actions"]} empty={others.length
        ? <Empty icon="truck" title={tab ? "Nothing here" : "No transfer yet"} tools={<Btn href="/stock/transfers/new" icon="plus">New transfer</Btn>}>Pieces that go to another branch leave the stock here, and come into the stock there when they are received.</Empty>
        : <Empty icon="home" title="There is one branch" tools={me.role === "owner" ? <Btn href="/users/branches?new=1" icon="plus">Add a branch</Btn> : undefined}>With a second branch, stock can go from one to the other.</Empty>} rows={list.rows.map((x) => ({
          key: x.id, on: x.id === id,
          cells: [<Named key="n" name={x.code} small={showDay(x.day)} href={link("/stock/transfers", q, { id: x.id === id ? null : x.id })} />, x.from, x.to, <strong key="p">{num(x.pieces)}</strong>, x.maker, state(x),
            <Tools key="a">{x.status === "draft" ? <ToolLink href={`/stock/transfers/new?id=${x.id}`} icon="edit" label={`Change ${x.code}`} /> : <ToolLink href={link("/stock/transfers", q, { id: x.id })} icon="eye" label={`Open ${x.code}`} />}<PrintIt url={`/print/goods/transfer/${x.id}`} tool={`Print ${x.code}`} /></Tools>],
        }))} />
      <Pager path="/stock/transfers" query={q} page={list.page} size={list.size} all={list.all} />
    </>
  );
  return (
    <Page title="Stock transfer" tools={others.length ? <Btn href="/stock/transfers/new" icon="plus">New transfer</Btn> : null}>
      {open?.status === "transit" && open.toId === me.branchId ? <Receive key={open.id} tr={open}>{table}</Receive> : open ? <Desk panel={<Detail tr={open} mine={open.fromId === me.branchId} value={me.role !== "cashier" || set.rules.cashierProfit} />}>{table}<Lines tr={open} /></Desk> : <div className="fields gap">{table}</div>}
    </Page>
  );
}

function Lines({ tr }: { tr: FullTransfer }) {
  const done = tr.status === "done";
  return (
    <>
      <div className="part-head"><h3 className="title">What is in {tr.code}</h3>{tr.note ? <span className="soft">{tr.note}</span> : null}</div>
      <Table cols={["Product", "Size", ">Sent", ...(done ? [">Received", "Missing"] : [])]} rows={tr.lines.map((l) => ({ key: l.id, cells: [<Named key="n" name={[l.name, l.colour].filter(Boolean).join(", ")} small={l.code} photo={l.photoId} art={l.art} />, l.size || "One size", num(l.qty), ...(done ? [<strong key="r" className={(l.received ?? 0) < l.qty ? "minus" : ""}>{num(l.received ?? 0)}</strong>, l.received !== null && l.received < l.qty ? `${l.qty - l.received}, ${l.reason.toLowerCase()}` : ""] : [])] }))} />
    </>
  );
}
function Detail({ tr, mine, value }: { tr: FullTransfer; mine: boolean; value: boolean }) {
  const cost = tr.lines.reduce((a, l) => a + (l.received ?? l.qty) * l.cost, 0), short = tr.pieces - (tr.got ?? tr.pieces);
  return (
    <Panel label={tr.code}>
      <div><h2 className="title">{tr.code}</h2><p className="soft">{tr.from} to {tr.to}</p></div>
      {tr.status === "cancelled" ? <Note icon="close">Cancelled{tr.taker ? ` by ${tr.taker}` : ""}{tr.doneAt ? `, ${when(tr.doneAt)}` : ""}. The pieces are in the stock of {tr.from}.</Note> : <Way at={tr.status === "draft" ? 2 : tr.status === "transit" ? 3 : 5} />}
      <Sums rows={[["Made", `${tr.maker}, ${when(tr.at)}`], ...(tr.sentAt ? [["Sent", `${tr.shipper}, ${when(tr.sentAt)}`] as [string, string]] : []), ...(tr.status === "done" && tr.doneAt ? [["Received", `${tr.taker}, ${when(tr.doneAt)}`] as [string, string]] : []), ...(short ? [["Missing", many(short, "piece")] as [string, string]] : []), ...(value ? [["Value at cost", money(cost)] as [string, string]] : [])]} grand={["Pieces", num(tr.got ?? tr.pieces)]} />
      {mine && tr.status === "draft" ? <><Act action={sendIt.bind(null, tr.id)} icon="truck" wide>Send it now</Act><Btn href={`/stock/transfers/new?id=${tr.id}`} icon="edit" line wide>Change it</Btn></> : null}
      {mine && (tr.status === "draft" || tr.status === "transit") ? <Act action={cancelIt.bind(null, tr.id)} line wide ask={tr.status === "transit" ? `${many(tr.pieces, "piece")} go back into the stock of ${tr.from}. ${tr.to} can no longer receive this transfer.` : "This draft is given up. Nothing was moved yet."}>Cancel the transfer</Act> : null}
      {mine && tr.status === "transit" ? <Note icon="clock">{tr.to} finds it under “To receive”.</Note> : null}
    </Panel>
  );
}
