import type { Metadata } from "next";
import type { ReactNode } from "react";
import { addDays, isDay, many, money, num, percent, rs, short, shortDay, showDay, showTime, today, weekday, when } from "@/lib/format";
import { modeName } from "@/lib/rules";
import { waLink } from "@/lib/wa";
import { checksOf, closedDays, closingOf, dayWords, openDays } from "@/server/closing";
import { need } from "@/server/core";
import { addUp, barsOf, byCashier, byCounter, dayRows, howPaid } from "@/server/reports";
import { Act, Choose, Field, Fields, Form, Hidden, Opener, Submit, WindowForm } from "@/ui/form";
import { Btn, Card, Chart, Desk, Empty, Icon, Lanes, link, Named, Note, one, Page, Pager, Panel, State, Sums, Table, Tabs, Tiles, Todo, ToolLink, Tools, type IconName, type Query, type Tile } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { approveTheDay, closeTheDay, openAgain } from "./actions";

export const metadata: Metadata = { title: "Day closing" };
const longDay = (d: string) => new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" }).format(new Date(`${d}T12:00:00+05:30`));
const plus = (n: number) => (n ? `+ ${rs(n)}` : rs(0)), minus = (n: number) => (n ? `\u2212 ${rs(n)}` : rs(0));
const gap = (n: number) => <span className={n ? "minus strong" : undefined}>{n > 0 ? "+" : ""}{rs(n)}</span>;
export default async function DayClosing({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("cash", "dayclose");
  const q = await searchParams, tab = one(q.tab), now = today(), boss = me.role === "owner" || me.role === "manager", profit = me.role !== "cashier" || set.rules.cashierProfit, b = me.branchId;
  const lost = await openDays(db, b), asked = one(q.day);
  // Shortly after midnight the day that is over is meant, not the one that has just begun
  const fresh = !isDay(asked) && lost.length > 0 && !(await dayRows(db, b, now, now)).length, day = isDay(asked) && asked <= now ? asked : fresh ? lost[lost.length - 1] : now;
  const d = await closingOf(db, b, day), { sums, cash, shifts, closed } = d, diff = cash.counted === null ? null : cash.counted - cash.expected;
  const upi = d.modes.find((m) => m.mode === "upi")?.amount ?? 0, card = d.modes.find((m) => m.mode === "card")?.amount ?? 0, others = lost.filter((x) => x !== day), idle = !shifts.length && !sums.bills;

  const shiftTable = (full: boolean) => (
    <Table cols={["Shift", "Cashier", ">Bills", ">Sales", ...(full ? [">Opening", ">Cash sales", ">Dues", ">In and out", ">Paid back"] : []), ">Expected cash", ">Counted", ">Difference", "Status"]} empty={closed || day < now ? <p className="soft">No shift was open on this day.</p> : <Empty icon="wallet" title="No shift on this day">Open a shift before the first bill, so that the cash can be counted.</Empty>}
      foot={shifts.length > 1 ? [many(shifts.length, "shift"), "", num(shifts.reduce((a, s) => a + s.sums.bills, 0)), rs(shifts.reduce((a, s) => a + s.sums.total, 0)), ...(full ? [rs(cash.opening), rs(cash.sales), rs(cash.dues), rs(cash.cashIn - cash.cashOut - cash.paidOut), rs(cash.refunds)] : []), rs(cash.expected), cash.counted === null ? "" : rs(cash.counted), diff === null ? "" : gap(diff), ""] : undefined}
      rows={shifts.map((s) => {
        const open = s.status === "open", off = open ? 0 : (s.counted ?? 0) - (s.expected ?? 0);
        return { key: s.id, on: !open && !!off && !s.reviewedAt, cells: [<Named key="n" name={`Shift ${s.no}`} small={`${s.counter}, ${showTime(s.openedAt)} to ${s.closedAt ? showTime(s.closedAt) : "now"}`} href={boss || s.userId === me.id ? `/cashier?${boss ? "all=1&" : ""}id=${s.id}` : undefined} />, s.who, num(s.sums.bills), rs(s.sums.total),
          ...(full ? [rs(s.opening), rs(s.sums.sales), rs(s.sums.dues), rs(s.sums.cashIn - s.sums.cashOut - s.sums.paidOut), rs(s.sums.refunds)] : []), rs(open ? s.sums.expected : (s.expected ?? 0)), open ? "" : rs(s.counted ?? 0), open ? "" : gap(off), open ? <State key="s" is="due">Open</State> : off && !s.reviewedAt ? <State key="s" is="late">Look at it</State> : <State key="s">Closed</State>] };
      })} />
  );
  const cashCard = (
    <Card title="Cash">
      <Sums rows={[["Opening cash", rs(cash.opening)], ["Cash sales", plus(cash.sales)], ["Dues collected in cash", plus(cash.dues)], ["Cash in", plus(cash.cashIn)], ["Cash out", minus(cash.cashOut)], ["Paid from the drawer", minus(cash.paidOut)], ["Cash paid back", minus(cash.refunds)]]} grand={["Should be there", rs(cash.expected)]} />
      {d.looseIn || d.looseOut ? <p className="soft">Not in a drawer: {[d.looseIn && `${rs(d.looseIn)} came in with late bills`, d.looseOut && `${rs(d.looseOut)} was paid from another purse`].filter(Boolean).join(", ")}.</p> : null}
    </Card>
  );

  async function body(): Promise<ReactNode> {
    if (tab === "shifts") {
      const [people, counters] = await Promise.all([byCashier(db, b, day, day), byCounter(db, b, day, day)]);
      return (
        <>
          {shiftTable(true)}
          <div className="cols even">
            <Card title="Each cashier"><Table cols={["Cashier", ">Bills", ">Average", ">Net sales", ">Cash difference"]} empty={<p className="soft">Nobody has sold.</p>} rows={people.map((p) => ({ key: p.id, cells: [<Named key="n" name={p.name} face={p.name} />, num(p.bills), rs(p.bills ? Math.round(p.gross / p.bills / 100) * 100 : 0), <strong key="s">{rs(p.net)}</strong>, gap(shifts.filter((s) => s.userId === p.id && s.status === "closed").reduce((a, s) => a + (s.counted ?? 0) - (s.expected ?? 0), 0))] }))} /></Card>
            <Card title="Each counter"><Table cols={["Counter", ">Bills", ">Pieces", ">Sales"]} empty={<p className="soft">Nothing was sold.</p>} rows={counters.map((c) => ({ key: c.id, cells: [<strong key="n">{c.name}</strong>, num(c.bills), num(c.pieces), <strong key="s">{rs(c.gross)}</strong>] }))} /></Card>
          </div>
        </>
      );
    }
    if (tab === "compare") {
      const from = addDays(day, -30), rows = await dayRows(db, b, from, day), of = (x: string) => addUp(rows.filter((r) => r.day === x)), week = addDays(day, -7), yes = addDays(day, -1);
      const open = rows.filter((r) => r.day < day && r.bills), n = Math.max(1, open.length), all = addUp(open), old = await howPaid(db, b, from, yes), paid = (m: string) => d.modes.find((x) => x.mode === m)?.amount ?? 0;
      type Sum = ReturnType<typeof addUp>;
      const line = (name: string, f: (s: Sum) => number, show: (n: number) => string, each = true) => { const x = f(sums), avg = each ? f(all) / n : f(all); return { key: name, cells: [<strong key="n">{name}</strong>, <strong key="v">{show(x)}</strong>, show(f(of(yes))), show(f(of(week))), show(avg), avg > 0 && Math.round((x / avg - 1) * 100) ? <span key="c" className={x < avg ? "minus" : undefined}>{x > avg ? "+" : "\u2212"}{num(Math.abs(Math.round((x / avg - 1) * 100)))}%</span> : ""] }; };
      const round = (x: number) => rs(Math.round(x / 100) * 100), count = (x: number) => num(Math.round(x * 10) / 10);
      return (
        <>
          <Card title="The last 30 days" tools={<span className="soft">Net sales</span>}><Chart bars={barsOf(rows, from, day, "days").map((x, i, l) => (i === l.length - 1 ? { ...x, name: day === now ? "Today" : String(Number(day.slice(8))) } : x))} now={30} show={short} /></Card>
          <Table cols={["", `>${day === now ? "Today" : shortDay(day)}`, `>Day before`, `>${weekday(week)}, ${shortDay(week)}`, ">Average of 30 days", ">Against the average"]} rows={[
            line("Net sales", (s) => s.net, round), line("Bills", (s) => s.bills, count), line("Average bill", (s) => (s.bills ? s.gross / s.bills : 0), round, false), line("Pieces", (s) => s.pieces, count), line("Discount given", (s) => s.off, round), line("Came back", (s) => s.returns, round), ...(profit ? [line("Gross profit", (s) => s.profit, round)] : []),
            ...["cash", "upi", "card", "credit"].filter((m) => m !== "credit" || paid(m) || old.some((o) => o.mode === m)).map((m) => { const x = paid(m), avg = (old.find((o) => o.mode === m)?.amount ?? 0) / n; return { key: m, cells: [<strong key="n">{m === "cash" ? "Paid in cash" : m === "credit" ? "On credit" : `Paid by ${m === "upi" ? "UPI" : "card"}`}</strong>, <strong key="v">{round(x)}</strong>, "", "", round(avg), avg > 0 && Math.round((x / avg - 1) * 100) ? <span key="c" className={x < avg ? "minus" : undefined}>{x > avg ? "+" : "\u2212"}{num(Math.abs(Math.round((x / avg - 1) * 100)))}%</span> : ""] }; }),
          ]} />
        </>
      );
    }
    if (tab === "checks") {
      const c = await checksOf(db, b, day), odd = shifts.filter((s) => s.status === "closed" && s.counted !== s.expected);
      const row = (good: boolean, name: string, small: string, href?: string): { icon: IconName; name: string; small: string; href?: string; hot: boolean } => ({ icon: good ? "check" : "warn", name, small, href, hot: !good });
      const list = [
        row(c.numbers.gap === 0, c.numbers.gap ? `${many(c.numbers.gap, "bill number")} missing` : "No bill number is missing", c.numbers.n ? `${many(c.numbers.n, "bill")}, from number ${c.numbers.first} to ${c.numbers.last}` : "No bill on this day"),
        row(!cash.open, cash.open ? `${many(cash.open, "shift")} still open` : "All shifts are closed", shifts.length ? many(shifts.length, "shift") : "No shift on this day"),
        row(!odd.length, odd.length ? `The cash of ${many(odd.length, "shift")} did not match` : "The cash of each shift matched", odd.map((s) => `Shift ${s.no}: ${s.reason || "no reason"}`).join(", ")),
        row(!c.late.n, c.late.n ? `${many(c.late.n, "bill")} added late` : "No bill was added late", c.late.n ? rs(c.late.sum) : "", c.late.n ? `/bills?time=days&from=${day}&to=${day}&only=late` : undefined),
        row(!c.below.n, c.below.n ? `${many(c.below.n, "bill")} with a piece below cost` : "Nothing was sold below cost", c.below.n && profit ? `${rs(c.below.sum)} lost` : ""),
        row(!c.minus, c.minus ? `${many(c.minus, "size")} with stock below zero` : "No stock is below zero", c.minus ? "Count them, or write the purchase" : ""),
        row(!d.held, d.held ? `${many(d.held, "bill")} on hold` : "No bill is on hold", d.held ? "They are not in the sales" : ""),
      ];
      return (
        <>
          <Card title="Checked by the software"><ul className="todo two-lists">{list.map((x) => <li key={x.name}><span className={`dot ${x.hot ? "hot-dot" : ""}`}><Icon name={x.icon} /></span><Named name={x.name} small={x.small} href={x.href} /></li>)}</ul></Card>
          {c.moves.length ? <Card title="Cash in and out"><Table main={1} cols={["Time", "Reason", "By", ">In", ">Out"]} rows={c.moves.map((m) => ({ key: m.id, cells: [showTime(m.at), <Named key="r" name={m.reason} small={m.note} />, m.who, m.dir === "in" ? money(m.amount) : "", m.dir === "out" ? money(m.amount) : ""] }))} /></Card> : null}
          <Card title="Who changed what"><Table main={1} cols={["Time", "What", "By", "More"]} empty={<p className="soft">Nothing was changed on this day.</p>} rows={c.notes.map((n) => ({ key: n.id, cells: [showTime(n.at), <Named key="a" name={n.action} small={n.about} />, n.who ?? "", n.detail] }))} /></Card>
        </>
      );
    }
    const small = tab !== "days", page = small ? 1 : Math.max(1, Number(one(q.page)) || 1), size = small ? 5 : 30, list = await closedDays(db, b, { page, size }), rows = small ? list.rows.filter((r) => r.day !== day).slice(0, 5) : list.rows;
    const history = (
      <>
        <Table cols={["Date", ...(small ? [] : [">Gross sales", ">Returns"]), ">Net sales", ">Expected cash", ">Counted", ">Difference", ...(profit && !small ? [">Gross profit"] : []), ...(small ? [] : ["Closed by"]), "Status", "!Actions"]} empty={small ? <p className="soft">Each day that is closed stands here.</p> : <Empty icon="lock" title="No day is closed yet">Close the day in the evening, when all shifts are closed.</Empty>}
          rows={rows.map((r) => ({ key: r.day, on: r.day === day && !small, cells: [<Named key="d" name={showDay(r.day)} small={r.later ? `${rs(r.later)} added later` : weekday(r.day)} href={link("/day-closing", {}, { day: r.day })} />, ...(small ? [] : [rs(r.gross), r.returns ? rs(r.returns) : ""]), <strong key="n">{rs(r.net)}</strong>, r.expected === null ? "" : rs(r.expected), r.counted === null ? "" : rs(r.counted), r.counted === null ? "" : gap(r.counted - r.expected!), ...(profit && !small ? [rs(r.profit)] : []), ...(small ? [] : [r.by]),
            r.status === "open" ? <State key="s" is="late">Not closed</State> : r.status === "sent" ? <State key="s" is="due">Waits for approval</State> : <State key="s">{r.boss && r.boss !== r.by ? `Approved by ${r.boss}` : "Approved"}</State>, r.status === "open" ? <Btn key="b" href={`/day-closing?day=${r.day}`} line>Close</Btn> : <Tools key="b"><PrintIt url={`/print/day/${r.day}`} tool={`Print ${showDay(r.day)}`} /><ToolLink href={`/day-closing?day=${r.day}`} icon="eye" label="Look at the day" /></Tools>] }))} />
        {small ? null : <Pager path="/day-closing" query={q} page={page} size={size} all={list.all} />}
      </>
    );
    if (!small) return history;
    return (
      <>
        <Tiles n={profit ? 4 : 3} list={[["rupee", "Net sales", rs(sums.net), many(sums.bills, "bill")], ["sheet", "Gross sales", rs(sums.gross), d.wholesale.gross ? `${rs(d.wholesale.gross)} of it wholesale` : null], ["swap", "Returns", rs(sums.returns), sums.backs ? many(sums.backs, "bill") : null], ...(profit ? [["chart", "Gross profit", rs(sums.profit), sums.net > 0 ? `${percent(sums.profit, sums.net)} of the sales` : null] satisfies Tile] : [])]} />
        <div className="cols even">{cashCard}<Card title="How they paid">{d.modes.length ? <Lanes rows={d.modes.map((m) => ({ key: m.mode, name: `${modeName(m.mode)}, ${many(m.n, "bill")}`, value: rs(m.amount), size: m.amount }))} /> : <p className="soft">No bill on this day.</p>}</Card></div>
        {shiftTable(false)}
        <div><div className="part-head"><h3 className="title">Earlier days</h3>{list.all > 5 ? <Btn href={link("/day-closing", {}, { tab: "days" })} line>All</Btn> : null}</div>{history}</div>
      </>
    );
  }

  const seen = closed?.detail ?? {};
  const panel = (
    <Panel label="Closing the day">
      {closed ? (
        <>
          <h2 className="title">{closed.status === "ok" ? "This day is closed" : "Waits for a manager"}</h2>
          <Todo rows={[{ icon: "lock", name: `Closed by ${closed.by}`, small: when(closed.at) }, ...(closed.status === "ok" && closed.okAt && closed.okBy !== closed.userId ? [{ icon: "check" as const, name: `Approved by ${closed.boss}`, small: when(closed.okAt) }] : [])]} />
          <Sums rows={[["Net sales", rs(closed.net)], ["Should be there", rs(closed.expected)], ["Counted", rs(closed.counted)], ...("upiSeen" in seen ? [["UPI in the app", rs(seen.upiSeen)] as [string, string]] : []), ...("cardSeen" in seen ? [["Card machine", rs(seen.cardSeen)] as [string, string]] : [])]} grand={[closed.counted < closed.expected ? "Missing" : closed.counted > closed.expected ? "Too much" : "The cash matches", rs(Math.abs(closed.counted - closed.expected))]} />
          {closed.note ? <p className="soft">“{closed.note}”</p> : null}
          {sums.net !== closed.net ? <Note icon="clock">{rs(sums.net - closed.net)} came after the closing, by a late bill or a return.</Note> : null}
          {boss && closed.status === "sent" ? <Act wide icon="check" action={approveTheDay.bind(null, closed.id)}>Approve this day</Act> : null}
          {set.modules.whatsapp ? <a className={`btn btn-wide ${boss && closed.status === "sent" ? "btn-line" : ""}`} href={waLink("", dayWords(set.shop.name, me.branch.name, d, modeName))} target="_blank" rel="noreferrer">Send on WhatsApp<Icon name="chat" /></a> : null}
          {boss ? <Opener button="Open the day again" line wide title={`Open ${showDay(day)} again`} small="Bills and payments can be added then, and the day is closed once more."><WindowForm action={openAgain.bind(null, closed.id)}><Fields n={1}><Field label="Why*" name="reason" autoFocus /></Fields><Submit>Open it again</Submit></WindowForm></Opener> : null}
        </>
      ) : (
        <>
          <h2 className="title">Before you close</h2>
          <ul className="todo">
            {([
              shifts.length ? (cash.open ? ["warn", `${many(cash.open, "shift")} still open`, shifts.filter((s) => s.status === "open").map((s) => `${s.who}, ${s.counter}`).join("; "), "/cashier?all=1"] : ["check", shifts.length === 1 ? "The shift is closed" : `All ${shifts.length} shifts are closed`, ""]) : ["warn", "No shift on this day", idle ? "And no bill" : "The cash was not counted"],
              ...shifts.filter((s) => s.status === "closed" && s.counted !== s.expected).map((s) => ["warn", `${rs(Math.abs((s.counted ?? 0) - (s.expected ?? 0)))} ${(s.counted ?? 0) < (s.expected ?? 0) ? "missing" : "too much"} in shift ${s.no}`, s.reason ? `Reason: ${s.reason}` : ""]),
              d.held ? ["warn", `${many(d.held, "bill")} on hold`, "They are not in the sales of this day", "/pos"] : ["check", "No bill is on hold", ""],
              ...others.map((x) => ["warn", `${showDay(x)} is not closed`, "Close it too", `/day-closing?day=${x}`]),
            ] as [IconName, string, string, string?][]).map(([icon, name, small, href]) => <li key={name}><span className={`dot ${icon === "warn" ? "hot-dot" : ""}`}><Icon name={icon} /></span><Named name={name} small={small} href={href} /></li>)}
          </ul>
          <Sums rows={[["Should be there", rs(cash.expected)], ["Counted", cash.counted === null || !shifts.length ? "Not yet" : rs(cash.counted)]]} grand={diff === null || !shifts.length ? undefined : [diff < 0 ? "Missing" : diff > 0 ? "Too much" : "It matches", rs(Math.abs(diff))]} />
          <Form action={closeTheDay} key={day}>
            <Hidden name="day" value={day} />
            <Fields n={2}>
              <Field label="UPI in the app" name="upi" inputMode="decimal" placeholder={`Billed ${rs(upi)}`} /><Field label="Card machine" name="card" inputMode="decimal" placeholder={`Billed ${rs(card)}`} />
              <Field label={diff ? "Note*" : "Note"} name="note" wide placeholder={diff ? "Why does it not match?" : "If you want"} />
            </Fields>
            <Submit foot icon="lock" keys="F9">Close the day</Submit>
          </Form>
          <Note icon="lock">After closing, only a manager or the owner can add a late bill to this day.</Note>
        </>
      )}
    </Panel>
  );
  const names: [string, string][] = [["", "Closing"], ["shifts", "Shifts and counters"], ["compare", "Compare"], ["checks", "Checks"], ["days", "Earlier days"]];
  return (
    <Page title={closed || tab === "days" ? (tab === "days" ? "Closed days" : longDay(day)) : `Close ${longDay(day)}`} tools={<><Choose name="day" label="Day" type="date" value={day} />{tab === "days" ? <Btn href="/export/closings" icon="sheet" line>Excel</Btn> : <PrintIt url={`/print/day/${day}`}>Print</PrintIt>}</>}>
      <div className="stack">
        <Tabs items={names.map(([k, name]) => ({ name, on: tab === k, href: link("/day-closing", {}, { tab: k, day: asked || null }) }))} />
        {tab ? await body() : <Desk panel={panel}>{await body()}</Desk>}
      </div>
    </Page>
  );
}
