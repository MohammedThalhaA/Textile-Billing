import type { Metadata } from "next";
import { and, count, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { t } from "@/db";
import { addDays, many, monthName, monthStart, num, percent, rs, short, showDay, today, weekday, weekStart } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { may, need } from "@/server/core";
import { bestSellers } from "@/server/moving";
import { jobs } from "@/server/news";
import { addUp, barsOf, byBranch, byCashier, byHour, climb, dayRows, howPaid, pulse, untilNow, wholesaleSums } from "@/server/reports";
import { Live } from "@/ui/live";
import { Btn, Card, Chart, DayLine, Icon, Lanes, link, Named, one, Page, Pic, Picks, Sums, Tiles, ToolLink, vars, Week, type IconName, type Query, type Tile } from "@/ui/parts";

export const metadata: Metadata = { title: "Dashboard" };
const steps = { days: 14, weeks: 12, months: 12 } as const;
export default async function Dashboard({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("reports");
  const q = await searchParams, by = (one(q.by) in steps ? one(q.by) : "days") as keyof typeof steps, now = today(), month = monthStart(now), yesterday = addDays(now, -1);
  let first = month;
  for (let i = 1; i < steps.months; i++) first = monthStart(addDays(first, -1));
  const from = by === "days" ? addDays(now, 1 - steps.days) : by === "weeks" ? addDays(weekStart(now), -7 * (steps.weeks - 1)) : first;
  const can = (r: Parameters<typeof may>[1]) => may(me, r, set), trade = set.modules.wholesale && can("wholesale");
  const p = t.products, onShelf = sql<number>`(select coalesce(sum(v.stock), 0) from variants v where v.product_id = products.id and v.active)::int`;
  const [rows, waits, ways, people, best, whole, before, everywhere, [products], [staff], [person], hours, old, [anyBill], fresh, stamp] = await Promise.all([
   
    dayRows(db, me.branchId, from < yesterday ? from : yesterday, now), jobs(db, me, set, can), howPaid(db, me.branchId, now, now), byCashier(db, me.branchId, now, now), bestSellers(db, me.branchId, addDays(now, -6), now, 8),
    trade ? wholesaleSums(db, me.branchId, month, now) : null, untilNow(db, me.branchId, yesterday), byBranch(db, now, now),
    db.select({ n: count() }).from(p).where(and(eq(p.branchId, me.branchId), sql`${p.code} not like 'SAMPLE-%'`)), db.select({ n: count() }).from(t.users), db.select({ branchId: t.users.branchId }).from(t.users).where(eq(t.users.id, me.id)),
    byHour(db, me.branchId, now, now), byHour(db, me.branchId, yesterday, yesterday), db.select({ id: t.bills.id }).from(t.bills).limit(1),
    db.select({ id: p.id, name: p.name, art: p.art, photoId: p.photoId, stock: onShelf }).from(p).where(and(eq(p.branchId, me.branchId), eq(p.active, true), sql`${onShelf} > 0`)).orderBy(desc(p.id)).limit(8), pulse(db, me.branchId),
  ]);
  const d = addUp(rows.filter((x) => x.day === now)), y = addUp(rows.filter((x) => x.day === yesterday)), bars = barsOf(rows.filter((x) => x.day >= from), from, now, by), sold = bars.some((b) => b.value);
  const change = before ? Math.round((d.gross / before - 1) * 100) : null, branches = person.branchId === null && everywhere.length > 1 ? everywhere : [];
  // Until the first bill is made, the owner sees what is still to do before it
  const todo: { done: boolean; icon: IconName; name: string; small: string; href: string }[] = anyBill ? [] : [
    { done: set.shop.name !== "My Shop", icon: "home", name: "Name, address and logo of the shop", small: "They are printed on each bill", href: "/settings" },
    { done: products.n > 0, icon: "hanger", name: "Bring in your products", small: "From an Excel file, or one by one", href: set.modules.import ? "/products/import" : "/products/new" },
    { done: staff.n > 1, icon: "people", name: "Add your staff", small: "Each person signs in with an own name", href: "/users?new=1" },
    { done: false, icon: "print", name: "Look at your paper bill", small: "80 mm roll, 58 mm roll, A5 or A4", href: "/settings/bill" },
    { done: false, icon: "barcode", name: "Make the first bill", small: "At the counter, or with your phone", href: "/pos" },
  ];
  const ready = todo.filter((s) => s.done).length, next = todo.findIndex((s) => !s.done);
  // Sales of today climb until now, those of yesterday over their whole day: from the first hour with a bill to the last one, at least from 10 to 10
  const [hour, minute] = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()).split(":").map(Number), used = [...hours, ...old].map((h) => h.hour);
  const open = Math.min(10, hour, ...used), shut = Math.max(22, hour + 1, ...used.map((h) => h + 1));
  // Beside each other figure stand the last 7 days
  type Sum = ReturnType<typeof addUp>;
  const week = Array.from({ length: 7 }, (_, i) => addUp(rows.filter((x) => x.day === addDays(now, i - 6))));
  const tile = (icon: IconName, name: string, of: (x: Sum) => number, show: (n: number) => string, small: string | null, href?: string): Tile =>
    [icon, name, show(of(d)), small, { href, hint: week.some(of) ? `Last 7 days: ${week.map((x) => show(of(x))).join(", ")}` : undefined, art: <Week days={week.map(of)} /> }];
  const average = (x: Sum) => (x.bills ? Math.round(x.gross / x.bills / 100) * 100 : 0), was = (text: string) => (y.bills ? `Yesterday ${text}` : null);
  const on = set.modules, quick = ([can("bill") && ["New bill", "barcode", "/pos"], can("products.edit") && ["Add a product", "hanger", "/products/new"], can("buy") && on.buying && ["New purchase", "truck", "/purchases/new"], can("people") && on.customers && ["Add a customer", "people", "/customers?new=1"]] as (false | [string, IconName, string])[]).filter((x) => !!x);
  const rail = best.length ? best.map((x) => ({ ...x, small: many(x.sold, "piece") })) : fresh.map((x) => ({ ...x, small: `${num(x.stock)} in stock` }));
  return (
    <Page title={<h1>Today in <span className="hot">the shop</span></h1>} tools={<><Live stamp={stamp} /><span className="pick no-click only-wide">{weekday(now)}, {showDay(now)}</span>{set.modules.dayclose && can("cash") ? <Btn href="/day-closing" icon="lock" line>Close the day</Btn> : null}{can("bill") ? <Btn href="/pos" icon="plus">New bill</Btn> : null}</>}>
      <div className="stack">
        <Tiles lead list={[
          ["rupee", "Today's sales", rs(d.net), change === null ? (y.net ? `Yesterday ${rs(y.net)}` : anyBill ? null : "The first bill starts it")
            : change ? <><b><Icon name={change > 0 ? "up" : "down"} w={3} />{num(Math.abs(change))}%</b> {change > 0 ? "more" : "less"} than yesterday at this time</> : "Like yesterday at this time",
          { href: "/analysis", art: <DayLine today={climb(hours, open, shut, { at: hour + minute / 60, sum: d.gross })} before={climb(old, open, shut)} /> }],
          tile("print", "Bills", (x) => x.bills, num, was(num(y.bills)), "/bills"),
          tile("sheet", "Average bill", average, rs, was(rs(average(y))), "/analysis"),
          tile("chart", "Gross profit", (x) => Math.round(x.profit / 100) * 100, rs, d.net > 0 ? `${percent(d.profit, d.net)} of the sales` : null, "/analysis"),
          tile("hanger", "Items sold", (x) => x.pieces, num, was(num(y.pieces)), "/stock/report"),
          tile("swap", "Returns", (x) => x.returns, rs, d.backs ? many(d.backs, "bill") : null, set.modules.returns ? "/returns" : undefined),
        ]} />
        <div className="cols">
          <Card title={`Sales, last ${steps[by]} ${by}`} tools={<Picks label="Steps" items={(Object.keys(steps) as (keyof typeof steps)[]).map((k) => ({ name: k[0].toUpperCase() + k.slice(1), on: by === k, href: link("/dashboard", q, { by: k === "days" ? null : k }) }))} />}>
            <Chart bars={bars} now={bars.length - 1} show={short} none={<><h3 className="title">{anyBill ? "No sales in this time" : "Here your sales will grow"}</h3><p>The first bill draws the first column.</p>{can("bill") ? <Btn href="/pos" icon="plus">New bill</Btn> : null}</>} />
          </Card>
          {todo.length ? (
            <aside className="dark panel calm first" aria-label="Steps to the first bill">
              <header><h2 className="title">Five steps to the first bill</h2><span className="soft">{ready} of {todo.length} done</span></header>
              <div className="tape" aria-hidden="true"><i style={vars({ "--done": (ready / todo.length) * 100 })} /></div>
              <ul className="todo">
                {todo.map((s, i) => <li key={s.href} data-done={s.done ? "" : undefined}><span className={`dot ${i === next ? "hot-dot" : ""}`}><Icon name={s.done ? "check" : s.icon} /></span><Named name={s.name} small={s.small} href={s.href} /></li>)}
              </ul>
            </aside>
          ) : (
            <aside className="dark panel calm" aria-label="Waiting for you">
              <h2 className="title">Waiting for you</h2>
              {waits.length ? (
                <ul className="todo">
                  {waits.slice(0, 7).map((w) => <li key={w.href + w.name}><span className={`dot ${w.hot ? "hot-dot" : ""}`}><Icon name={w.icon} /></span><Named name={w.name} small={w.small} /><Link href={w.href} className="pick">{w.act}</Link></li>)}
                </ul>
              ) : <p className="all-done"><span className="dot"><Icon name="check" /></span><strong>Nothing waits for you</strong><span className="soft">Good sales!</span></p>}
              {waits.length < 4 ? <nav className="quick-do" aria-label="Start something">{quick.map(([name, icon, href]) => <Link key={href} href={href}><Icon name={icon} />{name}</Link>)}</nav> : null}
            </aside>
          )}
        </div>
        <div className="cols three">
          <Card title="How they paid today"><Lanes none="No bill yet today." rows={ways.map((w) => ({ key: w.mode, name: modeName(w.mode), value: rs(w.amount), size: w.amount }))} /></Card>
          {whole ? <Card title={`Wholesale in ${monthName(now).split(" ")[0]}`} tools={<ToolLink href="/wholesale/sales" icon="right" label="Wholesale sales" />}><Sums rows={[["Invoices", num(whole.n)], ["Sales", rs(whole.sales)], ["Paid", rs(whole.paid)]]} grand={["Still to come", rs(whole.due)]} /></Card> : null}
          <Card title="Who sold today"><Lanes none="No bill yet today." rows={people.map((p) => ({ key: p.id, name: `${p.name}, ${many(p.bills, "bill")}`, value: rs(p.net), size: p.net }))} /></Card>
          {branches.length ? <Card title="All branches today"><Lanes rows={branches.map((b) => ({ key: b.id, name: `${b.name}, ${many(b.bills, "bill")}`, value: rs(b.net), size: b.net }))} /></Card> : null}
        </div>
        {rail.length ? (
          <section className="shop-window">
            <div className="part-head"><h2 className="title">{best.length ? "Sold most in 7 days" : "New on the rail"}</h2>{can("products") ? <Link href={best.length ? "/stock/report" : "/products"} className="pick">{best.length ? "Stock report" : "All products"}</Link> : null}</div>
            <div className="rail best">{rail.map((p) => <Link key={p.id} className="piece" href={`/products/${p.id}`}><Pic photo={p.photoId} art={p.art} hang /><strong>{p.name}</strong><small>{p.small}</small></Link>)}</div>
          </section>
        ) : null}
      </div>
    </Page>
  );
}
