import type { Metadata } from "next";
import { addDays, many, num, rs, shortDay, showDay, today } from "@/lib/format";
import { may, need } from "@/server/core";
import { stockReport, type Pace } from "@/server/moving";
import { Find } from "@/ui/form";
import { Btn, Empty, link, Named, one, Page, Pager, Picks, State, Table, Tabs, Tiles, type Query } from "@/ui/parts";

export const metadata: Metadata = { title: "Stock report" };
const paces: Record<Pace, { name: string; is: "ok" | "due" | "late" | "off" }> = { fast: { name: "Fast", is: "ok" }, slow: { name: "Slow", is: "due" }, none: { name: "Not at all", is: "late" }, new: { name: "New", is: "off" } };
export default async function StockReport({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("reports");
  const q = await searchParams, days = one(q.days) || "30", now = today(), year = `${Number(now.slice(5, 7)) < 4 ? Number(now.slice(0, 4)) - 1 : now.slice(0, 4)}-04-01`;
  const from = days === "year" ? year : addDays(now, days === "90" ? -89 : -29), all = await stockReport(db, me.branchId, from), sum = all.reduce((a, x) => a + x.sum, 0);
  const of = (p: Pace) => all.filter((x) => x.pace === p), share = (p: Pace) => (sum ? `${Math.round((of(p).reduce((a, x) => a + x.sum, 0) / sum) * 100)}% of the sales` : "no sales yet"), tab = one(q.tab) as Pace | "";
  const words = one(q.q).toLowerCase().split(/\s+/).filter(Boolean), list = all.filter((x) => (!tab || x.pace === tab) && words.every((w) => `${x.name} ${x.code} ${x.category}`.toLowerCase().includes(w)));
  const size = 50, page = Math.max(1, Number(one(q.page)) || 1), still = of("none");
  const go = (change: Record<string, string | null>) => link("/stock/report", q, { page: null, ...change });
  return (
    <Page title="Stock report" tools={<><Picks label="Time" items={[["30", "30 days"], ["90", "90 days"], ["year", "Since 1 April"]].map(([k, name]) => ({ name, href: go({ days: k }), on: days === k }))} /><Btn href={`/export/moving?from=${from}`} icon="sheet" line>Excel</Btn></>}>
      <div className="fields gap">
        <Tiles list={[["up", "Sells fast", num(of("fast").length), `products, ${share("fast")}`], ["down", "Sells slowly", num(of("slow").length), `products, ${share("slow")}`], ["pause", "Does not sell", num(still.length), "nothing in 90 days"], ["wallet", "Money in what does not sell", rs(still.reduce((a, x) => a + x.value, 0)), "at cost"]]} />
        <Tabs items={[{ name: `All ${all.length}`, href: go({ tab: null }), on: !tab }, { name: `Fast ${of("fast").length}`, href: go({ tab: "fast" }), on: tab === "fast" }, { name: `Slow ${of("slow").length}`, href: go({ tab: "slow" }), on: tab === "slow" }, { name: "Not at all", href: go({ tab: "none" }), on: tab === "none", n: still.length }, ...(of("new").length ? [{ name: `New ${of("new").length}`, href: go({ tab: "new" }), on: tab === "new" }] : [])]} />
        <Find hint="Name, article number or category|Name, article or category" />
        <Table cols={["Product", "Category", ">In stock", ">Sold", ">Bills", ">Sales", "Last sold", "Status", "What to do"]} empty={<Empty icon="chart" title="Nothing in this list">{days === "30" ? "Look at a longer time, or at another list." : "Every product is in one of the other lists."}</Empty>} rows={list.slice((page - 1) * size, page * size).map((x) => ({
          key: x.id,
          cells: [<Named key="n" name={x.name} small={x.code} photo={x.photoId} art={x.art} href={`/products/${x.id}`} />, x.category, num(x.stock), <strong key="s">{num(x.sold)}</strong>, num(x.bills), rs(x.sum), x.last ? (x.last === now ? "Today" : x.last.slice(0, 4) === now.slice(0, 4) ? shortDay(x.last) : showDay(x.last)) : <span key="l" className="soft">Never</span>,
            <State key="p" is={paces[x.pace].is}>{paces[x.pace].name}</State>, x.pace === "fast" && may(me, "buy", set) && set.modules.buying ? <Btn key="d" href="/stock/reorder" line>Order</Btn> : (x.pace === "none" || (x.pace === "slow" && x.days > 30)) && x.stock > 0 && may(me, "offers", set) && set.modules.offers ? <Btn key="d" href={`/offers?new=1&product=${x.id}`} line>Offer</Btn> : x.pace === "new" ? <span key="d" className="soft">{x.days ? `${many(x.days, "day")} here` : "Came today"}</span> : ""],
        }))} />
        <Pager path="/stock/report" query={q} page={page} size={size} all={list.length} />
      </div>
    </Page>
  );
}
