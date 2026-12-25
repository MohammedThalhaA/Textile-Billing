import type { Metadata } from "next";
import Link from "next/link";
import { t } from "@/db";
import { addDays, many, money, monthStart, plain, rs, showDay, today } from "@/lib/format";
import { payModes, modeName } from "@/lib/rules";
import { supplierLedger, supplierList } from "@/server/buying";
import { may, need } from "@/server/core";
import { openShift } from "@/server/money";
import { and, asc, eq, gt } from "drizzle-orm";
import { Btn, Desk, Empty, Icon, link, Named, one, Page, Panel, PanelHead, Picks, State, Sums, Table, ToolLink, Tools, type Query } from "@/ui/parts";
import { Field, Fields, Find, Form, Hidden, Opener, Submit, Switch, WindowForm } from "@/ui/form";
import { importSuppliers, putPayment, putSupplier } from "./actions";

export const metadata: Metadata = { title: "Suppliers" };
export default async function Suppliers({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("buy", "buying");
  const q = await searchParams, edit = may(me, "people", set);
  const list = await supplierList(db, me.branchId, one(q.q), one(q.all) === "1");
  const fresh = one(q.new) === "1" && edit;
  const now = fresh ? undefined : (list.find((s) => s.id === Number(one(q.id))) ?? list[0]);
  const change = !!now && edit && one(q.edit) === "1";
  const time = one(q.time) || "year";
  const from = time === "month" ? monthStart(today()) : time === "year" ? addDays(today(), -365) : "";
  const [ledger, shift, [oldest]] = await Promise.all([
    now ? supplierLedger(db, now.id) : [], openShift(db, me.id, me.branchId),
    now ? db.select({ day: t.purchases.invoiceDay }).from(t.purchases).where(and(eq(t.purchases.supplierId, now.id), eq(t.purchases.cancelled, false), gt(t.purchases.due, 0))).orderBy(asc(t.purchases.invoiceDay)).limit(1) : [],
  ]);
  const form = (
    <Form action={putSupplier} key={now?.id ?? "new"}>
      <Hidden name="id" value={now?.id ?? ""} />
      <Fields n={1}>
        <Field label="Name*" name="name" defaultValue={now?.name} autoFocus />
        <Field label="Phone" name="phone" inputMode="tel" defaultValue={now?.phone} />
        <Field label="Email" name="email" type="email" defaultValue={now?.email} />
        <Field label="Address" name="address" defaultValue={now?.address} rows={2} />
        <Field label="Credit limit ₹" name="limit" inputMode="decimal" defaultValue={now?.limit ? plain(now.limit) : ""} note="How much you may owe there" />
        {now ? null : <Field label="You owe from before ₹" name="opening" inputMode="decimal" note="Only what was open before this software" />}
        <Field label="Note" name="note" defaultValue={now?.note} placeholder="Takes damaged pieces back" />
      </Fields>
      <Switch name="active" defaultChecked={now?.active ?? true}>Active</Switch>
      <Submit foot icon="check">Save</Submit>
    </Form>
  );
  return (
    <Page title="Suppliers" tools={edit ? <>
      <Opener button="Import" icon="sheet" line title="Import suppliers" small="An Excel or CSV file with the columns Name, Phone, Email, Address and Balance."><WindowForm action={importSuppliers}><Field label="File*" name="file" type="file" accept=".xlsx,.csv,.txt" /><Submit>Import</Submit></WindowForm></Opener>
      <Btn href="/suppliers?new=1" icon="plus">Add supplier</Btn></> : null}>
      <Desk panel={
        <Panel>
          {fresh || !now ? (edit ? <><h2 className="title">New supplier</h2>{form}</> : <p className="soft">No supplier yet.</p>) : (
            <>
              <PanelHead title={now.name} small={now.note || now.address} face={now.name} />
              {change ? form : (
                <>
                  <Sums rows={[...(now.limit ? [["Credit limit", rs(now.limit)] as [string, string]] : []), ...(oldest ? [["Oldest bill", showDay(oldest.day)] as [string, string]] : []), ...(now.advance ? [["Your credit there", rs(now.advance)] as [string, string]] : [])]} grand={["To pay", rs(now.due)]} />
                  {now.advance ? <p className="soft">The credit comes off the next purchase by itself.</p> : null}
                  {now.limit && now.due > now.limit ? <p className="note"><Icon name="warn" /><span>This is more than the credit limit.</span></p> : null}
                  {now.due || now.active ? (
                    <Form action={putPayment} clear key={`${now.id}-${now.due}-${now.advance}`}>
                      <Hidden name="supplierId" value={now.id} />
                      <Fields>
                        <Field label="Amount*" name="amount" inputMode="decimal" defaultValue={now.due ? plain(now.due) : ""} />
                        <Field label="Paid by*" name="mode" defaultValue="upi" options={payModes.map((m) => ({ value: m, name: modeName(m) }))} />
                        <Field label="Reference or UTR" name="ref" wide />
                      </Fields>
                      {shift ? <Switch name="drawer">Cash comes from my drawer</Switch> : null}
                      {now.due ? <Switch name="advance">Anything more is an advance</Switch> : <Hidden name="advance" value="on" />}
                      <Submit foot icon="check">{now.due ? "Pay the supplier" : "Pay an advance"}</Submit>
                    </Form>
                  ) : null}
                  <Btn href={`/purchases/new?supplier=${now.id}`} icon="plus" line wide>New purchase</Btn>
                </>
              )}
            </>
          )}
        </Panel>
      }>
        <Find hint="Name or phone" />
        <Table cols={["Supplier", "Contact", ">We have to pay", "!Actions"]} foot={list.length ? [many(list.length, "supplier"), "", rs(list.reduce((a, s) => a + s.due, 0)), ""] : undefined}
          empty={<Empty icon="truck" title={one(q.q) ? "Nothing fits" : "No suppliers yet"} tools={edit ? <Btn href="/suppliers?new=1" icon="plus">Add the first one</Btn> : null}>Suppliers bring the stock in. What you owe them is counted by itself.</Empty>}
          rows={list.map((s) => ({
            key: s.id, on: s.id === now?.id, cells: [<Named key="n" name={s.name} small={s.address || s.note} face={s.name} href={link("/suppliers", q, { id: s.id, new: null, edit: null })} />, s.phone, <Named key="d" name={rs(s.due)} small={s.advance ? `${rs(s.advance)} credit` : undefined} />,
              <Tools key="a">{edit ? <ToolLink href={link("/suppliers", q, { id: s.id, edit: 1, new: null })} icon="edit" label={`Change ${s.name}`} /> : null}{s.phone ? <a className="tool" href={`tel:+91${s.phone}`} aria-label={`Call ${s.name}`} title="Call"><Icon name="phone" /></a> : null}</Tools>],
          }))} />
        {now ? (
          <>
            <div className="part-head flat"><h3 className="title">Ledger of {now.name}</h3><Picks label="Time" items={[["month", "This month"], ["year", "12 months"], ["all", "All"]].map(([k, name]) => ({ name, on: time === k, href: link("/suppliers", q, { time: k, id: now.id }) }))} /></div>
            <Table main={1} cols={["Date", "What", "Status", ">Bought", ">Paid", ">We have to pay"]} empty={<Empty icon="book" title="Nothing yet">Purchases and payments are listed here.</Empty>} rows={ledger.filter((e) => e.day >= from).map((e) => ({
              key: e.key, cells: [showDay(e.day), <Named key="w" name={e.href ? <Link href={e.href} className="paper-link">{e.what}</Link> : e.what} small={e.small} />, e.word ? <State key="s" is={e.state}>{e.word}</State> : "", e.plus ? rs(e.plus) : "", e.minus ? rs(e.minus) : "", <strong key="a">{e.after < 0 ? `${rs(-e.after)} credit` : rs(e.after)}</strong>],
            })).reverse()} />
          </>
        ) : null}
      </Desk>
    </Page>
  );
}
