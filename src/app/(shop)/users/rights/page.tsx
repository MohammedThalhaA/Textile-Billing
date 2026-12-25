import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { plain } from "@/lib/format";
import { rights, type Right } from "@/lib/rules";
import { need } from "@/server/core";
import { Desk, Icon, Note, Page, Panel, Table } from "@/ui/parts";
import { Field, Fields, Form, Submit, Switch } from "@/ui/form";
import { putRights } from "../actions";
import { UserTabs } from "../tabs";

export const metadata: Metadata = { title: "What they may do" };
export default async function Rights() {
  const { me, set, db } = await need("users");
  if (me.role !== "owner") forbidden();
  const box = (role: "manager" | "cashier" | "accountant", k: Right) => <Switch key={role} name={`${role}.${k}`} defaultChecked={!!set.rights[role][k]} aria-label={`${role}: ${rights[k]}`} />;
  return (
    <Page title="User management" top={<UserTabs db={db} me={me} at="rights" />}>
      <Form action={putRights} className="">
        <Desk panel={
          <Panel>
            <h2 className="title">Limits for cashiers</h2>
            <Fields n={1}>
              <Field label="Discount without a PIN, up to %" name="maxDiscount" inputMode="decimal" defaultValue={set.rules.maxDiscount / 100} />
              <Field label="Return without a PIN, up to ₹" name="maxReturn" inputMode="decimal" defaultValue={plain(set.rules.maxReturn)} />
            </Fields>
            <div className="gapped">
              <Switch name="belowCost" defaultChecked={set.rules.belowCost}>Selling below cost needs a PIN</Switch>
              <Switch name="priceChange" defaultChecked={set.rules.priceChange}>Changing a price needs a PIN</Switch>
              <Switch name="creditPin" defaultChecked={set.rules.creditPin}>Credit needs a PIN</Switch>
              <Switch name="cashierProfit" defaultChecked={set.rules.cashierProfit}>Cashiers see the profit</Switch>
            </div>
            <Submit foot>Save</Submit>
            <Note icon="user">A cashier sees only four things in the side dashboard: POS Counter, My Cashier, Recent Bills and Day Closing.</Note>
          </Panel>
        }>
          <Table cols={["What they may do", "Owner", "Manager", "Cashier", "Accountant"]} rows={(Object.keys(rights) as Right[]).map((k) => ({
            key: k, cells: [<strong key="n">{rights[k]}</strong>, <span key="o" className="yes"><Icon name="check" /></span>, box("manager", k), box("cashier", k), box("accountant", k)],
          }))} />
        </Desk>
      </Form>
    </Page>
  );
}
