import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { t } from "@/db";
import { addDays, daysBetween, many, monthEnd, monthStart, num, percent, rs, short, shortDay, showDay, today, weekday } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { need } from "@/server/core";
import { bestSellers } from "@/server/moving";
import { addUp, backSums, barsOf, byBranch, byCashier, byCategory, byHour, bySeller, bySize, commissionOf, dayRows, everyDay, hourName, howPaid, topCustomers, type Day } from "@/server/reports";
import { Btn, Card, Chart, Empty, Icon, Lanes, link, Named, one, Page, Pager, Picks, Table, Tiles, type Query } from "@/ui/parts";
import { spanOf, TimePick, type Span } from "@/ui/time";

export const metadata: Metadata = { title: "Sales analysis" };
/** The time to compare with: the same days of the month before, or the same number of days before */
function before({ key, from, to }: Span) {
  if (key === "month" || key === "last") { const m = monthStart(addDays(monthStart(from), -1)), end = monthEnd(m), day = `${m.slice(0, 8)}${to.slice(8)}`; return { from: m, to: key === "last" || day > end ? end : day }; }
  const n = daysBetween(from, to) + 1;
  return { from: addDays(from, -n), to: addDays(from, -1) };
}
const upDown = (now: number, old: number) => (old > 0 && now !== old ? `${now > old ? "+" : "\u2212"}${num(Math.abs(Math.round((now / old - 1) * 100)))}%` : "");
export default async function Analysis({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("reports");
  const q = await searchParams, span = spanOf(q), { from, to } = span, b = me.branchId, old = before(span), page = Math.max(1, Number(one(q.page)) || 1), size = 31;
  const [rows, was, cats, hours, ways, people, best, buyers, back, everywhere, [person], floor] = await Promise.all([
    dayRows(db, b, from, to), span.key === "all" ? [] : dayRows(db, b, old.from, old.to), byCategory(db, b, from, to), byHour(db, b, from, to), howPaid(db, b, from, to), byCashier(db, b, from, to),
    bestSellers(db, b, from, to, 6), topCustomers(db, b, from, to, 6), backSums(db, b, from, to), byBranch(db, from, to), db.select({ branchId: t.users.branchId }).from(t.users).where(eq(t.users.id, me.id)), bySeller(db, b, from, to),
  ]);
  const real = cats.filter((c) => c.id), cat = real.find((c) => c.id === Number(one(q.cat))) ?? [...real].sort((x, y) => y.pieces - x.pieces)[0];
  const sizes = cat ? await bySize(db, b, from, to, cat.id) : [];
  const all = addUp(rows), past = addUp(was), first = rows.length ? rows[rows.length - 1].day : from, start = span.key === "all" ? first : from, days = daysBetween(start, to) + 1;
  const by = days <= 62 ? "days" : days <= 200 ? "weeks" : "months", bars = barsOf(rows, start, to, by), top = [...bars].sort((x, y) => y.value - x.value)[0], one_ = days === 1;
  // Every day since the first sale, also those without one, and the change against the day before
  const table: Day[] = days <= 62 ? everyDay(rows, first, to).reverse() : rows, shown = table.slice((page - 1) * size, page * size);
  const place = person.branchId === null && everywhere.length > 1, words = [
    `${set.shop.name}, ${me.branch.name}`, `Sales ${span.say}`, "", `Net sales: ${rs(all.net)}`, `Bills: ${num(all.bills)}, average ${rs(all.bills ? Math.round(all.gross / all.bills) : 0)}`, `Gross profit: ${rs(all.profit)}, ${percent(all.profit, all.net)} of the sales`, `Came back: ${rs(all.returns)}`, "",
    "How they paid", ...ways.map((w) => `${modeName(w.mode)}: ${rs(w.amount)}`), "", "What was sold", ...cats.slice(0, 8).map((c) => `${c.name}: ${rs(c.sum)}, ${many(c.pieces, "piece")}`), "", "Who sold", ...people.map((p) => `${p.name}: ${rs(p.net)}, ${many(p.bills, "bill")}`),
  ].join("\r\n");
  const biggest = [...rows].sort((x, y) => y.net - x.net)[0];
  return (
    <Page title="Sales analysis" tools={<><TimePick path="/analysis" q={q} span={span} /><Btn href={`/export/analysis?from=${start}&to=${to}`} icon="sheet" line>Excel</Btn><a className="btn btn-small btn-line" href={`mailto:${set.shop.email}?subject=${encodeURIComponent(`Sales ${span.say}, ${set.shop.name}`)}&body=${encodeURIComponent(words)}`}>Email<Icon name="mail" /></a></>}>
      <div className="stack">
        <Tiles list={[
          ["rupee", "Net sales", rs(all.net), past.net > 0 && all.net !== past.net ? `${upDown(all.net, past.net)} against ${old.from === old.to ? shortDay(old.from) : `${shortDay(old.from)} to ${shortDay(old.to)}`}` : null],
          ["chart", "Gross profit", rs(all.profit), all.net > 0 ? `${percent(all.profit, all.net)} of the sales` : null], ["sheet", "Average bill", rs(all.bills ? Math.round(all.gross / all.bills / 100) * 100 : 0), all.bills ? `${Math.round((all.pieces / all.bills) * 10) / 10} pieces` : null],
          ["print", "Bills", num(all.bills), all.off ? `${rs(all.off)} discount given` : null], ["swap", "Exchanges", num(back.swaps), all.backs ? `${many(all.backs, "bill")} came back, ${rs(all.returns)}` : null],
        ]} />
        {!rows.length ? <Empty icon="chart" title={`No sales ${span.say}`}>Choose another time above.</Empty> : (
          <>
            <div className="cols">
              <Card title={one_ ? `Sales by the hour` : `Sales ${span.say}`} tools={!one_ && biggest?.net > 0 ? <span className="soft">Best day: {weekday(biggest.day)}, {shortDay(biggest.day)}, {rs(biggest.net)}</span> : null}>
                {one_ ? <Chart bars={hours.map((h) => ({ name: hourName(h.hour).replace(/ .m/, ""), tip: `${hourName(h.hour)}, ${many(h.bills, "bill")}`, value: h.sum }))} now={hours.findIndex((h) => h.sum === Math.max(...hours.map((x) => x.sum)))} show={short} />
                  : <Chart bars={bars} now={bars.some((x) => x.now) ? bars.findIndex((x) => x.now) : bars.indexOf(top)} show={short} />}
              </Card>
              <Card title="What was sold">{cats.length ? <Lanes rows={cats.slice(0, 7).map((c) => ({ key: c.id, name: `${c.name}, ${num(c.pieces)}`, value: rs(c.sum), size: c.sum }))} /> : <p className="soft">Everything came back.</p>}</Card>
            </div>
            <div className="cols three">
              {one_ ? null : <Card title="When they come" tools={<span className="soft">Bills</span>}><Chart bars={hours.map((h) => ({ name: hourName(h.hour).replace(/ .m/, ""), tip: `${hourName(h.hour)}, ${rs(h.sum)}`, value: h.bills }))} now={hours.findIndex((h) => h.bills === Math.max(...hours.map((x) => x.bills)))} show={(n) => (n ? num(Math.round(n * 10) / 10) : "0")} /></Card>}
              {cat ? (
                <Card title="Which sizes sell" tools={<span className="soft">Pieces</span>}>
                  {real.length > 1 ? <Picks label="Category" items={real.slice(0, 4).map((c) => ({ name: c.name, on: c.id === cat.id, href: link("/analysis", q, { cat: c.id }) }))} /> : null}
                  <div className="gap-in"><Lanes rows={sizes.map((s) => ({ key: s.size, name: s.size === "One size" ? s.size : `Size ${s.size}`, value: num(s.pieces), size: s.pieces }))} /></div>
                </Card>
              ) : null}
              <Card title="How they paid"><Lanes rows={ways.map((w) => ({ key: w.mode, name: `${modeName(w.mode)}, ${percent(w.amount, all.gross)}`, value: rs(w.amount), size: w.amount }))} /></Card>
              {place ? <Card title="All branches"><Lanes rows={everywhere.map((x) => ({ key: x.id, name: `${x.name}, ${many(x.bills, "bill")}`, value: rs(x.net), size: x.net }))} /></Card> : null}
            </div>
            <div className="cols even">
              <Card title="Best products" tools={<Btn href="/stock/report" line>Stock report</Btn>}><Table cols={["Product", ">Pieces", ">Sales"]} rows={best.map((p) => ({ key: p.id, cells: [<Named key="n" name={p.name} small={p.code} photo={p.photoId} art={p.art} href={`/products/${p.id}`} />, num(p.sold), <strong key="s">{rs(p.sum)}</strong>] }))} empty={<p className="soft">Nothing yet.</p>} /></Card>
              <Card title="Best customers" tools={set.modules.customers ? <Btn href="/customers" line>Customers</Btn> : null}><Table cols={["Customer", ">Bills", ">Bought"]} rows={buyers.map((c) => ({ key: c.id, cells: [<Named key="n" name={c.name} small={c.phone} face={c.name} href={c.kind === "wholesale" ? `/wholesale?tab=buyers&id=${c.id}` : `/customers?id=${c.id}`} />, num(c.bills), <strong key="s">{rs(c.sum)}</strong>] }))} empty={<p className="soft">Bills with a mobile number are counted here.</p>} /></Card>
            </div>
            <section>
              <div className="part-head"><h2 className="title">Who sold how much</h2></div>
              <Table cols={["Cashier", ">Bills", ">Average bill", ">Sales", ">Came back", ">Net sales", ">Share"]} rows={people.map((p) => ({ key: p.id, cells: [<Named key="n" name={p.name} face={p.name} />, num(p.bills), rs(p.bills ? Math.round(p.gross / p.bills / 100) * 100 : 0), rs(p.gross), p.returns ? rs(p.returns) : "", <strong key="s">{rs(p.net)}</strong>, percent(p.net, all.net)] }))} />
            </section>
            {floor.length ? (
              <section>
                <div className="part-head"><h2 className="title">Salespeople</h2></div>
                <Table cols={["Name", ">Bills", ">Sales", ">Came back", ">Net sales", ...(set.sellers.percent ? [`>Commission, ${set.sellers.percent / 100}%`] : [])]} rows={floor.map((p) => ({ key: p.name, cells: [<Named key="n" name={p.name} face={p.name} />, num(p.bills), rs(p.gross), p.returns ? rs(p.returns) : "", <strong key="s">{rs(p.net)}</strong>, ...(set.sellers.percent ? [rs(commissionOf(p.net, set.sellers.percent))] : [])] }))} />
              </section>
            ) : null}
            <section>
              <div className="part-head"><h2 className="title">Day by day</h2></div>
              <Table cols={["Date", ">Bills", ">Net sales", ">Returns", ">Discount", ">Gross profit", ">Margin", ">Change"]} foot={["Together", num(all.bills), rs(all.net), rs(all.returns), rs(all.off), rs(all.profit), percent(all.profit, all.net), ""]}
                rows={shown.map((d, i) => { const last = table[(page - 1) * size + i + 1], c = last ? upDown(d.net, last.net) : ""; return { key: d.day, on: d.day === today(), cells: [<strong key="d">{weekday(d.day)}, {d.day.slice(0, 4) === today().slice(0, 4) ? shortDay(d.day) : showDay(d.day)}</strong>, d.bills || d.backs ? num(d.bills) : "", d.bills || d.backs ? <strong key="n">{rs(d.net)}</strong> : <span key="n" className="soft">No sale</span>, d.returns ? rs(d.returns) : "", d.off ? rs(d.off) : "", d.bills || d.backs ? rs(d.profit) : "", d.net > 0 ? percent(d.profit, d.net) : "", c ? <span key="c" className={c[0] === "+" ? undefined : "minus"}>{c}</span> : ""] }; })} />
              <Pager path="/analysis" query={q} page={page} size={size} all={table.length} />
            </section>
          </>
        )}
      </div>
    </Page>
  );
}
