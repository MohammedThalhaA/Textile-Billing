import type { Metadata } from "next";
import { addDays, many, monthStart, num, percent, rs, short, showDay, today } from "@/lib/format";
import { need } from "@/server/core";
import { barsOf, dayRows, wholesaleSums } from "@/server/reports";
import { buyersSold, itemsSold, stillToCome } from "@/server/wholesale";
import { Btn, Card, Chart, Empty, link, Named, Page, Table, Tiles, type Query } from "@/ui/parts";
import { spanOf, TimePick } from "@/ui/time";

export const metadata: Metadata = { title: "Wholesale sales" };
export default async function WholesaleSales({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("reports", "wholesale");
  const q = await searchParams, span = spanOf(q), { from, to } = span, b = me.branchId, day = today();
  // Twelve months, whatever time is chosen above
  let first = monthStart(day);
  for (let i = 0; i < 11; i++) first = monthStart(addDays(first, -1));
  const [sums, open, buyers, items, year] = await Promise.all([wholesaleSums(db, b, from, to), stillToCome(db, b), buyersSold(db, b, from, to), itemsSold(db, b, from, to, 15), dayRows(db, b, first, day, { kind: "wholesale" })]);
  const bars = barsOf(year, first, day, "months"), since = Math.max(0, Math.min(6, bars.findIndex((x) => x.value))), shown = bars.slice(since), profit = items.reduce((a, x) => a + x.sum - x.cost, 0), sold = items.reduce((a, x) => a + x.sum, 0);
  return (
    <Page title="Wholesale sales" tools={<><TimePick path="/wholesale/sales" q={q} span={span} keys={["month", "last", "year", "all"]} /><Btn href={link("/export/wholesale", {}, { from, to })} icon="sheet" line>Excel</Btn></>}>
      <div className="stack">
        <Tiles n={4} list={[["rupee", `Sales ${span.say}`, rs(sums.sales)], ["file", "Invoices", num(sums.n)], ["sheet", "Average invoice", rs(sums.n ? Math.round(sums.sales / sums.n / 100) * 100 : 0)], ["clock", "Still to come", rs(open.sum), many(open.n, "invoice")]]} />
        {!sums.n ? <Empty icon="chart" title={`No wholesale ${span.say}`} tools={<Btn href="/wholesale/new" icon="plus">New invoice</Btn>}>Choose another time above.</Empty> : (
          <div className="cols even">
            <div className="fields gap"><h2 className="title">Who bought</h2>
              <Table cols={["Buyer", ">Invoices", ">Gross sales", ">Due"]} foot={["All buyers", num(buyers.reduce((a, x) => a + x.bills, 0)), rs(buyers.reduce((a, x) => a + x.sum, 0)), rs(buyers.reduce((a, x) => a + x.due, 0))]}
                rows={buyers.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.name} small={`Last on ${showDay(x.last)}`} face={x.name} href={`/wholesale?tab=buyers&id=${x.id}`} />, num(x.bills), <strong key="s">{rs(x.sum)}</strong>, rs(x.due)] }))} /></div>
            <div className="fields gap"><h2 className="title">What they bought most</h2>
              <Table cols={["Item", ">Pieces", ">Sales", ">Profit"]} foot={items.length ? ["These items", num(items.reduce((a, x) => a + x.sold, 0)), rs(sold), <span key="p">{rs(profit)}, {percent(profit, sold)}</span>] : undefined}
                rows={items.map((x) => ({ key: x.id, cells: [<Named key="n" name={x.name} small={x.code} photo={x.photoId} art={x.art} href={`/products/${x.id}`} />, num(x.sold), <strong key="s">{rs(x.sum)}</strong>, rs(x.sum - x.cost)] }))} /></div>
          </div>
        )}
        {shown.some((x) => x.value) ? <Card title="Month by month"><Chart bars={shown} now={shown.length - 1} show={short} /></Card> : null}
      </div>
    </Page>
  );
}
