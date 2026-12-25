import Link from "next/link";
import type { DB } from "@/db";
import { addDays, daysBetween, many, money, num, plain, rs, shortDay, showDay, today } from "@/lib/format";
import { sizeSets, type Settings } from "@/lib/rules";
import { fill, waLink } from "@/lib/wa";
import { may, type Me } from "@/server/core";
import { customerLedger, customerList, openBillsOf, sizesWorn, type CustomerRow, type Kind } from "@/server/customers";
import { Chats, type Person } from "@/ui/chats";
import { Choose, Field, Fields, Find, Form, Hidden, Opener, Submit, Switch, WindowForm } from "@/ui/form";
import { Btn, Desk, Empty, Icon, link, Named, one, Page, Pager, Panel, PanelHead, Picks, State, Sums, Table, Tabs, Todo, ToolLink, Tools } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { importCustomers, putCustomer } from "./actions";
import { TakeMoney } from "./take";

/** In words: when an open amount should be paid */
export const payState = (c: { due: number; payBy: string | null }) => {
  if (!c.due) return <State>Clear</State>;
  const late = c.payBy ? daysBetween(c.payBy, today()) : 0;
  return late > 0 ? <State is="late">{many(late, "day")} late</State> : <State is="due">{late === 0 ? "Due today" : `Due ${shortDay(c.payBy)}`}</State>;
};
export const lastDay = (d: string | null) => (!d ? "" : d === today() ? "Today" : d === addDays(today(), -1) ? "Yesterday" : showDay(d));
export const dueWords = (c: { name: string; due: number; since: string | null }, set: Settings) => ({ name: c.name, shop: set.shop.name, amount: rs(c.due), day: c.since ? showDay(c.since) : "" });
const fitNames = ["Shirt", "Waist", "T-shirt", "Length"];
const fitHints: Record<string, string[]> = { Shirt: ["38", "39", "40", "42", "44", "46"], Waist: sizeSets["Waist 28 to 38"], "T-shirt": sizeSets["S to XXL"], Length: ["38", "40", "42"] };

/** The customers of the shop, or the buyers of wholesale. One page for both. */
export async function CustomerBook({ kind, path, title, q, me, set, db, top }: { kind: Kind; path: string; title: string; q: Record<string, string | string[] | undefined>; me: Me; set: Settings; db: DB; top?: { name: string; href: string; on?: boolean; n?: number }[] }) {
  const trade = kind === "wholesale", edit = may(me, "people", set), cash = may(me, "cash", set), boss = me.role !== "cashier", day = today();
  const only = one(q.only), wears = one(q.wears), dues = only === "due";
  const [list, known] = await Promise.all([
    customerList(db, me.branchId, { q: one(q.q), kind, only, wears, all: one(q.all) === "1", page: Number(one(q.page)) || 1, size: dues ? 50 : 25 }),
    trade ? [] : sizesWorn(db, me.branchId),
  ]);
  const fresh = one(q.new) === "1" && edit, id = Number(one(q.id)) || 0;
  const now: CustomerRow | undefined = fresh ? undefined : (list.rows.find((c) => c.id === id) ?? (id ? (await customerList(db, me.branchId, { kind, all: true, size: 1, id })).rows[0] : undefined) ?? list.rows[0]);
  const change = !!now && edit && one(q.edit) === "1", pay = !!now && cash && !change && (one(q.pay) === "1" || dues);
  const time = one(q.time) || "year", from = time === "all" ? "" : addDays(day, -365);
  const [ledger, bills] = now ? await Promise.all([customerLedger(db, me.branchId, now.id), openBillsOf(db, me.branchId, now.id)]) : [[], []];
  const shown = ledger.filter((e) => e.day >= from), before = ledger.filter((e) => e.day < from).at(-1)?.after ?? 0;
  const whats = set.modules.whatsapp && set.whatsapp.on, points = set.points.on && !trade;
  const word = trade ? "buyer" : "customer", Word = trade ? "Buyer" : "Customer";
  const people = (rows: CustomerRow[]): Person[] => rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone, words: dueWords(c, set) }));
  const talk = dues ? set.whatsapp.due : only === "birthday" ? set.whatsapp.wish : "Hello {name}, new clothes have come in at {shop}. We are happy to see you.";

  const form = (
    <Form action={putCustomer} key={`${now?.id ?? "new"}-form`}>
      <Hidden name="id" value={now?.id ?? ""} /><Hidden name="kind" value={kind} />
      <Fields>
        <Field label={trade ? "Shop or company*" : "Name*"} name="name" wide defaultValue={now?.name} autoFocus />
        {trade ? <Field label="Contact person" name="contact" wide defaultValue={now?.contact} /> : null}
        <Field label="Mobile number*" name="phone" inputMode="tel" defaultValue={now?.phone} />
        {trade ? <Field label="Email" name="email" type="email" defaultValue={now?.email} /> : <Field label="Birthday" name="birthday" type="date" defaultValue={now?.birthday ?? ""} />}
        {trade ? null : fitNames.map((f) => <Field key={f} label={f === "Length" ? "Trouser length" : `${f} size`.replace("Waist size", "Waist")} name={`fit.${f}`} defaultValue={now?.measures[f]} suggest={fitHints[f]} />)}
        {boss && trade ? <Field label="Credit limit ₹" name="limit" inputMode="decimal" defaultValue={now?.limit ? plain(now.limit) : ""} note="Empty: no credit" /> : null}
        {now ? null : <Field label="Owes from before ₹" name="opening" inputMode="decimal" note="From before this software" />}
        {trade ? null : <Field label="Email" name="email" type="email" wide defaultValue={now?.email} />}
        <Field label="Address" name="address" wide rows={2} defaultValue={now?.address} />
        {trade ? <Field label="Delivery address" name="shipping" wide rows={2} defaultValue={now?.shipping} note="Only if the goods go somewhere else" /> : null}
        <Field label="Note" name="note" wide defaultValue={now?.note} />
      </Fields>
      <Switch name="active" defaultChecked={now?.active ?? true}>Active</Switch>
      <Submit foot icon="check">Save</Submit>
    </Form>
  );
  const fits = now ? Object.entries(now.measures).filter(([, v]) => v) : [];
  const stay = { new: null, edit: null, pay: null };
  const panel = (
    <Panel label={now?.name ?? `New ${word}`}>
      {fresh || !now ? (edit ? <><h2 className="title">New {word}</h2>{form}</> : <p className="soft">Nobody is in this list.</p>) : (
        <>
          <PanelHead title={now.name} face={now.name} small={[now.phone, now.birthday && `birthday ${shortDay(now.birthday)}`, now.contact].filter(Boolean).join(", ")}
            tools={edit ? <Link className="tool" href={link(path, q, { ...stay, id: now.id, edit: change ? null : 1 })} aria-label={change ? "Back" : "Change"} title={change ? "Back" : "Change"} scroll={false}><Icon name={change ? "close" : "edit"} /></Link> : null} />
          {change ? form : pay ? (
            <>
              <Sums rows={[["Has to pay", rs(now.due)], ...(now.advance ? [["Held as advance", rs(now.advance)] as [string, string]] : []), ...(now.limit ? [["Credit limit", rs(now.limit)] as [string, string]] : [])]} />
              <TakeMoney key={now.id} id={now.id} name={now.name} phone={now.phone} due={now.due} bills={bills} today={day} shop={set.shop.name} whats={whats} focus={one(q.pay) === "1"} />
              {dues ? null : <Btn href={link(path, q, { ...stay, id: now.id })} line wide>Back</Btn>}
            </>
          ) : (
            <>
              {fits.length ? <dl className="fits">{fits.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
              <Sums rows={[["Bought in all", rs(now.bought - now.back)], ...(points ? [["Points", num(now.points)] as [string, string]] : []), ...(now.limit ? [["Credit limit", rs(now.limit)] as [string, string]] : []), ...(now.advance ? [["Held as advance", rs(now.advance)] as [string, string]] : [])]} grand={["Has to pay", rs(now.due)]} />
              {now.limit && now.due > now.limit ? <p className="note"><Icon name="warn" /><span>This is more than the credit limit.</span></p> : null}
              {bills.length ? <Todo rows={bills.slice(0, 4).map((b) => ({ icon: "rupee", name: b.kind === "opening" ? "Open from before" : `Bill ${b.code}`, small: showDay(b.day), end: rs(b.due) }))} /> : null}
              {now.note ? <p className="soft">“{now.note}”</p> : null}
              {cash ? <Btn href={link(path, q, { ...stay, id: now.id, pay: 1 })} wide icon="wallet">{now.due ? "Take a payment" : "Take an advance"}</Btn> : null}
              {whats && now.due ? <a className="btn btn-line btn-wide" href={waLink(now.phone, fill(set.whatsapp.due, dueWords(now, set)))} target="_blank" rel="noreferrer">Remind on WhatsApp<Icon name="chat" /></a> : null}
            </>
          )}
        </>
      )}
    </Panel>
  );
  const plusTotal = shown.reduce((a, e) => a + e.plus, 0), minusTotal = shown.reduce((a, e) => a + e.minus, 0);
  return (
    <Page title={title} tools={<>
      {whats ? <Opener button={dues ? `Remind ${list.rows.length === 1 ? "on WhatsApp" : `all ${list.rows.length}`}` : "Send a message"} icon="chat" line big title={dues ? "Remind on WhatsApp" : "Message on WhatsApp"} small={`To the ${many(list.rows.length, word)} in the list now. Choose the list with the buttons above it.`}><Chats key={only} people={people(list.rows)} text={talk} words={dues ? ["name", "shop", "amount", "day"] : ["name", "shop"]} /></Opener> : null}
      {edit && set.modules.import && !trade ? <Opener button="Import" icon="sheet" line title="Import customers" small="An Excel or CSV file with the columns Name, Phone, Email, Address, Birthday, Credit limit and Balance."><WindowForm action={importCustomers}><Field label="File*" name="file" type="file" accept=".xlsx,.csv,.txt" /><Submit>Import</Submit></WindowForm></Opener> : null}
      {may(me, "reports", set) ? <Btn href={link("/export/customers", {}, { kind, only, q: one(q.q) })} icon="sheet" line>Excel</Btn> : null}
      {edit ? <Btn href={link(path, { tab: q.tab }, { new: 1 })} icon="plus">Add {word}</Btn> : null}</>}>
      <Desk panel={panel}>
        {top ? <Tabs items={top} /> : null}
        <Find hint="Name or phone number" />
        <div className="line-row wrap">
          <Picks items={[{ name: "Everyone", href: link(path, q, { ...stay, only: null, id: null, page: null }), on: !only }, { name: "Has to pay", n: list.counts.due || undefined, href: link(path, q, { ...stay, only: "due", id: null, page: null }), on: dues },
            ...(trade ? [] : [{ name: "Birthday this week", n: list.counts.birthday || undefined, href: link(path, q, { ...stay, only: "birthday", id: null, page: null }), on: only === "birthday" }]),
            { name: "Not here for 60 days", href: link(path, q, { ...stay, only: "away", id: null, page: null }), on: only === "away" }]} />
          {known.length ? <Choose name="wears" label="Size they wear" value={wears} options={[{ value: "", name: "Any size" }, ...known.map((v) => ({ value: v, name: `Wears ${v}` }))]} /> : null}
        </div>
        {dues ? (
          <Table cols={[Word, "Oldest bill", ">Has to pay", ">Advance", "Status", "!Actions"]} foot={list.rows.length ? [many(list.all, word), "", rs(list.counts.owed), list.counts.advance ? rs(list.counts.advance) : "", "", ""] : undefined}
            empty={<Empty icon="check" title={one(q.q) ? "Nothing fits" : "Nobody has to pay"}>Bills on credit show up here until they are paid.</Empty>}
            rows={list.rows.map((c) => ({ key: c.id, on: c.id === now?.id, cells: [<Named key="n" name={c.name} small={c.phone} face={c.name} href={link(path, q, { ...stay, id: c.id })} />, <Named key="o" name={showDay(c.since)} small={`${c.oldest}${c.openBills > 1 ? ` and ${c.openBills - 1} more` : ""}`} />, <strong key="d">{rs(c.due)}</strong>, c.advance ? rs(c.advance) : "", payState(c),
              <Tools key="a">{whats ? <a className="tool" href={waLink(c.phone, fill(set.whatsapp.due, dueWords(c, set)))} target="_blank" rel="noreferrer" aria-label={`Remind ${c.name} on WhatsApp`} title="Remind on WhatsApp"><Icon name="chat" /></a> : null}<a className="tool" href={`tel:+91${c.phone}`} aria-label={`Call ${c.name}`} title="Call"><Icon name="phone" /></a></Tools>] }))} />
        ) : (
          <Table cols={[Word, trade ? "Contact" : "Wears", "Last bill", ">Bought in all", ...(points ? [">Points"] : []), ">Has to pay", "State"]}
            empty={<Empty icon="people" title={one(q.q) || only || wears ? "Nobody fits" : `No ${word}s yet`} tools={edit && !only && !one(q.q) ? <Btn href={link(path, { tab: q.tab }, { new: 1 })} icon="plus">Add the first one</Btn> : null}>{only === "birthday" ? "Nobody has a birthday in the next seven days." : trade ? "Shops that buy many pieces from you." : "A mobile number typed at the counter makes a customer by itself."}</Empty>}
            rows={list.rows.map((c) => ({ key: c.id, on: c.id === now?.id, cells: [<Named key="n" name={c.name} small={c.phone} face={c.name} href={link(path, q, { ...stay, id: c.id })} />,
              trade ? c.contact : Object.entries(c.measures).filter(([, v]) => v).slice(0, 2).map(([k, v], i) => `${i ? k.toLowerCase() : k} ${v}`).join(", "), lastDay(c.last), rs(c.bought - c.back), ...(points ? [num(c.points)] : []), <strong key="d">{rs(c.due)}</strong>, c.active ? payState(c) : <State is="off">Switched off</State>] }))} />
        )}
        <Pager path={path} query={q} page={list.page} size={list.size} all={list.all} />
        {now ? (
          <>
            <div className="part-head flat"><h3 className="title">Statement of {now.name}</h3><div className="tools"><Picks label="Time" items={[["year", "12 months"], ["all", "All"]].map(([k, name]) => ({ name, on: time === k, href: link(path, q, { time: k, id: now.id }) }))} /><PrintIt url={`/print/statement/${now.id}?time=${time}`}>Print</PrintIt></div></div>
            <Table main={1} cols={["Date", "What", "Details", ">Bills", ">Paid", ">Balance"]} empty={<Empty icon="book" title="Nothing yet">Bills and payments are listed here.</Empty>}
              foot={shown.length ? ["", now.advance && !now.due ? "Held for the customer" : "Has to pay", "", rs(plusTotal), rs(minusTotal), rs(Math.abs(now.due - now.advance))] : undefined}
              rows={[...(before ? [{ key: "before", cells: ["", "From before", "", "", "", money(before)] }] : []), ...shown.map((e) => ({ key: e.key, cells: [<span key="d" className="nowrap">{showDay(e.day)}</span>, <Named key="w" name={e.href ? <Link href={e.href} className="paper-link">{e.what}</Link> : e.what} small={e.code} />, e.small, e.plus ? rs(e.plus) : "", e.minus ? rs(e.minus) : "", <strong key="a">{rs(e.after)}</strong>] }))]} />
          </>
        ) : null}
      </Desk>
    </Page>
  );
}
