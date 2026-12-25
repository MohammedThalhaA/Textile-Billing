import type { Metadata } from "next";
import { daysBetween, many, money, monthName, monthStart, num, rs, shortDay, showDay, today } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { fill, waLink } from "@/lib/wa";
import { may, need } from "@/server/core";
import { buyerOf, openBillsOf } from "@/server/customers";
import { wholesaleSums } from "@/server/reports";
import { billList, billOf } from "@/server/selling";
import { creditNotes, quoteList, quotePaper, stillToCome, type QuoteState } from "@/server/wholesale";
import { Act, Find } from "@/ui/form";
import { byArticle } from "@/ui/paper";
import { Btn, Desk, Empty, Icon, link, Named, one, Page, Pager, Panel, PanelHead, State, Sums, Table, Tabs, Tiles, Todo, ToolLink, Tools, type Query } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { CustomerBook } from "../customers/book";
import { TakeMoney } from "../customers/take";
import { deleteQuote } from "./actions";

export const metadata: Metadata = { title: "Wholesale invoices" };
const quoteLooks: Record<QuoteState, ["ok" | "off" | "due", string]> = { open: ["due", "Open"], over: ["off", "Over"], sold: ["ok", "Sold"] };
export default async function Wholesale({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("wholesale", "wholesale");
  const q = await searchParams, tab = one(q.tab), day = today(), b = me.branchId, find = one(q.q), page = Number(one(q.page)) || 1;
  const [open, quotes, month] = await Promise.all([stillToCome(db, b), quoteList(db, b, { q: tab === "quotes" ? find : "", page: tab === "quotes" ? page : 1 }), wholesaleSums(db, b, monthStart(day), day)]);
  const to = (t: string) => link("/wholesale", {}, { tab: t });
  const tabs = [{ name: "All", href: to(""), on: !tab }, { name: "Not paid", n: open.n || undefined, href: to("due"), on: tab === "due" }, { name: "Late", n: open.late || undefined, href: to("late"), on: tab === "late" }, { name: "Quotations", n: quotes.open.n || undefined, href: to("quotes"), on: tab === "quotes" },
    ...(set.modules.returns ? [{ name: "Returns", href: to("back"), on: tab === "back" }] : []), ...(may(me, "people", set) || may(me, "cash", set) ? [{ name: "Buyers", href: to("buyers"), on: tab === "buyers" }] : [])];
  if (tab === "buyers" && (may(me, "people", set) || may(me, "cash", set))) return <CustomerBook kind="wholesale" path="/wholesale" title="Wholesale buyers" q={q} me={me} set={set} db={db} top={tabs} />;

  const whats = set.modules.whatsapp && set.whatsapp.on, shop = set.shop.wholesaleName || set.shop.name;
  const goods = (lines: Parameters<typeof byArticle>[0]) => <Todo rows={byArticle(lines).map((l) => ({ icon: "hanger" as const, name: [l.name, l.colour].filter(Boolean).join(", "), small: [many(l.qty, "piece"), l.size].filter(Boolean).join(": "), end: rs(l.total) }))} />;
  const fresh = <Btn href="/wholesale/new" icon="plus">New invoice</Btn>;

  if (tab === "quotes") {
    const now = quotes.rows.find((x) => x.id === Number(one(q.id))) ?? quotes.rows[0], paper = now ? await quotePaper(db, b, now.id) : null;
    const words = now && paper ? [`Hello ${now.name}, the prices you asked for from ${shop}:`, ...byArticle(paper.lines).map((l) => `${[l.name, l.colour].filter(Boolean).join(", ")}: ${many(l.qty, "piece")}, ${rs(l.rate)} each`), `Total ${rs(now.total)}, good until ${showDay(now.until)}.`].join("\n") : "";
    return (
      <Page title="Wholesale invoices" tools={fresh}>
        <Desk panel={
          <Panel label="Quotation">
            {now && paper ? (
              <>
                <PanelHead title={now.name} face={now.name} small={`Quotation ${now.code}, ${showDay(now.day)}`} tools={now.billId ? null : <Tools><Act action={deleteQuote.bind(null, now.id)} icon="trash" tool="Delete the quotation" ask={`Delete the quotation ${now.code}?`} /></Tools>} />
                <Sums rows={[[`Goods, ${many(now.pieces, "piece")}`, money(paper.lines.reduce((a, l) => a + l.total, 0))], ...paper.taken.map((x): [string, string] => [x.name, money(-x.amount)]), ...(paper.charges ? [["Transport", money(paper.charges)] as [string, string]] : [])]} grand={["Total", money(now.total)]} />
                {goods(paper.lines)}
                <p className="soft">{now.state === "sold" ? `It has become the invoice ${now.bill}.` : now.state === "over" ? `The prices were good until ${showDay(now.until)}.` : `The prices are good until ${showDay(now.until)}.`} {now.note}</p>
                {now.state === "sold" ? <Btn href={link("/wholesale", {}, { q: now.bill })} wide icon="right">Open the invoice</Btn> : <Btn href={`/wholesale/new?quote=${now.id}`} wide icon="right">Make the invoice</Btn>}
                <div className="two-buttons"><PrintIt url={`/print/quote/${now.id}`}>Print</PrintIt>{whats && now.phone ? <a className="btn btn-small btn-line" href={waLink(now.phone, words)} target="_blank" rel="noreferrer">Send<Icon name="chat" /></a> : null}</div>
              </>
            ) : <p className="soft">A quotation tells a buyer the prices before anything is sold.</p>}
          </Panel>
        }>
          <Tabs items={tabs} />
          <Find hint="Quotation, buyer or phone" />
          <Table cols={["Quotation", "Buyer", ">Pieces", ">Total", "Good until", "Status", "!Actions"]} empty={<Empty icon="file" title={find ? "Nothing fits" : "No quotation yet"} tools={find ? null : fresh}>Fill in the goods in a new invoice and press “Quotation”.</Empty>}
            rows={quotes.rows.map((x) => ({ key: x.id, on: x.id === now?.id, cells: [<Named key="n" name={x.code} small={showDay(x.day)} href={link("/wholesale", q, { id: x.id })} />, x.name, num(x.pieces), <strong key="t">{rs(x.total)}</strong>, <span key="u" className="nowrap">{showDay(x.until)}</span>, <State key="s" is={quoteLooks[x.state][0]}>{x.bill ?? quoteLooks[x.state][1]}</State>,
              <Tools key="a"><PrintIt url={`/print/quote/${x.id}`} tool="Print" />{x.state === "sold" ? null : <ToolLink href={`/wholesale/new?quote=${x.id}`} icon="right" label="Make the invoice" />}</Tools>] }))} />
          <Pager path="/wholesale" query={q} page={quotes.page} size={quotes.size} all={quotes.all} />
        </Desk>
      </Page>
    );
  }
  if (tab === "back") {
    const list = await creditNotes(db, b, { page });
    return (
      <Page title="Wholesale invoices" tools={fresh}>
        <div className="fields gap">
          <Tabs items={tabs} />
          <Table cols={["Credit note", "Invoice", "Buyer", "Goods", "Condition", "Reason", ">Credit", "!Actions"]} empty={<Empty icon="swap" title="Nothing came back">Open an invoice and press “Return” when a buyer sends something back.</Empty>} foot={list.rows.length ? [many(list.all, "credit note"), "", "", "", "", "", rs(list.sum), ""] : undefined}
            rows={list.rows.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.code} small={showDay(x.day)} />, <Named key="i" name={x.bill} href={link("/wholesale", {}, { q: x.bill })} />, x.buyer, x.names, [x.good && `${many(x.good, "piece")}, back to stock`, x.damaged && `${many(x.damaged, "piece")}, damaged`].filter(Boolean).join("; "), x.reasons, <strong key="t">{rs(x.total)}</strong>, <Tools key="a"><PrintIt url={`/print/bill/0?return=${x.id}`} tool="Print the credit note" /></Tools>] }))} />
          <Pager path="/wholesale" query={q} page={list.page} size={list.size} all={list.all} />
        </div>
      </Page>
    );
  }

  const list = await billList(db, b, { kind: "wholesale", q: find, only: tab === "due" ? "due" : tab === "late" ? "over" : "", page });
  const id = Number(one(q.id)) || (list.rows[0]?.id ?? 0), now = id ? await billOf(db, { id, branchId: b }) : null, x = now?.kind === "wholesale" ? now : null;
  const [buyer, bills] = x?.customerId ? await Promise.all([buyerOf(db, b, x.customerId), openBillsOf(db, b, x.customerId)]) : [null, []];
  const late = (i: { due: number; dueDay: string | null; day: string }) => (i.due && i.dueDay ? daysBetween(i.dueDay, day) : 0);
  const state = (i: { due: number; paid: number; total: number; dueDay: string | null; day: string }) => (!i.due ? <State>Paid</State> : late(i) > 0 ? <State is="late">{many(late(i), "day")} late</State> : <State is="due">{i.paid ? "Part paid" : i.dueDay ? `Due ${shortDay(i.dueDay)}` : "Not paid"}</State>);
  const back = set.modules.returns && may(me, "return", set), remind = x && buyer && x.due ? waLink(buyer.phone, fill(set.whatsapp.due, { name: buyer.name, shop, amount: rs(x.due), day: showDay(x.day) })) : "";
  return (
    <Page title="Wholesale invoices" tools={<>{may(me, "reports", set) ? <Btn href="/export/wholesale?from=2000-01-01" icon="sheet" line>Excel</Btn> : null}{fresh}</>}>
      <Tiles n={4} list={[["clock", "Still to come", rs(open.sum), many(open.n, "invoice")], ["rupee", `Sales in ${monthName(day).split(" ")[0]}`, rs(month.sales)], ["check", "Paid", rs(month.paid)], ["file", "Invoices", num(month.n)]]} />
      <div className="after-tiles">
        <Desk panel={
          <Panel label="Invoice">
            {x ? (
              <>
                <PanelHead title={x.customerName} face={x.customerName} small={`Invoice ${x.code}, ${showDay(x.day)}`} tools={<Tools><PrintIt url={`/print/bill/${x.id}`} tool="Print" /></Tools>} />
                <Sums rows={[["Total", money(x.total)], ...(x.paid ? [["Paid", money(x.paid)] as [string, string]] : []), ...(x.credited ? [["Taken off, came back", money(x.credited)] as [string, string]] : [])]} grand={["Due", money(x.due)]} />
                {x.due && buyer && may(me, "cash", set) ? <TakeMoney key={`${x.id}-${x.due}`} id={buyer.id} name={buyer.name} phone={buyer.phone} due={buyer.due} bills={bills} first={x.id} focus={false} today={day} shop={shop} whats={whats} /> : null}
                {whats && remind ? <a className="btn btn-line btn-wide" href={remind} target="_blank" rel="noreferrer">Remind on WhatsApp<Icon name="chat" /></a> : null}
                {goods(x.lines)}
                <p className="soft">{[x.dueDay && x.due && `To be paid before ${showDay(x.dueDay)}.`, x.transport && `Sent with ${x.transport}${x.lr ? `, LR ${x.lr}` : ""}.`, x.pays.length && `Paid with the invoice: ${x.pays.map((i) => `${modeName(i.mode)} ${rs(i.amount)}${i.ref ? ` (${i.ref})` : ""}`).join(", ")}.`, x.note].filter(Boolean).join(" ")}</p>
                <div className="two-buttons"><Btn href={`/wholesale/new?again=${x.id}`} line>Order again</Btn>{back && x.lines.some((l) => l.returned < l.qty) ? <Btn href={`/pos/return?id=${x.id}`} line icon="left">Return</Btn> : null}</div>
              </>
            ) : <p className="soft">Choose an invoice.</p>}
          </Panel>
        }>
          <Tabs items={tabs} />
          <Find hint="Invoice, buyer or phone" />
          <Table cols={["Invoice", "Buyer", ">Total", ">Paid", ">Balance due", "Status", "!Actions"]} foot={list.rows.length ? [many(list.all, "invoice"), "", rs(list.total), rs(list.paid), rs(list.due), "", ""] : undefined}
            empty={<Empty icon="box" title={find ? `Nothing found for ${find}` : tab === "due" ? "Everything is paid" : tab === "late" ? "Nobody is late" : "No invoice yet"} tools={find || tab ? null : fresh}>Goods for other shops are written here, in sets of sizes and on A4.</Empty>}
            rows={list.rows.map((i) => ({ key: i.id, on: i.id === x?.id, cells: [<Named key="n" name={i.code} small={showDay(i.day)} href={link("/wholesale", q, { id: i.id })} />, i.customerName, <strong key="t">{rs(i.total)}</strong>, rs(i.paid), <strong key="d">{rs(i.due)}</strong>, <span key="s">{state(i)}</span>,
              <Tools key="a"><PrintIt url={`/print/bill/${i.id}`} tool="Print" /><ToolLink href={`/wholesale/new?again=${i.id}`} icon="plus" label="The same goods again" />{back ? <ToolLink href={`/pos/return?id=${i.id}`} icon="swap" label="Return" /> : null}</Tools>] }))} />
          <Pager path="/wholesale" query={q} page={list.page} size={list.size} all={list.all} />
        </Desk>
      </div>
    </Page>
  );
}
