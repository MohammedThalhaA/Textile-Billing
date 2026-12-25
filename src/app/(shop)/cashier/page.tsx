import { and, asc, desc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { dayOf, money, rs, showDay, showTime, today, when } from "@/lib/format";
import { cashReasons } from "@/lib/rules";
import { shiftList } from "@/server/cash";
import { need } from "@/server/core";
import { Act, Field, Fields, Hidden, Opener, Submit, WindowForm } from "@/ui/form";
import { Btn, Card, Desk, Empty, link, Named, one, Page, Panel, PanelHead, Picks, State, Sums, Table, Tiles, type Query } from "@/ui/parts";
import { PrintIt } from "@/ui/print";
import { ShiftForm } from "../pos/windows";
import { approveShift, putCash } from "./actions";
import { CloseShift } from "./close";

export const metadata: Metadata = { title: "My Cashier" };
export default async function Cashier({ searchParams }: { searchParams: Query }) {
  const { me, set, db } = await need("cash");
  const q = await searchParams, boss = me.role === "owner" || me.role === "manager", all = boss && one(q.all) === "1";
  const [[mine], list, counters, open] = await Promise.all([
    shiftList(db, me.branchId, { userId: me.id, open: true, limit: 1 }), shiftList(db, me.branchId, { userId: all ? undefined : me.id, limit: 30 }),
    db.select({ id: t.counters.id, name: t.counters.name }).from(t.counters).where(and(eq(t.counters.branchId, me.branchId), eq(t.counters.active, true))).orderBy(asc(t.counters.id)),
    db.select({ counterId: t.shifts.counterId, name: t.users.name }).from(t.shifts).innerJoin(t.users, eq(t.users.id, t.shifts.userId)).where(and(eq(t.shifts.branchId, me.branchId), eq(t.shifts.status, "open"))),
  ]);
  const now = list.find((s) => s.id === Number(one(q.id))) ?? mine;
  const moves = now ? await db.select().from(t.cashMoves).where(eq(t.cashMoves.shiftId, now.id)).orderBy(desc(t.cashMoves.id)) : [];
  const live = !!now && now.status === "open" && (now.userId === me.id || boss), s = now?.sums;
  const table = (
    <div>
      <div className="part-head"><h3 className="title">{all ? "All shifts" : "My shifts"}</h3>{boss ? <Picks items={[["", "Mine"], ["1", "All"]].map(([k, name]) => ({ name, on: one(q.all) === k, href: link("/cashier", q, { all: k, id: null }) }))} /> : null}</div>
      <Table cols={["Shift", "Opened", "Closed", ">Expected", ">Counted", ">Difference", "Manager"]} empty={<Empty icon="wallet" title="No shift yet">Open the first one, then bills can be made.</Empty>}
        rows={list.map((x) => {
          const diff = x.status === "open" ? null : (x.counted ?? 0) - (x.expected ?? 0);
          return { key: x.id, on: x.id === now?.id, cells: [<Named key="n" name={`Shift ${x.no}${all ? `, ${x.who}` : ""}`} small={x.counter} href={link("/cashier", q, { id: x.id })} />, when(x.openedAt), x.closedAt ? (dayOf(x.closedAt) === dayOf(x.openedAt) ? showTime(x.closedAt) : when(x.closedAt)) : "", rs(x.status === "open" ? x.sums.expected : (x.expected ?? 0)), x.status === "open" ? "" : rs(x.counted ?? 0), diff == null ? "" : <span key="d" className={diff ? "minus strong" : undefined}>{rs(diff)}</span>,
            x.status === "open" ? <State key="s" is="due">Open</State> : x.reviewedAt ? <State key="s">Approved{x.boss ? ` by ${x.boss}` : ""}</State> : <State key="s" is="due">Not looked at yet</State>] };
        })} />
    </div>
  );
  const drawer = moves.length ? (
    <Card title="Cash in and out"><Table main={1} cols={["Time", "Reason", ">In", ">Out"]} rows={moves.map((m) => ({ key: m.id, cells: [showTime(m.at), <Named key="r" name={m.reason} small={m.note} />, m.dir === "in" ? money(m.amount) : "", m.dir === "out" ? money(m.amount) : ""] }))} /></Card>
  ) : null;
  const title = now ? `Shift ${now.no}, ${now.counter}` : "";
  return (
    <Page title="My cashier" tools={mine ? <>{set.modules.customers ? <Btn href="/customers?only=due" icon="people" line>Take a due</Btn> : null}{(["in", "out"] as const).map((dir) => (
      <Opener key={dir} button={dir === "in" ? "Cash in" : "Cash out"} icon={dir === "in" ? "plus" : "minus"} line title={dir === "in" ? "Cash in" : "Cash out"} small={dir === "in" ? "Cash that comes into the drawer without a bill." : "Cash that leaves the drawer without a bill."}>
        <WindowForm action={putCash}><Hidden name="dir" value={dir} />
          <Fields n={1}><Field label="Amount ₹*" name="amount" inputMode="decimal" autoFocus /><Field label="Reason*" name="reason" options={cashReasons[dir].map((r) => ({ value: r, name: r }))} /><Field label="Note" name="note" placeholder="If you want" /></Fields>
          <Submit>{dir === "in" ? "Put it in" : "Take it out"}</Submit>
        </WindowForm>
      </Opener>))}</> : null}>
      {now && s ? <Tiles n={6} list={[["wallet", "Should be in the drawer", rs(now.status === "open" ? s.expected : (now.expected ?? 0))], ["clock", "Opening cash", rs(s.opening)], ["rupee", "Cash sales", rs(s.sales)], ["people", "Dues in cash", rs(s.dues)], ["swap", "Cash in, cash out", `${rs(s.cashIn)}, ${rs(s.cashOut)}`], ["out", "Paid back, paid out", `${rs(s.refunds)}, ${rs(s.paidOut)}`]]} /> : null}
      {now && live ? (
        <CloseShift key={now.id} id={now.id} title={title} small={`${now.userId === me.id ? "" : `${now.who}, `}open since ${now.day === today() ? showTime(now.openedAt) : when(now.openedAt)}`} name={now.who} expected={s!.expected} needReview={me.role === "cashier"}>{drawer}{table}</CloseShift>
      ) : (
        <Desk panel={
          <Panel>
            {now ? (
              <>
                <PanelHead title={title} small={`${now.who}, ${showDay(now.day)}, ${showTime(now.openedAt)} to ${now.closedAt ? showTime(now.closedAt) : "now"}`} face={now.who} />
                <Sums rows={[["Expected", money(now.expected ?? s!.expected)], ["Counted", money(now.counted ?? 0)]]} grand={[(now.counted ?? 0) < (now.expected ?? 0) ? "Missing" : (now.counted ?? 0) > (now.expected ?? 0) ? "Too much" : "It matched", money(Math.abs((now.counted ?? 0) - (now.expected ?? 0)))]} />
                {now.reason ? <p className="soft">“{now.reason}”</p> : null}
                <Sums rows={[["Bills", s!.bills], ["Billed", rs(s!.total)], ["UPI", rs(s!.upi)], ["Card", rs(s!.card)], ["Bank", rs(s!.bank)], ["On credit", rs(s!.credit)]]} />
                <PrintIt url={`/print/shift/${now.id}`}>Print the shift</PrintIt>
                {boss && now.status === "closed" && !now.reviewedAt ? <Act wide icon="check" action={approveShift.bind(null, now.id)}>Approve this shift</Act> : null}
                {mine ? <Btn href="/cashier" line wide>Back to my open shift</Btn> : null}
              </>
            ) : (
              <>
                <PanelHead title="Open your shift" small="Count the cash in the drawer first" face={me.name} />
                <ShiftForm counters={counters.map((c) => ({ ...c, busy: open.find((o) => o.counterId === c.id)?.name ?? "" }))} counterId={me.counterId} />
              </>
            )}
          </Panel>}>{drawer}{table}
        </Desk>
      )}
    </Page>
  );
}
