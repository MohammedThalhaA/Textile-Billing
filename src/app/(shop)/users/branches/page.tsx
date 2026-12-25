import { and, asc, count, eq, or } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { papers } from "@/lib/rules";
import { need } from "@/server/core";
import { Btn, Desk, Named, Note, one, Page, Panel, State, Table, type Query } from "@/ui/parts";
import { Field, Fields, Form, Hidden, Opener, Submit, Switch, WindowForm } from "@/ui/form";
import { putBranch, putCounter } from "../actions";
import { UserTabs } from "../tabs";

export const metadata: Metadata = { title: "Branches and counters" };
type Counter = typeof t.counters.$inferSelect;
const CounterFields = ({ c, branches, mine }: { c?: Counter; branches: { id: number; name: string }[]; mine: number }) => (
  <WindowForm action={putCounter}>
    <Hidden name="id" value={c?.id ?? ""} />
    <Fields>
      <Field label="Counter name*" name="name" defaultValue={c?.name} />
      <Field label="Code*" name="code" defaultValue={c?.code} maxLength={8} />
      {c || branches.length < 2 ? <Hidden name="branchId" value={c?.branchId ?? mine} /> : <Field label="Branch*" name="branchId" defaultValue={mine} options={branches.map((b) => ({ value: b.id, name: b.name }))} />}
      <Field label="Paper for bills*" name="paper" defaultValue={c?.paper ?? "80"} options={Object.entries(papers).map(([value, name]) => ({ value, name }))} />
    </Fields>
    <Switch name="active" defaultChecked={c?.active ?? true}>Active</Switch>
    <Submit>Save</Submit>
  </WindowForm>
);

export default async function Branches({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("users");
  const q = await searchParams;
  const owner = me.role === "owner";
  const mine = owner ? undefined : eq(t.branches.id, me.branchId);
  const branches = await db.select().from(t.branches).where(mine).orderBy(asc(t.branches.id));
  const counters = await db.select({ c: t.counters, branch: t.branches.name, who: t.users.name }).from(t.counters).innerJoin(t.branches, eq(t.branches.id, t.counters.branchId))
    .leftJoin(t.shifts, and(eq(t.shifts.counterId, t.counters.id), eq(t.shifts.status, "open"))).leftJoin(t.users, eq(t.users.id, t.shifts.userId)).where(mine).orderBy(asc(t.counters.branchId), asc(t.counters.id));
  const managers = await db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(and(eq(t.users.active, true), or(eq(t.users.role, "manager"), eq(t.users.role, "owner"))));
  const bills = await db.select({ branchId: t.bills.branchId, n: count() }).from(t.bills).groupBy(t.bills.branchId);
  const now = one(q.new) ? undefined : (branches.find((b) => b.id === Number(one(q.id))) ?? branches[0]);
  return (
    <Page title="User management" top={<UserTabs db={db} me={me} at="branches" />}
      tools={<><Opener button="Add counter" icon="plus" line title="New counter"><CounterFields branches={branches} mine={me.branchId} /></Opener>{owner ? <Btn href="/users/branches?new=1" icon="plus">Add branch</Btn> : null}</>}>
      <Desk panel={
        <Panel>
          <h2 className="title">{now?.name ?? "New branch"}</h2>
          {owner ? (
            <Form action={putBranch} key={now?.id ?? "new"}>
              <Hidden name="id" value={now?.id ?? ""} />
              <Fields>
                <Field label="Branch name*" name="name" defaultValue={now?.name} wide autoFocus={!now} />
                <Field label="Code*" name="code" defaultValue={now?.code} maxLength={5} note="Stands in the bill number" />
                <Field label="Phone" name="phone" inputMode="tel" defaultValue={now?.phone} />
                <Field label="Manager" name="managerId" wide defaultValue={now?.managerId ?? ""} options={[{ value: "", name: "Nobody yet" }, ...managers.map((m) => ({ value: m.id, name: m.name }))]} />
                <Field label="Address" name="address" defaultValue={now?.address} wide />
              </Fields>
              <Switch name="active" defaultChecked={now?.active ?? true}>Active</Switch>
              <Submit foot>Save</Submit>
            </Form>
          ) : <p className="soft">{now?.address || "Only the owner can change branches."}</p>}
          <Note icon="home">Each branch has its own products, stock, customers, staff and bill numbers.</Note>
        </Panel>
      }>
        <Table cols={["Branch", "Code", "Manager", ">Counters", ">Bills so far", "Status"]} rows={branches.map((b) => ({
          key: b.id, on: b.id === now?.id,
          cells: [<Named key="n" name={b.name} small={b.address} face={b.name} href={`/users/branches?id=${b.id}`} />, b.code, managers.find((m) => m.id === b.managerId)?.name ?? "", counters.filter((c) => c.c.branchId === b.id).length, bills.find((x) => x.branchId === b.id)?.n ?? 0, b.active ? <State>Active</State> : <State is="off">Switched off</State>],
        }))} />
        <h3 className="title">Counters</h3>
        <Table cols={["Counter", "Branch", "Code", "Paper", "Now", "Status", "!Actions"]} rows={counters.map(({ c, branch, who }) => ({
          key: c.id,
          cells: [<strong key="n">{c.name}</strong>, branch, c.code, papers[c.paper as "80"], who ?? "", !c.active ? <State is="off">Switched off</State> : who ? <State>Shift is open</State> : <State is="off">No shift</State>,
            <div key="t" className="tools"><Opener tool={`Change ${c.name}`} icon="edit" title={c.name}><CounterFields c={c} branches={branches} mine={me.branchId} /></Opener></div>],
        }))} />
      </Desk>
    </Page>
  );
}
