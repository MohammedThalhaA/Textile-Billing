import type { Metadata } from "next";
import { headers } from "next/headers";
import { addDays, many, money, monthStart, rs, showDay, today, when } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { fill, waLink } from "@/lib/wa";
import { may, need } from "@/server/core";
import { buyerOf } from "@/server/customers";
import { billList, billOf } from "@/server/selling";
import { Find } from "@/ui/form";
import { Btn, Card, Empty, Foot, Icon, link, Named, one, Page, Pager, Picks, State, Table, ToolLink, Tools, type Query } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { Into } from "@/ui/side";

export const metadata: Metadata = { title: "Sales and invoices" };
export default async function Bills({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need(["bill", "reports"]);
  const q = await searchParams, find = one(q.q), day = today(), time = one(q.time), only = one(q.only);
  // A search looks through all bills, whatever day is chosen
  const customer = Number(one(q.customer)) || 0, person = customer ? await buyerOf(db, me.branchId, customer) : null;
  const [from, to] = find || person ? ["", ""] : time === "yesterday" ? [addDays(day, -1), addDays(day, -1)] : time === "month" ? [monthStart(day), day] : time === "all" ? ["", ""] : [day, day];
  const list = await billList(db, me.branchId, { q: find, from, to, only, customerId: person?.id, page: Number(one(q.page)) || 1 });
  const id = one(q.id) ? Number(one(q.id)) : (list.rows[0]?.id ?? 0);
  const b = id ? await billOf(db, { id, branchId: me.branchId }) : null;
  const h = await headers(), site = `${(h.get("x-forwarded-proto") ?? "http").split(",")[0]}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const chat = (x: { customerPhone: string; customerName: string; code: string; total: number; token: string }) => waLink(x.customerPhone, fill(set.whatsapp.bill, { name: x.customerName, shop: set.shop.name, bill: x.code, amount: rs(x.total) }).replace("Hello ,", "Hello,") + (set.whatsapp.link ? `\n${site}/b/${x.token}` : ""));
  const whats = set.modules.whatsapp && set.whatsapp.on, back = set.modules.returns && may(me, "return", set);
  const state = (x: { due: number; back?: number; total: number; late: boolean }) => (x.due ? <State is="due">{rs(x.due)} open</State> : x.back ? <State is="off">{x.back >= x.total ? "All came back" : `${rs(x.back)} came back`}</State> : <State>{x.late ? "Paid, late bill" : "Paid"}</State>);
  const cashier = me.role === "cashier";
  return (
    <Page title={cashier ? "Recent bills" : "Sales and invoices"} tools={<>
      <Picks items={[["", "Today"], ["yesterday", "Yesterday"], ["month", "This month"], ["all", "All"]].map(([k, name]) => ({ name, on: !find && !person && time === k, href: link("/bills", q, { time: k, page: null, id: null, q: null, customer: null }) }))} />
      {may(me, "reports", set) ? <Btn href={link("/export/bills", {}, { from, to, only, q: find })} icon="sheet" line>Excel</Btn> : null}</>}>
      <div className="fields gap">
        <Find icon="scan" hint="Bill number, name or phone, or scan the bill|Bill number, name or phone" />
        {person ? <p className="line-row chosen"><span>Bills of <strong>{person.name}</strong>, {person.phone}</span><ToolLink href={link("/bills", q, { customer: null, id: null })} icon="close" label="Show the bills of everybody" /></p> : null}
        <div className="line-row">
          <Picks items={[["", "Every bill"], ["due", "Still open"], ["late", "Late bills"]].map(([k, name]) => ({ name, on: only === k, href: link("/bills", q, { only: k, page: null, id: null }) }))} />
          <span className="soft">{many(list.all, "bill")}, {rs(list.total)}{list.due ? `, ${rs(list.due)} still open` : ""}</span>
        </div>
        <Table cols={["Bill", "Customer", ">Total", "Paid by", "Made by", "Status", "!Actions"]} empty={<Empty icon="print" title={find ? `Nothing found for ${find}` : time === "" ? "No bill today yet" : "No bills here"} tools={may(me, "bill", set) ? <Btn href="/pos" icon="barcode">Make a bill</Btn> : null}>{find ? "Try the number on the bill, the mobile number or the name." : null}</Empty>}
          rows={list.rows.map((x) => ({
            key: x.id, on: x.id === b?.id, cells: [<Named key="n" name={x.code} small={when(x.at)} href={link("/bills", q, { id: x.id })} />, <Named key="c" name={x.customerName || "Walk-in"} small={x.customerPhone} />, <strong key="t">{money(x.total)}</strong>, x.modes.filter((m) => m !== "return").map(modeName).join(", ") || (x.due ? "Credit" : ""), x.who, <span key="s">{state(x)}</span>,
              <Tools key="a"><PrintIt url={`/print/bill/${x.id}`} tool="Print again" />{whats ? <a className="tool" href={chat(x)} target="_blank" rel="noreferrer" aria-label="Send on WhatsApp" title="Send on WhatsApp"><Icon name="chat" /></a> : null}{back ? <ToolLink href={`/pos/return?id=${x.id}`} icon="swap" label="Return or exchange" /> : null}</Tools>],
          }))} />
        <Pager path="/bills" query={q} page={list.page} size={list.size} all={list.all} />
        {b ? (
          <Card title={`Bill ${b.code}`} tools={<div className="tools"><PrintIt url={`/print/bill/${b.id}`}>Print again</PrintIt>{b.kind === "retail" ? <PrintIt url={`/print/bill/${b.id}?size=A4`}>On A4</PrintIt> : null}{whats ? <a className="btn btn-small btn-line" href={chat(b)} target="_blank" rel="noreferrer">Send on WhatsApp<Icon name="chat" /></a> : null}{back && b.lines.some((l) => l.returned < l.qty) ? <Btn href={`/pos/return?id=${b.id}`} icon="swap">Return or exchange</Btn> : null}</div>}>
            <Into />
            <div className="fields">
            <p className="soft">{[b.customerName || "Walk-in", when(b.at), b.counter, `made by ${b.who}`, b.seller && `sold by ${b.seller}`, b.boss && `agreed by ${b.boss}`, b.late && "late bill"].filter(Boolean).join(", ")}</p>
            {b.lines.length ? <Table main={1} cols={["#", "Item", ">Pieces", ">Rate", ">Discount", ">Amount"]} foot={["", b.round ? `Round-off ${money(b.round)}` : "Total", "", "", b.lineOff + b.offerOff + b.billOff + b.pointsOff ? money(b.lineOff + b.offerOff + b.billOff + b.pointsOff) : "", money(b.total)]}
              rows={b.lines.map((l, i) => ({ key: l.id, cells: [i + 1, <Named key="n" name={[l.name, l.colour].filter(Boolean).join(", ")} small={[l.code, l.size && `size ${l.size}`, l.note, l.returned && `${many(l.returned, "piece")} came back`].filter(Boolean).join(", ")} photo={l.photoId} art={l.art ?? "shirt:sky"} />, l.qty, money(l.rate), l.off + l.share ? money(l.off + l.share) : "", money(l.total - l.share)] }))} /> : null}
            {b.charges ? <p className="soft">With {money(b.charges)} for {b.kind === "wholesale" ? "transport" : "other work"}.{b.lines.length ? "" : ` ${b.note}`}</p> : null}
            <div className="line-row facts">
              <span>{b.pays.length ? `Paid: ${b.pays.map((p) => `${modeName(p.mode)} ${rs(p.amount)}${p.ref ? ` (${p.ref})` : ""}`).join(", ")}` : "Nothing paid yet"}{b.due ? `. ${rs(b.due)} is still open${b.dueDay ? `, due on ${showDay(b.dueDay)}` : ""}.` : ""}</span>
              {b.returns.map((r) => <span key={r.id} className="soft">{r.code}, {showDay(r.day)}: {rs(r.total)} came back <PrintIt url={`/print/bill/0?return=${r.id}`} tool={`Print ${r.code}`} /></span>)}
            </div>
            <Foot>A saved bill cannot be changed or deleted. To correct it, make a return.</Foot>
            </div>
          </Card>
        ) : null}
      </div>
    </Page>
  );
}
