import { and, asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { t } from "@/db";
import { when, showDay, dayOf } from "@/lib/format";
import { roles } from "@/lib/rules";
import { need } from "@/server/core";
import { Btn, Desk, Named, one, Page, Panel, PanelHead, State, Table, type Query } from "@/ui/parts";
import { Field, Fields, Form, Hidden, Submit, Switch } from "@/ui/form";
import { putPerson } from "./actions";
import { UserTabs } from "./tabs";

export const metadata: Metadata = { title: "User management" };
export default async function Users({ searchParams }: { searchParams: Query }) {
  const { me, db } = await need("users");
  const q = await searchParams;
  const owner = me.role === "owner";
  const tab = !owner ? "cashier" : one(q.tab) === "manager" || one(q.tab) === "cashier" ? one(q.tab) : "all";
  const people = await db.select({ u: t.users, branch: t.branches.name }).from(t.users).leftJoin(t.branches, eq(t.branches.id, t.users.branchId))
    .where(and(tab === "all" ? undefined : eq(t.users.role, tab as "cashier"), owner ? undefined : eq(t.users.branchId, me.branchId))).orderBy(asc(t.users.id));
  const branches = await db.select().from(t.branches).where(eq(t.branches.active, true)).orderBy(asc(t.branches.id));
  const now = one(q.new) ? undefined : (people.find((p) => p.u.id === Number(one(q.id))) ?? people[0])?.u;
  // Never "owner" by accident: that is the first one in the list
  const role = now && now.role in roles ? now.role : tab === "all" ? "cashier" : tab;
  const base = tab === "all" || !owner ? "/users?" : `/users?tab=${tab}&`;
  return (
    <Page title="User management" tools={<Btn href={`${base}new=1`} icon="plus">Add a person</Btn>} top={<UserTabs db={db} me={me} at={tab} />}>
      <Desk panel={
        <Panel>
          {now ? <PanelHead title={now.name} small={`${roles[now.role]} since ${showDay(dayOf(now.at))}`} face={now.name} /> : <h2 className="title">New person</h2>}
          <Form action={putPerson} key={now?.id ?? `new-${tab}`}>
            <Hidden name="id" value={now?.id ?? ""} />
            <Fields>
              <Field label="Full name*" name="name" defaultValue={now?.name} wide autoFocus={!now} />
              <Field label="Work*" name="role" wide defaultValue={role} options={(owner ? Object.entries(roles) : [["cashier", "Cashier"]]).map(([value, name]) => ({ value, name }))} />
              <Field label="Branch*" name="branchId" wide defaultValue={now ? (now.branchId ?? "") : me.branchId} options={[...(owner ? [{ value: "", name: "All (owner)" }] : []), ...branches.filter((b) => owner || b.id === me.branchId).map((b) => ({ value: b.id, name: b.name }))]} />
              <Field label="Mobile" name="phone" inputMode="tel" defaultValue={now?.phone} />
              <Field label={now?.pin ? "New PIN" : "PIN"} name="pin" type="password" inputMode="numeric" maxLength={6} placeholder={now?.pin ? "Has one" : "4 to 6 digits"} autoComplete="new-password" />
              <Field label="Username" name="username" autoCapitalize="none" defaultValue={now?.username ?? ""} />
              <Field label={now?.password ? "New password" : "Password"} name="password" type="password" placeholder={now?.password ? "Has one" : "If needed"} autoComplete="new-password" />
              <Field label="Email" name="email" type="email" defaultValue={now?.email} wide />
            </Fields>
            <Switch name="mustChange" defaultChecked={now?.mustChange}>Has to choose a new password</Switch>
            <Switch name="bigDiscount" defaultChecked={now?.bigDiscount}>May give large discounts</Switch>
            <Switch name="active" defaultChecked={now?.active ?? true}>Active</Switch>
            <Submit foot>Save</Submit>
          </Form>
        </Panel>
      }>
        <Table cols={["Name", "Work", "Branch", "Status", "Last sign-in"]} rows={people.map(({ u, branch }) => ({
          key: u.id, on: u.id === now?.id,
          cells: [<Named key="n" name={u.name} small={u.username ?? "Signs in with a PIN"} face={u.name} href={`${base}id=${u.id}`} />, roles[u.role], branch ?? "All", u.active ? <State>Active</State> : <State is="off">Switched off</State>, u.lastLogin ? when(u.lastLogin) : "Never"],
        }))} />
      </Desk>
    </Page>
  );
}
