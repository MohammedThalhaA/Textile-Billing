import type { Metadata } from "next";
import { many, money, num, percent, rs, shortDay, showDay, weekday } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { need } from "@/server/core";
import { addUp, backReasons, backSums, byCashier, cameBack, conditions, dayRows, exchanges, refunds, storeCredit } from "@/server/reports";
import { Btn, Card, Empty, Lanes, link, Named, one, Page, State, Table, Tabs, Tiles, Tools, type Query } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { spanOf, TimePick } from "@/ui/time";

export const metadata: Metadata = { title: "Returns" };
const tabs = [["", "What came back"], ["swaps", "Exchanges"], ["paid", "Money paid back"], ["credit", "Store credit"], ["days", "Profit by day"], ["stock", "Good and damaged stock"], ["people", "Cashiers"]] as const;
export default async function Returns({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("reports");
  const q = await searchParams, span = spanOf(q), tab = one(q.tab), b = me.branchId, { from, to, say } = span;
  const sums = await backSums(db, b, from, to);
  const none = (title: string, text = `Nothing ${say}.`) => <Empty icon="swap" title={title}>{text}</Empty>;
  const body = async () => {
    if (tab === "swaps") {
      const list = await exchanges(db, b, from, to);
      return <Table cols={["Return", "Old bill", "New bill", "Customer", ">New goods", ">Came back", ">Customer paid", ">Paid back or kept", "Cashier", "!Actions"]} empty={none("No exchange")} rows={list.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.code} small={showDay(x.day)} />, x.old, <Named key="f" name={x.fresh} href={`/bills?id=${x.freshId}&time=all`} />, x.customer || "Walk-in", rs(x.bought), rs(x.back), rs(x.bought - x.used), x.refund + x.advance ? rs(x.refund + x.advance) : "", x.who, <PrintIt key="p" url={`/print/bill/${x.freshId}`} tool={`Print ${x.fresh}`} />] }))} />;
    }
    if (tab === "paid") {
      const list = await refunds(db, b, from, to);
      return <Table cols={["Refund", "Return", "Old bill", "Customer", "Paid back by", "Reference", "Done by", ">Amount", "!Actions"]} empty={none("No money paid back")} foot={list.length ? [many(list.length, "refund"), "", "", "", "", "", "", rs(list.reduce((a, x) => a + x.amount, 0)), ""] : undefined} rows={list.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.code} small={showDay(x.day)} />, x.back, x.bill, x.customer || "Walk-in", modeName(x.mode), x.ref, x.who, <strong key="a">{rs(x.amount)}</strong>, <Tools key="t"><PrintIt url={`/print/receipt/${x.id}`} tool={`Print the voucher ${x.code}`} /></Tools>] }))} />;
    }
    if (tab === "credit") {
      const list = await storeCredit(db, b);
      return <Table cols={["Customer", ">Given", ">Used", ">Left", "Status"]} empty={none("No store credit", "Money that is kept for a customer after a return, or paid in advance, is listed here.")} foot={list.length ? [many(list.length, "customer"), rs(list.reduce((a, x) => a + x.given, 0)), rs(list.reduce((a, x) => a + x.used, 0)), rs(list.reduce((a, x) => a + x.left, 0)), ""] : undefined}
        rows={list.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.name} small={x.phone} href={x.kind === "wholesale" ? `/wholesale?tab=buyers&id=${x.id}` : `/customers?id=${x.id}`} />, rs(x.given), rs(x.used), <strong key="l">{rs(x.left)}</strong>, x.left ? <State key="s" is="due">Can be used</State> : <State key="s" is="off">Used up</State>] }))} />;
    }
    if (tab === "days") {
      const list = await dayRows(db, b, from, to), all = addUp(list);
      return <Table cols={["Date", ">Bills", ">Gross sales", ">Returns", ">Net sales", ">Cost", ">Gross profit", ">Margin"]} empty={none("No sales")} foot={list.length ? [many(list.length, "day"), num(all.bills), rs(all.gross), rs(all.returns), rs(all.net), rs(all.cost - all.backCost), rs(all.profit), percent(all.profit, all.net)] : undefined}
        rows={list.map((d) => ({ key: d.day, cells: [<strong key="d">{weekday(d.day)}, {shortDay(d.day)}</strong>, num(d.bills), rs(d.gross), rs(d.returns), <strong key="n">{rs(d.net)}</strong>, rs(d.cost - d.backCost), rs(d.profit), percent(d.profit, d.net)] }))} />;
    }
    if (tab === "stock") {
      const list = await conditions(db, b, from, to);
      return <Table cols={["Condition", "Where it went", ">Pieces", ">At cost", ">Sold for", "Now"]} empty={none("Nothing came back")} rows={list.map((x) => ({ key: x.condition, cells: x.condition === "good" ? [<strong key="c">Good</strong>, "Back on the shelf", num(x.qty), rs(x.cost), rs(x.total), <State key="s">Can be sold</State>] : [<strong key="c">Damaged</strong>, <Named key="w" name="List of damaged goods" href="/stock/damage" />, num(x.qty), rs(x.cost), rs(x.total), <State key="s" is="due">Not for sale</State>] }))} />;
    }
    if (tab === "people") {
      const list = await byCashier(db, b, from, to);
      return <Table cols={["Cashier", ">Bills", ">Gross sales", ">Returns", ">Value of returns", ">Net"]} empty={none("Nobody has sold", `No bills ${say}.`)} rows={list.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.name} face={x.name} />, num(x.bills), rs(x.gross), num(x.backs), rs(x.returns), <strong key="t">{rs(x.net)}</strong>] }))} />;
    }
    const [list, reasons] = await Promise.all([cameBack(db, b, from, to), backReasons(db, b, from, to)]);
    return (
      <>
        <Table main={4} cols={["Return", "Old bill", "Sold on", "Customer", "Product", ">Pieces", ">Amount", "Reason", "Condition", "Cashier", "!Actions"]} empty={none("Nothing came back")}
          rows={list.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.code} small={showDay(x.day)} />, <Named key="b" name={x.bill} href={`/bills?id=${x.billId}&time=all`} />, shortDay(x.sold), x.customer || "Walk-in", <Named key="p" name={x.name} small={[x.colour, x.size && `size ${x.size}`].filter(Boolean).join(", ")} />, num(x.qty), rs(x.total), x.reason, x.condition === "good" ? <State key="s">Can be sold</State> : <State key="s" is="due">Damaged</State>, x.who, <PrintIt key="a" url={`/print/bill/0?return=${x.returnId}`} tool={`Print ${x.code}`} />] }))} />
        {list.length ? (
          <div className="cols even">
            <Card title="Why it comes back"><Lanes rows={reasons.why.map((x) => ({ key: x.name, name: x.name || "No reason", value: many(x.n, "piece"), size: x.n }))} /></Card>
            <Card title="Which product"><Lanes rows={reasons.what.map((x) => ({ key: x.name, name: x.name, value: many(x.n, "piece"), size: x.n }))} /></Card>
          </div>
        ) : null}
      </>
    );
  };
  return (
    <Page title="Returns" tools={<><TimePick path="/returns" q={q} span={span} /><Btn href={link("/export/returns", {}, { from, to })} icon="sheet" line>Excel</Btn></>}>
      <Tiles n={5} list={[["swap", `Came back ${say}`, rs(sums.total), many(sums.n, "return")], ["chart", "Of the sales", percent(sums.total, sums.gross)], ["hanger", "Changed for something else", num(sums.swaps)], ["rupee", "Money paid back", rs(sums.refund)], ["wallet", "Kept as store credit", rs(sums.advance)]]} />
      <div className="after-tiles"><Tabs items={tabs.map(([k, name]) => ({ name, on: tab === k, href: link("/returns", q, { tab: k }) }))} /></div>
      <div className="fields gap">{await body()}</div>
    </Page>
  );
}
