import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { t } from "@/db";
import { many, percent, plain, rs, showDay, today } from "@/lib/format";
import { expenseKinds, modeName, payModes } from "@/lib/rules";
import { need } from "@/server/core";
import { expenseList } from "@/server/expenses";
import { openShift } from "@/server/money";
import { Choose, Field, Fields, Find, Form, Hidden, Opener, Submit, Switch, WindowForm } from "@/ui/form";
import { Btn, Card, Desk, Empty, Icon, Lanes, link, Named, one, Page, Pager, Panel, State, Table, Tiles, ToolLink, Tools, type Query } from "@/ui/parts";
import { PhotoField } from "@/ui/photo";
import { PrintIt } from "@/ui/print";
import { spanOf, TimePick } from "@/ui/time";
import { dropIt, putExpense } from "./actions";

export const metadata: Metadata = { title: "Expenses" };
export default async function Expenses({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("reports", "money");
  const q = await searchParams, span = spanOf(q), category = one(q.category), day = today();
  const [list, shift, suppliers, own] = await Promise.all([
    expenseList(db, me.branchId, { from: span.from, to: span.to, q: one(q.q), category, page: Number(one(q.page)) || 1 }), openShift(db, me.id, me.branchId),
    db.select({ name: t.suppliers.name }).from(t.suppliers).where(eq(t.suppliers.branchId, me.branchId)).orderBy(asc(t.suppliers.name)).limit(100),
    db.selectDistinct({ name: t.expenses.category }).from(t.expenses).where(eq(t.expenses.branchId, me.branchId)).limit(60),
  ]);
  const now = list.rows.find((e) => e.id === Number(one(q.id)) && !e.void);
  const kinds = [...new Set([...expenseKinds, ...own.map((x) => x.name)])], total = list.kinds.reduce((a, k) => a + k.sum, 0), cash = list.modes.find((m) => m.mode === "cash")?.sum ?? 0, top = list.kinds[0];
  return (
    <Page title="Expenses" tools={<><TimePick path="/expenses" q={q} span={span} keys={["month", "last", "year"]} /><Btn href={link("/export/expenses", {}, { from: span.from, to: span.to, category })} icon="sheet" line>Excel</Btn></>}>
      <Desk panel={
        <Panel label={now ? `Change ${now.code}` : "New expense"}>
          <div className="part-head flat"><h2 className="title">{now ? `Change ${now.code}` : "New expense"}</h2>{now ? <ToolLink href={link("/expenses", q, { id: null })} icon="close" label="Back to a new one" /> : null}</div>
          <Form action={putExpense} clear={!now} key={now?.id ?? "new"}>
            <Hidden name="id" value={now?.id ?? ""} />
            <Fields>
              <Field label="Date*" name="day" type="date" max={day} defaultValue={now?.day ?? day} />
              <Field label="Amount ₹*" name="amount" inputMode="decimal" defaultValue={now ? plain(now.amount) : ""} />
              <Field label="Category*" name="category" wide defaultValue={now?.category} suggest={kinds} placeholder="Choose or type" />
              <Field label="To whom" name="vendor" wide defaultValue={now?.vendor} suggest={suppliers.map((s) => s.name)} />
              <Field label="Paid by*" name="mode" defaultValue={now?.mode ?? "cash"} options={[...payModes, ...(now?.mode === "bank" ? ["bank"] : [])].map((m) => ({ value: m, name: modeName(m) }))} />
              <Field label="Bill number" name="billNo" defaultValue={now?.billNo} />
              <Field label="What for" name="note" wide defaultValue={now?.note} />
              <Field label="Bill date" name="billDay" type="date" wide max={day} defaultValue={now?.billDay ?? ""} />
            </Fields>
            {shift || now?.shiftId ? <Switch name="drawer" defaultChecked={!!now?.shiftId}>Cash comes from my drawer</Switch> : null}
            <PhotoField name="paper" tall pdf most={1800} now={now?.fileId ? `/file/${now.fileId}` : null}>{now?.fileId ? "Another photo of the paper" : "Add the paper"}</PhotoField>
            <Submit foot icon="check" keys="F9">{now ? "Save the change" : "Save the expense"}</Submit>
          </Form>
          {now ? <Opener button="Cancel this expense" line wide title={`Cancel ${now.code}`} small="It stays in the list, marked as cancelled, and is not counted any more."><WindowForm action={dropIt}><Hidden name="id" value={now.id} /><Fields n={1}><Field label="Why*" name="reason" placeholder="Written twice" autoFocus /></Fields><Submit>Cancel it</Submit></WindowForm></Opener> : null}
        </Panel>
      }>
        <Tiles list={[["wallet", `Expenses ${span.say}`, rs(total)], ["tag", top ? `Most for ${top.name.toLowerCase()}` : "Most for", top ? rs(top.sum) : "₹0", top ? `${percent(top.sum, total)} of all` : undefined], ["rupee", "Paid in cash", rs(cash)]]} />
        <Find hint="Number, name, category or note" />
        {list.kinds.length > 1 || category ? <div className="line-row wrap"><Choose name="category" label="Category" value={category} options={[{ value: "", name: "All categories" }, ...kinds.filter((k) => list.kinds.some((x) => x.name === k) || k === category).map((k) => ({ value: k, name: k }))]} /><span className="soft">{many(list.all, "expense")}, {rs(list.sum)}</span></div> : null}
        <Table cols={["Expense", "Category", "To whom", "Bill", ">Amount", "Paid by", "!Actions"]} empty={<Empty icon="wallet" title={one(q.q) || category ? "Nothing fits" : `No expenses ${span.say}`}>Rent, current, tea, transport: write everything here, and the profit is right.</Empty>}
          rows={list.rows.map((e) => ({ key: e.id, on: e.id === now?.id, cells: [<Named key="n" name={e.code} small={showDay(e.day)} href={e.void ? undefined : link("/expenses", q, { id: e.id })} />, <Named key="c" name={e.category} small={e.note} />, e.vendor, <Named key="b" name={e.billNo} small={e.billDay ? showDay(e.billDay) : ""} />, e.void ? <s key="a" className="soft">{rs(e.amount)}</s> : <strong key="a">{rs(e.amount)}</strong>, <Named key="m" name={modeName(e.mode)} small={e.shiftId ? "From the drawer" : ""} />,
            e.void ? <State key="s" is="off">Cancelled</State> : <Tools key="t">{e.fileId ? <a className="tool" href={`/file/${e.fileId}`} target="_blank" rel="noreferrer" aria-label="See the paper" title="See the paper"><Icon name="file" /></a> : null}{e.payId ? <PrintIt url={`/print/receipt/${e.payId}`} tool={`Print the voucher ${e.code}`} /> : null}<ToolLink href={link("/expenses", q, { id: e.id })} icon="edit" label={`Change ${e.code}`} /></Tools>] }))} />
        <Pager path="/expenses" query={q} page={list.page} size={list.size} all={list.all} />
        {list.kinds.length > 1 ? <Card title="What it was for"><Lanes rows={list.kinds.map((k) => ({ key: k.name, name: k.name, value: rs(k.sum), size: k.sum }))} /></Card> : null}
      </Desk>
    </Page>
  );
}
