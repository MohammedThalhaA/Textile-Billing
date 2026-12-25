import type { Metadata } from "next";
import { many, num, rs, showDay } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { supplierCredit, supplierDues } from "@/server/buying";
import { may, need } from "@/server/core";
import { customerList } from "@/server/customers";
import { payList } from "@/server/money";
import { Field, Fields, Find, Hidden, Opener, Submit, WindowForm } from "@/ui/form";
import { Btn, Empty, link, Named, one, Page, Pager, State, Table, Tabs, Tiles, Tools, type Query, type Tile } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { spanOf, TimePick } from "@/ui/time";
import { dropMoney } from "../customers/actions";

export const metadata: Metadata = { title: "Payments" };
type Pay = Awaited<ReturnType<typeof payList>>["rows"][number];
export default async function Payments({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("reports", "money");
  const q = await searchParams, span = spanOf(q), tab = one(q.tab), page = Number(one(q.page)) || 1, small = !tab;
  const buying = set.modules.buying && may(me, "buy", set), people = set.modules.customers, boss = me.role === "owner" || me.role === "manager";
  const time = { from: span.from, to: span.to, q: one(q.q) };
  const [came, went, owing, toPay, credit] = await Promise.all([
    payList(db, me.branchId, { ...time, dir: "in", page: tab === "in" ? page : 1, size: small ? 8 : 25 }), payList(db, me.branchId, { ...time, dir: "out", page: tab === "out" ? page : 1, size: small ? 8 : 25 }),
    customerList(db, me.branchId, { only: "due", size: small ? 8 : 50, page: tab === "owing" ? page : 1, q: tab === "owing" ? one(q.q) : "" }), buying ? supplierDues(db, me.branchId) : [], buying ? supplierCredit(db, me.branchId) : 0,
  ]);
  const owed = toPay.reduce((a, s) => a + s.due, 0);
  const acts = (x: Pay) => x.void ? <State is="off">Cancelled</State> : (
    <Tools>
      <PrintIt url={`/print/receipt/${x.id}`} tool={`Print ${x.code}`} />
      {boss ? <Opener tool={`Cancel ${x.code}`} icon="close" title={`Cancel ${x.code}`} small={`${rs(x.amount)}, ${x.name}. The papers it has paid are open again. The payment stays in the list, marked as cancelled.`}><WindowForm action={dropMoney}><Hidden name="id" value={x.id} /><Fields n={1}><Field label="Why*" name="reason" placeholder="Written for the wrong person" autoFocus /></Fields><Submit>Cancel the payment</Submit></WindowForm></Opener> : null}
    </Tools>
  );
  const link2 = (x: Pay, dir: "in" | "out") => (dir === "in" ? `/customers?id=${x.customerId}` : `/suppliers?id=${x.supplierId}`);
  const money = (dir: "in" | "out") => {
    const list = dir === "in" ? came : went;
    return (
      <Table cols={small ? [dir === "in" ? "Receipt" : "Voucher", dir === "in" ? "Customer" : "Supplier", "How", ">Amount", "!Actions"] : [dir === "in" ? "Receipt" : "Voucher", dir === "in" ? "Customer" : "Supplier", "Paid by", "Reference", "For", "Written by", ">Amount", "!Actions"]}
        empty={<Empty icon={dir === "in" ? "wallet" : "truck"} title={dir === "in" ? "No money for open bills" : "Nothing paid to suppliers"}>{dir === "in" ? `Payments of customers ${span.say} are listed here. Money paid with a bill is on the bill.` : `Payments ${span.say} are listed here.`}</Empty>}
        foot={list.rows.length ? [many(list.all, dir === "in" ? "receipt" : "voucher"), "", "", ...(small ? [] : ["", "", ""]), rs(list.sum), ""] : undefined}
        rows={list.rows.map((x) => { const name = <Named key="n" name={x.code} small={showDay(x.day)} />, who = <Named key="w" name={x.name} small={small ? undefined : x.phone} href={link2(x, dir)} />, sum = x.void ? <s key="s" className="soft">{rs(x.amount)}</s> : <strong key="s">{rs(x.amount)}</strong>;
          return { key: x.id, cells: small ? [name, who, <Named key="h" name={modeName(x.mode)} small={x.ref} />, sum, acts(x)] : [name, who, modeName(x.mode), x.ref, <Named key="p" name={x.papers || "Advance"} small={x.note} />, x.who, sum, acts(x)] }; })} />
    );
  };
  const customers = (
    <Table cols={["Customer", ">Bills", "Oldest", ">Has to pay", "!Actions"]} empty={<Empty icon="check" title="Nobody has to pay">Bills on credit show up here.</Empty>} foot={owing.rows.length ? [many(owing.all, "customer"), "", "", rs(owing.counts.owed), ""] : undefined}
      rows={owing.rows.map((c) => { const at = c.kind === "wholesale" ? `/wholesale?tab=buyers&id=${c.id}` : `/customers?id=${c.id}`; return { key: c.id, cells: [<Named key="n" name={c.name} small={c.phone} href={at} />, num(c.openBills), showDay(c.since), <strong key="d">{rs(c.due)}</strong>, <Btn key="a" href={`${at}&pay=1`} line>Take</Btn>] }; })} />
  );
  const suppliers = (
    <Table cols={["Supplier", ">Purchases", "Oldest bill", ">We have to pay", "!Actions"]} empty={<Empty icon="check" title="Every supplier is paid">Open purchases show up here.</Empty>} foot={toPay.length ? [many(toPay.length, "supplier"), "", "", rs(owed), ""] : undefined}
      rows={(small ? toPay.slice(0, 8) : toPay).map((s) => ({ key: s.id, cells: [<Named key="n" name={s.name} small={s.phone} href={`/suppliers?id=${s.id}`} />, num(s.papers), showDay(s.oldest), <strong key="d">{rs(s.due)}</strong>, <Btn key="a" href={`/suppliers?id=${s.id}`} line>Pay</Btn>] }))} />
  );
  const tabs = [["", "Everything"], people && ["in", "From customers"], buying && ["out", "To suppliers"], people && ["owing", "Customers owing", owing.counts.due], buying && ["pay", "Suppliers to pay", toPay.length]].filter((x) => !!x) as [string, string, number?][];
  return (
    <Page title="Payments" tools={<>
      <TimePick path="/payments" q={q} span={span} />
      <Btn href={link("/export/payments", {}, { from: span.from, to: span.to })} icon="sheet" line>Excel</Btn>
      {buying ? <Btn href="/suppliers" icon="truck" line>Pay a supplier</Btn> : null}
      {people ? <Btn href="/customers?only=due" icon="plus">Take a payment</Btn> : null}</>}>
      <Tiles n={4} list={[["people", "We have to get", rs(owing.counts.owed), many(owing.counts.due, "customer")], ...(buying ? [["truck", "We have to pay", rs(owed), `${many(toPay.length, "supplier")}${credit ? `, ${rs(credit)} credit there` : ""}`] satisfies Tile] : []), ["down", `From customers ${span.say}`, rs(came.sum)], ...(buying ? [["up", `To suppliers ${span.say}`, rs(went.sum)] satisfies Tile] : [])]} />
      <div className="after-tiles"><Tabs items={tabs.map(([k, name, n]) => ({ name, n, on: tab === k, href: link("/payments", q, { tab: k, page: null, q: null }) }))} /></div>
      {small ? (
        <div className="cols even">
          <div className="fields gap">{people ? <><h2 className="title">From customers</h2>{money("in")}<h2 className="title">Customers owing</h2>{customers}</> : null}</div>
          {buying ? <div className="fields gap"><h2 className="title">To suppliers</h2>{money("out")}<h2 className="title">Suppliers to pay</h2>{suppliers}</div> : null}
        </div>
      ) : (
        <div className="fields gap">
          {tab === "pay" ? null : <Find hint={tab === "owing" ? "Name or phone number" : "Number, name or reference"} />}
          {tab === "in" ? money("in") : tab === "out" ? money("out") : tab === "owing" ? customers : suppliers}
          {tab === "in" || tab === "out" ? <Pager path="/payments" query={q} {...(tab === "in" ? { page: came.page, size: came.size, all: came.all } : { page: went.page, size: went.size, all: went.all })} /> : tab === "owing" ? <Pager path="/payments" query={q} page={owing.page} size={owing.size} all={owing.all} /> : null}
        </div>
      )}
    </Page>
  );
}
